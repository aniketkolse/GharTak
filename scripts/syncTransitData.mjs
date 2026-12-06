#!/usr/bin/env node
/**
 * Zero-dependency Node 20+ transit sync script for GharTak (Pune Metro + PMPML).
 *
 * Writes (atomically, only on success — never truncates existing fallback snapshots):
 *   1. server/data/pmpml_gtfs_index.json
 *      Schema: { schemaVersion, syncedAtIso, source, stopCount, routeCount, stops: Record<id, {id,name,lat,lng}>, routes: [{routeNumber,routeName,isMetroFeeder,frequencyText,stopIds}] }
 *      Sources: reclaimchennai/India_GTFS (Pune bus.zip via pure-Node zlib) -> fallback croyla/pmpml-gtfs
 *   2. server/data/osm_pune_transit.json
 *      Source: OpenStreetMap Overpass API (stations, subway entrances, subway tracks)
 *
 * Run: npm run sync-transit
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'server', 'data');

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'GharTak-PuneMetro-TransitApp/1.0';

const OVERPASS_QUERY = `[out:json][timeout:25];
(
  node["railway"="station"]["station"="subway"](18.38,73.65,18.72,74.05);
  node["railway"="station"](18.38,73.65,18.72,74.05);
  node["railway"="subway_entrance"](18.38,73.65,18.72,74.05);
  way["railway"="subway"](18.38,73.65,18.72,74.05);
);
out body geom 2500;`;

const results = [];

async function fetchWithTimeout(url, options = {}, timeoutMs = 25_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      headers: {
        'User-Agent': USER_AGENT,
        ...(options.headers ?? {}),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function writeAtomic(file, payload) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, payload, 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * Pure-Node ZIP Central Directory extractor supporting Store (0) and Deflate (8).
 * Extracts only requested basenames to keep memory low.
 */
function extractZipEntries(buffer, wantedNames) {
  const wanted = new Set(wantedNames.map((n) => n.toLowerCase()));
  const out = {};

  // Locate End of Central Directory (EOCD) signature 0x06054b50 scanning backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: EOCD signature not found');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) {
      break;
    }
    const compressionMethod = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);

    const rawName = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    const baseName = path.posix.basename(rawName).toLowerCase();

    pos += 46 + nameLen + extraLen + commentLen;

    if (!wanted.has(baseName)) continue;

    if (localHeaderOffset + 30 > buffer.length) continue;
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedSlice = buffer.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      out[baseName] = compressedSlice.toString('utf8');
    } else if (compressionMethod === 8) {
      out[baseName] = zlib.inflateRawSync(compressedSlice).toString('utf8');
    }
  }

  return out;
}

/**
 * Streaming-style CSV line parser supporting quoted fields and BOM stripping.
 */
function parseCsvRows(text, onRow) {
  if (!text) return;
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = cleaned.split(/\r?\n/);
  if (lines.length < 2) return;

  const parseLine = (line) => {
    const cols = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  };

  const headers = parseLine(lines[0]).map((h) => h.toLowerCase());
  const idx = Object.fromEntries(headers.map((h, i) => [h, i]));

  for (let r = 1; r < lines.length; r += 1) {
    const line = lines[r];
    if (!line || !line.trim()) continue;
    const cols = parseLine(line);
    onRow(cols, idx);
  }
}

function buildGtfsIndexFromFiles({ stopsTxt, routesTxt, tripsTxt, stopTimesTxt }, sourceLabel) {
  const stops = {};
  parseCsvRows(stopsTxt, (cols, idx) => {
    const id = cols[idx.stop_id];
    const name = cols[idx.stop_name] || id;
    const lat = Number(cols[idx.stop_lat]);
    const lng = Number(cols[idx.stop_lon]);
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    // Keep Pune metro region bounds with margin
    if (lat < 18.25 || lat > 18.85 || lng < 73.50 || lng > 74.20) return;
    stops[id] = {
      id,
      name: name.slice(0, 120),
      lat: Math.round(lat * 100000) / 100000,
      lng: Math.round(lng * 100000) / 100000,
    };
  });

  const routeMeta = new Map();
  parseCsvRows(routesTxt, (cols, idx) => {
    const routeId = cols[idx.route_id];
    if (!routeId) return;
    const shortName = (cols[idx.route_short_name] || routeId).trim();
    const longName = (cols[idx.route_long_name] || '').trim();
    routeMeta.set(routeId, {
      routeId,
      routeNumber: shortName.slice(0, 48),
      routeName: (longName || shortName).slice(0, 160),
    });
  });

  // Map trip_id -> { routeId, dirKey }
  const tripToRoute = new Map();
  parseCsvRows(tripsTxt, (cols, idx) => {
    const tripId = cols[idx.trip_id];
    const routeId = cols[idx.route_id];
    const dir = idx.direction_id !== undefined ? cols[idx.direction_id] || '0' : '0';
    if (!tripId || !routeId || !routeMeta.has(routeId)) return;
    tripToRoute.set(tripId, { routeId, dirKey: `${routeId}::${dir}` });
  });

  // Collect ordered stops per trip, then pick the longest representative trip per (routeId, dir)
  // To avoid unbounded memory on huge feeds, sample at most 6 trips per (routeId, dir)
  const sampledTripsPerDir = new Map();
  const allowedTripIds = new Set();
  for (const [tripId, info] of tripToRoute.entries()) {
    const count = sampledTripsPerDir.get(info.dirKey) ?? 0;
    if (count < 6) {
      sampledTripsPerDir.set(info.dirKey, count + 1);
      allowedTripIds.add(tripId);
    }
  }

  const tripStops = new Map();
  parseCsvRows(stopTimesTxt, (cols, idx) => {
    const tripId = cols[idx.trip_id];
    if (!tripId || !allowedTripIds.has(tripId)) return;
    const stopId = cols[idx.stop_id];
    if (!stopId || !stops[stopId]) return;
    const seq = Number(cols[idx.stop_sequence] ?? 0);
    let arr = tripStops.get(tripId);
    if (!arr) {
      arr = [];
      tripStops.set(tripId, arr);
    }
    arr.push([seq, stopId]);
  });

  const bestDirTrip = new Map();
  for (const [tripId, pairs] of tripStops.entries()) {
    const info = tripToRoute.get(tripId);
    if (!info || pairs.length < 2) continue;
    const existing = bestDirTrip.get(info.dirKey);
    if (!existing || pairs.length > existing.pairs.length) {
      bestDirTrip.set(info.dirKey, { routeId: info.routeId, pairs });
    }
  }

  const routes = [];
  const usedStopIds = new Set();
  for (const { routeId, pairs } of bestDirTrip.values()) {
    const meta = routeMeta.get(routeId);
    if (!meta) continue;
    pairs.sort((a, b) => a[0] - b[0]);
    const stopIds = pairs.map((p) => p[1]);
    for (const sid of stopIds) usedStopIds.add(sid);
    const numUpper = meta.routeNumber.toUpperCase();
    const isMetroFeeder =
      numUpper.startsWith('MS-') ||
      numUpper.includes('-F') ||
      meta.routeName.toLowerCase().includes('metro');
    routes.push({
      routeId,
      routeNumber: meta.routeNumber,
      routeName: meta.routeName,
      isMetroFeeder,
      frequencyText: isMetroFeeder ? 'Every 10–15 min (Metro Feeder)' : 'Every 15–25 min (PMPML)',
      stopIds,
    });
  }

  // Prune stops unused by any route only if we built directed routes
  const prunedStops = {};
  if (usedStopIds.size > 0) {
    for (const sid of usedStopIds) {
      if (stops[sid]) prunedStops[sid] = stops[sid];
    }
  } else {
    Object.assign(prunedStops, stops);
  }

  return {
    schemaVersion: '2.0.0',
    syncedAtIso: new Date().toISOString(),
    source: sourceLabel,
    stopCount: Object.keys(prunedStops).length,
    routeCount: routes.length,
    stops: prunedStops,
    routes,
  };
}

async function fetchIndiaGtfsPuneZip() {
  // 1. Try direct raw candidates first (fast, avoids GitHub API rate limits)
  const directCandidates = [
    'https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/Pune/bus.zip',
    'https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/pune/bus.zip',
    'https://raw.githubusercontent.com/reclaimchennai/India_GTFS/master/Pune/bus.zip',
  ];

  for (const url of directCandidates) {
    try {
      const res = await fetchWithTimeout(url, {}, 30_000);
      if (res.ok) {
        const ab = await res.arrayBuffer();
        return { buffer: Buffer.from(ab), source: url };
      }
    } catch {
      // Try next candidate
    }
  }

  // 2. Tree auto-discovery via GitHub API
  const treeRes = await fetchWithTimeout(
    'https://api.github.com/repos/reclaimchennai/India_GTFS/git/trees/main?recursive=1',
    { headers: { Accept: 'application/vnd.github+json' } },
    15_000
  );
  if (!treeRes.ok) {
    throw new Error(`India_GTFS tree API HTTP ${treeRes.status}`);
  }
  const treeJson = await treeRes.json();
  const entry = (treeJson.tree ?? []).find(
    (item) =>
      typeof item.path === 'string' &&
      item.path.toLowerCase().includes('pune') &&
      item.path.toLowerCase().endsWith('.zip')
  );
  if (!entry) {
    throw new Error('Pune GTFS zip not found in reclaimchennai/India_GTFS');
  }
  const rawUrl = `https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/${entry.path}`;
  const zipRes = await fetchWithTimeout(rawUrl, {}, 30_000);
  if (!zipRes.ok) {
    throw new Error(`India_GTFS zip download HTTP ${zipRes.status}`);
  }
  return { buffer: Buffer.from(await zipRes.arrayBuffer()), source: rawUrl };
}

async function fetchCroylaPmpmlFallback() {
  const base = 'https://raw.githubusercontent.com/croyla/pmpml-gtfs/main';
  const files = ['stops.txt', 'routes.txt', 'trips.txt', 'stop_times.txt'];
  const fetched = {};
  for (const f of files) {
    const res = await fetchWithTimeout(`${base}/${f}`, {}, 25_000);
    if (!res.ok) throw new Error(`croyla/pmpml-gtfs ${f} HTTP ${res.status}`);
    fetched[f] = await res.text();
  }
  return {
    stopsTxt: fetched['stops.txt'],
    routesTxt: fetched['routes.txt'],
    tripsTxt: fetched['trips.txt'],
    stopTimesTxt: fetched['stop_times.txt'],
    source: 'github.com/croyla/pmpml-gtfs',
  };
}

async function syncPmpmlGtfs() {
  const started = Date.now();
  let gtfsFiles = null;
  let sourceLabel = '';

  try {
    const { buffer, source } = await fetchIndiaGtfsPuneZip();
    const extracted = extractZipEntries(buffer, [
      'stops.txt',
      'routes.txt',
      'trips.txt',
      'stop_times.txt',
    ]);
    if (extracted['stops.txt'] && extracted['routes.txt'] && extracted['trips.txt'] && extracted['stop_times.txt']) {
      gtfsFiles = {
        stopsTxt: extracted['stops.txt'],
        routesTxt: extracted['routes.txt'],
        tripsTxt: extracted['trips.txt'],
        stopTimesTxt: extracted['stop_times.txt'],
      };
      sourceLabel = source;
    } else {
      throw new Error('Pune bus.zip missing required GTFS txt files');
    }
  } catch (primaryErr) {
    console.warn(`[sync-transit] India_GTFS primary failed (${primaryErr.message}); trying croyla/pmpml-gtfs...`);
    try {
      const fb = await fetchCroylaPmpmlFallback();
      gtfsFiles = fb;
      sourceLabel = fb.source;
    } catch (fallbackErr) {
      results.push({
        source: 'pmpml-gtfs',
        ok: false,
        error: `${primaryErr.message} | fallback: ${fallbackErr.message}`,
        ms: Date.now() - started,
      });
      return;
    }
  }

  try {
    const index = buildGtfsIndexFromFiles(gtfsFiles, sourceLabel);
    if (index.routeCount === 0 || index.stopCount === 0) {
      throw new Error(`GTFS index empty (routes=${index.routeCount}, stops=${index.stopCount})`);
    }
    writeAtomic(path.join(DATA_DIR, 'pmpml_gtfs_index.json'), JSON.stringify(index));
    results.push({
      source: 'pmpml-gtfs',
      ok: true,
      count: `${index.routeCount} directed routes, ${index.stopCount} stops`,
      ms: Date.now() - started,
    });
  } catch (err) {
    results.push({ source: 'pmpml-gtfs', ok: false, error: err.message, ms: Date.now() - started });
  }
}

async function syncOverpass() {
  const started = Date.now();
  try {
    const res = await fetchWithTimeout(
      OVERPASS_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ data: OVERPASS_QUERY }).toString(),
      },
      25_000
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const elements = Array.isArray(json.elements) ? json.elements : [];

    const nodes = [];
    const tracks = [];
    for (const el of elements) {
      if (el.type === 'node' && Number.isFinite(Number(el.lat)) && Number.isFinite(Number(el.lon))) {
        nodes.push({
          id: Number(el.id),
          lat: Math.round(Number(el.lat) * 100000) / 100000,
          lon: Math.round(Number(el.lon) * 100000) / 100000,
          name: el.tags?.name ?? el.tags?.['name:en'] ?? el.tags?.ref ?? null,
          tags: Object.fromEntries(
            Object.entries(el.tags ?? {}).filter(([, v]) => typeof v === 'string')
          ),
        });
      } else if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
        tracks.push({
          id: Number(el.id),
          name: el.tags?.name ?? el.tags?.ref ?? null,
          coords: el.geometry.map((pt) => [
            Math.round(Number(pt.lat) * 100000) / 100000,
            Math.round(Number(pt.lon) * 100000) / 100000,
          ]),
        });
      }
    }

    if (nodes.length === 0 && tracks.length === 0) {
      throw new Error('Overpass returned zero usable elements');
    }

    writeAtomic(
      path.join(DATA_DIR, 'osm_pune_transit.json'),
      JSON.stringify(
        {
          schemaVersion: '2.0.0',
          syncedAtIso: new Date().toISOString(),
          source: 'overpass-api.de',
          nodeCount: nodes.length,
          trackCount: tracks.length,
          nodes,
          tracks,
        },
        null,
        2
      ) + '\n'
    );
    results.push({
      source: 'overpass',
      ok: true,
      count: `${nodes.length} nodes, ${tracks.length} tracks`,
      ms: Date.now() - started,
    });
  } catch (err) {
    results.push({ source: 'overpass', ok: false, error: err.message, ms: Date.now() - started });
  }
}

fs.mkdirSync(DATA_DIR, { recursive: true });
await Promise.all([syncPmpmlGtfs(), syncOverpass()]);

let failures = 0;
for (const r of results) {
  if (r.ok) {
    console.log(`[sync-transit] ${r.source}: OK (${r.count}, ${r.ms} ms)`);
  } else {
    failures += 1;
    console.warn(`[sync-transit] ${r.source}: FAILED (${r.error}) — kept bundled snapshot`);
  }
}

const osm = path.join(DATA_DIR, 'osm_pune_transit.json');
const gtfs = path.join(DATA_DIR, 'pmpml_gtfs_index.json');
console.log(
  `[sync-transit] done — snapshots present: osm=${fs.existsSync(osm)}, gtfs=${fs.existsSync(gtfs)}`
);
if (failures === results.length && !fs.existsSync(osm) && !fs.existsSync(gtfs)) {
  console.error('[sync-transit] all sources failed and no bundled snapshot exists');
  process.exit(1);
}
