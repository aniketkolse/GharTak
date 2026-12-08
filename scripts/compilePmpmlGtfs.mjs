#!/usr/bin/env node
/**
 * Single-writer GTFS timetable compiler for GharTak (Phase 1 — §7).
 *
 * Atomically compiles and writes:
 *   1. server/data/gtfs_bus.json
 *   2. server/data/gtfs_metro.json
 *   3. server/data/gtfs_station_links.json
 *
 * Bus input:   scripts/gtfs-source/*.txt (moved out of public/)
 * Metro input: reclaimchennai/India_GTFS maharashtra/pune/metro.zip (with local cache
 *              in scripts/gtfs-source/metro.zip and synthetic headway fallback per §7.3)
 *
 * Run: npm run compile:gtfs
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.join(ROOT, 'scripts', 'gtfs-source');
const OUT_DIR = path.join(ROOT, 'server', 'data');
const METRO_NETWORK_PATH = path.join(OUT_DIR, 'pune_metro_network.json');
const METRO_ZIP_URL =
  'https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/maharashtra/pune/metro.zip';
const LOCAL_METRO_ZIP = path.join(SOURCE_DIR, 'metro.zip');
const SCHEMA_VERSION = '3.0.0';

const MANUAL_STATION_LINK_OVERRIDES = {
  'pink:district-court': 'district_court:pink',
  'purple:district-court': 'district_court:purple',
  'aqua:district-court': 'district_court:aqua',
  'pink:maan-midc-circle': 'maan_midc_circle',
  'pink:hinjawadi-ph2-circle2': 'hinjawadi_ph2_circle2',
  'pink:hinjawadi-ph2': 'hinjawadi_ph2_circle1',
  'pink:balewadi-stadium': 'mahalunge_sports_complex',
  'pink:rk-laxman-museum': 'rk_laxman_museum',
  'pink:pune-university': 'sppu',
  'pink:shivajinagar': null,
  'purple:bhosari-nashik-phata': 'nashik_phata',
  'purple:mahatma-phule-mandai': 'mandai',
  'purple:pcmc': 'pcmc',
  'aqua:ideal-colony': 'paud_phata',
  'aqua:nal-stop': 'sndt_college',
  'aqua:chhatrapati-sambhaji-udyan': 'sambhaji_udyan',
  'aqua:pmc': 'pmc_bhavan',
  'aqua:mangalwar-peth-rto': 'mangalwar_peth',
};

function writeAtomic(filePath, content) {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function parseHmsToMinutes(hms) {
  if (!hms) return null;
  const parts = hms.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = parts[2] ? Number(parts[2]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m + (Number.isFinite(s) ? s / 60 : 0);
}

function parseHmsToSeconds(hms) {
  if (!hms) return null;
  const parts = hms.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = parts[2] ? Number(parts[2]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
  return Math.round(h * 3600 + m * 60 + s);
}

function perpDistSq(pt, lineStart, lineEnd) {
  const [px, py] = pt;
  const [ax, ay] = lineStart;
  const [bx, by] = lineEnd;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

function simplifyShape(points, tolerance = 0.00018) {
  if (!Array.isArray(points) || points.length <= 2) return points;
  const tolSq = tolerance * tolerance;
  const stack = [[0, points.length - 1]];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDistSq = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const d = perpDistSq(points[i], points[start], points[end]);
      if (d > maxDistSq) {
        maxDistSq = d;
        maxIdx = i;
      }
    }
    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i]) {
      out.push([
        Math.round(points[i][0] * 100000) / 100000,
        Math.round(points[i][1] * 100000) / 100000,
      ]);
    }
  }
  return out;
}

function parseCsvLine(line) {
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
}

function parseCsvText(text, onRow) {
  if (!text) return;
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = cleaned.split(/\r?\n/);
  if (lines.length < 2) return;
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = Object.fromEntries(headers.map((h, i) => [h, i]));
  for (let r = 1; r < lines.length; r += 1) {
    const line = lines[r];
    if (!line || !line.trim()) continue;
    onRow(parseCsvLine(line), idx);
  }
}

async function readCsvStream(filePath, onRow) {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let idx = null;
  for await (const rawLine of rl) {
    const line = rawLine.charCodeAt(0) === 0xfeff ? rawLine.slice(1).trim() : rawLine.trim();
    if (!line) continue;
    const cols = parseCsvLine(line);
    if (!idx) {
      idx = Object.fromEntries(cols.map((h, i) => [h.toLowerCase(), i]));
      continue;
    }
    onRow(cols, idx);
  }
}

function extractZipEntries(buffer, wantedNames) {
  const wanted = new Set(wantedNames.map((n) => n.toLowerCase()));
  const out = {};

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
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) break;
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

function resolveBusSourceFile(canonicalName) {
  const direct = path.join(SOURCE_DIR, canonicalName);
  if (fs.existsSync(direct)) return direct;
  throw new Error(`Missing GTFS source file: ${path.relative(ROOT, direct)}`);
}

async function compileBusGtfs() {
  const stops = {};
  await readCsvStream(resolveBusSourceFile('stops.txt'), (cols, idx) => {
    const stopId = cols[idx.stop_id];
    const stopName = cols[idx.stop_name] || stopId;
    const lat = Number(cols[idx.stop_lat]);
    const lng = Number(cols[idx.stop_lon]);
    if (!stopId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    stops[stopId] = {
      id: stopId,
      name: stopName,
      lat: Math.round(lat * 1000000) / 1000000,
      lng: Math.round(lng * 1000000) / 1000000,
    };
  });

  const routesRaw = {};
  await readCsvStream(resolveBusSourceFile('routes.txt'), (cols, idx) => {
    const routeId = cols[idx.route_id];
    if (!routeId) return;
    routesRaw[routeId] = {
      routeId,
      agencyId: cols[idx.agency_id] || 'PMPML',
      routeNumber: (cols[idx.route_short_name] || routeId).trim(),
      longName: (cols[idx.route_long_name] || cols[idx.route_short_name] || routeId).trim(),
      routeType: Number(cols[idx.route_type]) || 3,
    };
  });

  const tripsById = {};
  const canonicalTripByRoute = {};
  const tripsPerRoute = {};
  await readCsvStream(resolveBusSourceFile('trips.txt'), (cols, idx) => {
    const routeId = cols[idx.route_id];
    const tripId = cols[idx.trip_id];
    if (!routeId || !tripId) return;
    tripsById[tripId] = {
      routeId,
      serviceId: cols[idx.service_id] || 'WEEKDAY',
      tripId,
      headsign: cols[idx.trip_headsign] || '',
      directionId: Number(cols[idx.direction_id]) || 0,
      shapeId: cols[idx.shape_id] || '',
    };
    if (!tripsPerRoute[routeId]) tripsPerRoute[routeId] = [];
    tripsPerRoute[routeId].push(tripId);
    if (!canonicalTripByRoute[routeId]) {
      canonicalTripByRoute[routeId] = tripId;
    }
  });

  const tripStartMin = {};
  const tripEndMin = {};
  const canonicalStopsByTrip = {};
  const canonicalTripSet = new Set(Object.values(canonicalTripByRoute));

  await readCsvStream(resolveBusSourceFile('stop_times.txt'), (cols, idx) => {
    const tripId = cols[idx.trip_id];
    const stopId = cols[idx.stop_id];
    if (!tripId || !stopId) return;
    const depMin = parseHmsToMinutes(cols[idx.departure_time] || cols[idx.arrival_time]);
    const seq = Number(cols[idx.stop_sequence]);
    if (depMin !== null) {
      if (tripStartMin[tripId] === undefined || depMin < tripStartMin[tripId]) {
        tripStartMin[tripId] = depMin;
      }
      if (tripEndMin[tripId] === undefined || depMin > tripEndMin[tripId]) {
        tripEndMin[tripId] = depMin;
      }
    }
    if (canonicalTripSet.has(tripId)) {
      if (!canonicalStopsByTrip[tripId]) canonicalStopsByTrip[tripId] = [];
      canonicalStopsByTrip[tripId].push({
        stopId,
        seq: Number.isFinite(seq) ? seq : canonicalStopsByTrip[tripId].length + 1,
        depMin: depMin ?? 0,
      });
    }
  });

  const rawShapes = {};
  await readCsvStream(resolveBusSourceFile('shapes.txt'), (cols, idx) => {
    const shapeId = cols[idx.shape_id];
    const lat = Number(cols[idx.shape_pt_lat]);
    const lng = Number(cols[idx.shape_pt_lon]);
    const seq = Number(cols[idx.shape_pt_sequence]);
    if (!shapeId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (!rawShapes[shapeId]) rawShapes[shapeId] = [];
    rawShapes[shapeId].push({ lat, lng, seq: Number.isFinite(seq) ? seq : 0 });
  });

  const simplifiedShapes = {};
  for (const [shapeId, pts] of Object.entries(rawShapes)) {
    pts.sort((a, b) => a.seq - b.seq);
    simplifiedShapes[shapeId] = simplifyShape(pts.map((p) => [p.lat, p.lng]));
  }

  const routesById = {};
  const routeNumberIndex = {};
  const stopRouteIndex = {};
  let totalDepartures = 0;

  for (const [routeId, meta] of Object.entries(routesRaw)) {
    const canonTripId = canonicalTripByRoute[routeId];
    if (!canonTripId) continue;
    const tripMeta = tripsById[canonTripId];
    const stopList = (canonicalStopsByTrip[canonTripId] || []).sort((a, b) => a.seq - b.seq);
    if (stopList.length < 2) continue;

    const baseDep = stopList[0].depMin;
    const stopIds = [];
    const stopOffsetsMin = [];
    let prevOffset = 0;
    for (const st of stopList) {
      if (!stops[st.stopId]) continue;
      stopIds.push(st.stopId);
      const rawOffset = Math.max(0, Math.round((st.depMin - baseDep) * 10) / 10);
      const monotonicOffset = Math.max(prevOffset, rawOffset);
      stopOffsetsMin.push(monotonicOffset);
      prevOffset = monotonicOffset;
    }
    if (stopIds.length < 2) continue;

    const allTripIds = tripsPerRoute[routeId] || [];
    const departuresMin = [];
    let durationSum = 0;
    let durationCount = 0;
    for (const tid of allTripIds) {
      const s = tripStartMin[tid];
      const e = tripEndMin[tid];
      if (s !== undefined) {
        const clamped = Math.max(0, Math.min(1800, Math.round(s)));
        departuresMin.push(clamped);
        if (e !== undefined && e > s) {
          durationSum += e - s;
          durationCount += 1;
        }
      }
    }
    departuresMin.sort((a, b) => a - b);
    totalDepartures += departuresMin.length;

    const avgDurationMin =
      durationCount > 0
        ? Math.max(8, Math.round(durationSum / durationCount))
        : Math.max(10, Math.round(stopOffsetsMin[stopOffsetsMin.length - 1] || 30));

    let frequencyMin = 25;
    if (departuresMin.length >= 2) {
      const diffs = [];
      for (let i = 1; i < departuresMin.length; i += 1) {
        const d = departuresMin[i] - departuresMin[i - 1];
        if (d > 2 && d <= 180) diffs.push(d);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        frequencyMin = Math.max(5, Math.round(diffs[Math.floor(diffs.length / 2)]));
      }
    }

    let shape = simplifiedShapes[tripMeta.shapeId] ? [...simplifiedShapes[tripMeta.shapeId]] : [];
    const firstStop = stops[stopIds[0]];
    if (shape.length >= 2 && firstStop) {
      const distStart = haversineMeters(shape[0][0], shape[0][1], firstStop.lat, firstStop.lng);
      const distEnd = haversineMeters(
        shape[shape.length - 1][0],
        shape[shape.length - 1][1],
        firstStop.lat,
        firstStop.lng
      );
      if (distStart > 1000 && distEnd <= 1000) {
        shape.reverse();
      } else if (distStart > 1000) {
        // Anchor shape start to first stop if upstream shape polyline drifted >1 km away
        shape.unshift([
          Math.round(firstStop.lat * 100000) / 100000,
          Math.round(firstStop.lng * 100000) / 100000,
        ]);
      }
    }
    if (shape.length < 2) {
      shape = stopIds.map((sid) => [
        Math.round(stops[sid].lat * 100000) / 100000,
        Math.round(stops[sid].lng * 100000) / 100000,
      ]);
    }

    const dirLabel = tripMeta.directionId === 1 || /\(DOWN\)/i.test(meta.longName) ? 'DOWN' : 'UP';
    const isMetroFeeder =
      /F|MS-|METRO|FEEDER|SHUTTLE/i.test(meta.routeNumber) || /metro/i.test(meta.longName);

    routesById[routeId] = {
      routeId,
      routeNumber: meta.routeNumber,
      longName: meta.longName,
      headsign: tripMeta.headsign || meta.longName,
      direction: dirLabel,
      isMetroFeeder,
      frequencyMin,
      durationMin: avgDurationMin,
      departuresMin,
      stopIds,
      stopOffsetsMin,
      shape,
    };

    if (!routeNumberIndex[meta.routeNumber]) {
      routeNumberIndex[meta.routeNumber] = [];
    }
    routeNumberIndex[meta.routeNumber].push(routeId);

    for (let pos = 0; pos < stopIds.length; pos += 1) {
      const sid = stopIds[pos];
      if (!stopRouteIndex[sid]) stopRouteIndex[sid] = [];
      stopRouteIndex[sid].push([routeId, pos]);
    }
  }

  // Sort routeNumberIndex entries deterministically: UP before DOWN, then numeric routeId
  for (const routeIds of Object.values(routeNumberIndex)) {
    routeIds.sort((a, b) => {
      const dirA = routesById[a]?.direction === 'UP' ? 0 : 1;
      const dirB = routesById[b]?.direction === 'UP' ? 0 : 1;
      if (dirA !== dirB) return dirA - dirB;
      return Number(a) - Number(b) || a.localeCompare(b);
    });
  }

  const busDataset = {
    schemaVersion: SCHEMA_VERSION,
    generatedAtIso: new Date().toISOString(),
    source: 'Official PMPML GTFS (8-file dataset)',
    stopsCount: Object.keys(stops).length,
    routesCount: Object.keys(routesById).length,
    totalDepartures,
    stops,
    routesById,
    routeNumberIndex,
    stopRouteIndex,
  };

  const busOutPath = path.join(OUT_DIR, 'gtfs_bus.json');
  writeAtomic(busOutPath, JSON.stringify(busDataset));
  return {
    path: busOutPath,
    bytes: fs.statSync(busOutPath).size,
    routesCount: busDataset.routesCount,
    stopsCount: busDataset.stopsCount,
    totalDepartures,
  };
}

function buildSyntheticMetroFromNetwork(network) {
  const lineColors = { pink: 'E4317F', purple: '7B3F98', aqua: '27B3E3' };
  const lineHeadways = {
    pink: { peak: 6, offPeak: 10 },
    purple: { peak: 7, offPeak: 12 },
    aqua: { peak: 7, offPeak: 12 },
  };
  const stopMap = new Map();
  const lines = [];
  const routes = [];
  const fares = { pink: {}, purple: {}, aqua: {} };

  const computeSlabFare = (lineId, km) => {
    const slabs = network.metroFare?.[lineId]?.slabs ?? [];
    for (const slab of slabs) {
      if (slab.maxKm === null || km <= slab.maxKm) return slab.fareInr;
    }
    return slabs[slabs.length - 1]?.fareInr ?? 20;
  };

  for (const line of network.lines) {
    lines.push({
      id: line.id,
      name: line.name.en,
      color: lineColors[line.id] || 'E4317F',
      operator: line.operator,
    });

    const orderedMembers = [...line.membership].sort((a, b) => a.sequence - b.sequence);
    const stopIdsUp = [];
    for (const m of orderedMembers) {
      const st = network.stations[m.stationId];
      if (!st) continue;
      const gtfsId =
        m.stationId === 'district-court'
          ? `district_court:${line.id}`
          : m.stationId.replace(/-/g, '_');
      stopIdsUp.push(gtfsId);
      if (!stopMap.has(gtfsId)) {
        stopMap.set(gtfsId, {
          id: gtfsId,
          name: st.name.en,
          lat: st.lat,
          lng: st.lng,
          zoneId: gtfsId,
          parentStation: m.stationId === 'district-court' ? 'district_court' : null,
        });
      }
    }

    const secPerStop = Math.round((line.minutesPerStop || 2) * 60);
    const offsetsUp = stopIdsUp.map((_, i) => i * secPerStop);
    const hw = lineHeadways[line.id] || { peak: 7, offPeak: 12 };
    const trips = [];
    let sec = 6 * 3600;
    const endSec = 23 * 3600;
    while (sec <= endSec) {
      const hour = sec / 3600;
      const isPeak = (hour >= 8 && hour < 11) || (hour >= 17 && hour < 20);
      for (const serviceId of ['MF', 'SA', 'SU']) {
        trips.push({ startSec: sec, serviceId });
      }
      sec += (isPeak ? hw.peak : hw.offPeak) * 60;
    }

    const shapeUp = Array.isArray(line.corridorPath) && line.corridorPath.length >= 2
      ? line.corridorPath
      : stopIdsUp.map((sid) => [stopMap.get(sid).lat, stopMap.get(sid).lng]);

    routes.push({
      id: `${line.id}:up`,
      lineId: line.id,
      direction: 'UP',
      headsign: stopMap.get(stopIdsUp[stopIdsUp.length - 1])?.name || line.id,
      stopIds: stopIdsUp,
      shape: shapeUp,
      offsetsSec: offsetsUp,
      trips,
    });
    const stopIdsDown = [...stopIdsUp].reverse();
    routes.push({
      id: `${line.id}:down`,
      lineId: line.id,
      direction: 'DOWN',
      headsign: stopMap.get(stopIdsDown[stopIdsDown.length - 1])?.name || line.id,
      stopIds: stopIdsDown,
      shape: [...shapeUp].reverse(),
      offsetsSec: stopIdsDown.map((_, i) => i * secPerStop),
      trips,
    });

    const avgKmPerStop = (line.routeDistanceKm || 15) / Math.max(1, stopIdsUp.length - 1);
    for (let i = 0; i < stopIdsUp.length; i += 1) {
      for (let j = i + 1; j < stopIdsUp.length; j += 1) {
        const fare = computeSlabFare(line.id, (j - i) * avgKmPerStop);
        fares[line.id][`${stopIdsUp[i]}|${stopIdsUp[j]}`] = fare;
        fares[line.id][`${stopIdsUp[j]}|${stopIdsUp[i]}`] = fare;
      }
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAtIso: new Date().toISOString(),
    source: 'Synthetic timetable from pune_metro_network.json headways',
    synthetic: true,
    lines,
    stops: [...stopMap.values()],
    routes,
    transfers: [
      { from: 'district_court:purple', to: 'district_court:aqua', fromLine: 'purple', toLine: 'aqua', minTransferSec: 300 },
      { from: 'district_court:aqua', to: 'district_court:purple', fromLine: 'aqua', toLine: 'purple', minTransferSec: 300 },
      { from: 'district_court:purple', to: 'district_court:pink', fromLine: 'purple', toLine: 'pink', minTransferSec: 420 },
      { from: 'district_court:pink', to: 'district_court:purple', fromLine: 'pink', toLine: 'purple', minTransferSec: 420 },
      { from: 'district_court:aqua', to: 'district_court:pink', fromLine: 'aqua', toLine: 'pink', minTransferSec: 360 },
      { from: 'district_court:pink', to: 'district_court:aqua', fromLine: 'pink', toLine: 'aqua', minTransferSec: 360 },
    ],
    fares,
    services: {
      MF: { days: [true, true, true, true, true, false, false], start: '20261207', end: '20271207' },
      SA: { days: [false, false, false, false, false, true, false], start: '20261207', end: '20271207' },
      SU: { days: [false, false, false, false, false, false, true], start: '20261207', end: '20271207' },
    },
  };
}

function compileMetroFromZipBuffer(buffer, sourceLabel) {
  const entries = extractZipEntries(buffer, [
    'agency.txt',
    'routes.txt',
    'stops.txt',
    'trips.txt',
    'stop_times.txt',
    'shapes.txt',
    'calendar.txt',
    'frequencies.txt',
    'transfers.txt',
    'fare_attributes.txt',
    'fare_rules.txt',
  ]);

  const agencies = {};
  parseCsvText(entries['agency.txt'], (cols, idx) => {
    const id = cols[idx.agency_id];
    if (id) agencies[id] = cols[idx.agency_name] || id;
  });

  const lines = [];
  const lineIdSet = new Set();
  parseCsvText(entries['routes.txt'], (cols, idx) => {
    const id = (cols[idx.route_id] || '').toLowerCase();
    if (!['pink', 'purple', 'aqua'].includes(id)) return;
    lineIdSet.add(id);
    const agencyId = cols[idx.agency_id] || '';
    const defaultName =
      id === 'pink' ? 'Pink Line' : id === 'purple' ? 'Purple Line' : 'Aqua Line';
    lines.push({
      id,
      name: id === 'pink' ? 'Pink Line' : cols[idx.route_long_name] || defaultName,
      color: (cols[idx.route_color] || '').toUpperCase() || (id === 'pink' ? 'E4317F' : id === 'purple' ? '7B3F98' : '27B3E3'),
      operator: agencies[agencyId] || (id === 'pink' ? 'Pune IT City Metro Rail Limited' : 'Maha Metro'),
    });
  });

  // Sort lines consistently: pink, purple, aqua
  const lineOrder = { pink: 0, purple: 1, aqua: 2 };
  lines.sort((a, b) => (lineOrder[a.id] ?? 9) - (lineOrder[b.id] ?? 9));

  const stops = [];
  const stopsById = {};
  const stopIdsByZone = new Map();
  parseCsvText(entries['stops.txt'], (cols, idx) => {
    const id = cols[idx.stop_id];
    const lat = Number(cols[idx.stop_lat]);
    const lng = Number(cols[idx.stop_lon]);
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const zoneId = cols[idx.zone_id] || id;
    const parentStation = cols[idx.parent_station] || null;
    const stopObj = {
      id,
      name: cols[idx.stop_name] || id,
      lat: Math.round(lat * 1000000) / 1000000,
      lng: Math.round(lng * 1000000) / 1000000,
      zoneId,
      parentStation,
    };
    stops.push(stopObj);
    stopsById[id] = stopObj;
    if (zoneId) {
      const list = stopIdsByZone.get(zoneId) ?? [];
      list.push(id);
      stopIdsByZone.set(zoneId, list);
    }
  });

  const services = {};
  parseCsvText(entries['calendar.txt'], (cols, idx) => {
    const sid = cols[idx.service_id];
    if (!sid) return;
    services[sid] = {
      days: [
        cols[idx.monday] === '1',
        cols[idx.tuesday] === '1',
        cols[idx.wednesday] === '1',
        cols[idx.thursday] === '1',
        cols[idx.friday] === '1',
        cols[idx.saturday] === '1',
        cols[idx.sunday] === '1',
      ],
      start: cols[idx.start_date] || '20261207',
      end: cols[idx.end_date] || '20271207',
    };
  });

  const rawShapes = {};
  parseCsvText(entries['shapes.txt'], (cols, idx) => {
    const shId = cols[idx.shape_id];
    const lat = Number(cols[idx.shape_pt_lat]);
    const lng = Number(cols[idx.shape_pt_lon]);
    const seq = Number(cols[idx.shape_pt_sequence]);
    if (!shId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (!rawShapes[shId]) rawShapes[shId] = [];
    rawShapes[shId].push({ lat, lng, seq: Number.isFinite(seq) ? seq : 0 });
  });
  const shapesById = {};
  for (const [shId, pts] of Object.entries(rawShapes)) {
    pts.sort((a, b) => a.seq - b.seq);
    shapesById[shId] = pts.map((p) => [
      Math.round(p.lat * 100000) / 100000,
      Math.round(p.lng * 100000) / 100000,
    ]);
  }

  const tripsMeta = {};
  const tripsByRouteDir = {};
  parseCsvText(entries['trips.txt'], (cols, idx) => {
    const routeId = (cols[idx.route_id] || '').toLowerCase();
    const tripId = cols[idx.trip_id];
    if (!lineIdSet.has(routeId) || !tripId) return;
    const dir = Number(cols[idx.direction_id]) === 1 ? 'DOWN' : 'UP';
    const key = `${routeId}:${dir.toLowerCase()}`;
    tripsMeta[tripId] = {
      routeId,
      dir,
      key,
      serviceId: cols[idx.service_id] || 'MF',
      headsign: cols[idx.trip_headsign] || '',
      shapeId: cols[idx.shape_id] || '',
    };
    if (!tripsByRouteDir[key]) tripsByRouteDir[key] = [];
    tripsByRouteDir[key].push(tripId);
  });

  const freqByTrip = new Map();
  parseCsvText(entries['frequencies.txt'], (cols, idx) => {
    const tripId = cols[idx.trip_id];
    const startSec = parseHmsToSeconds(cols[idx.start_time]);
    const endSec = parseHmsToSeconds(cols[idx.end_time]);
    const headwaySec = Number(cols[idx.headway_secs]);
    if (!tripId || startSec === null || endSec === null || !Number.isFinite(headwaySec) || headwaySec <= 0) {
      return;
    }
    const list = freqByTrip.get(tripId) ?? [];
    list.push({ startSec, endSec, headwaySec });
    freqByTrip.set(tripId, list);
  });

  const stopTimesByTrip = new Map();
  parseCsvText(entries['stop_times.txt'], (cols, idx) => {
    const tripId = cols[idx.trip_id];
    const stopId = cols[idx.stop_id];
    if (!tripId || !stopId || !tripsMeta[tripId]) return;
    const depSec = parseHmsToSeconds(cols[idx.departure_time] || cols[idx.arrival_time]);
    const seq = Number(cols[idx.stop_sequence]);
    let arr = stopTimesByTrip.get(tripId);
    if (!arr) {
      arr = [];
      stopTimesByTrip.set(tripId, arr);
    }
    arr.push({ stopId, seq: Number.isFinite(seq) ? seq : arr.length + 1, depSec: depSec ?? 0 });
  });

  const routes = [];
  for (const [routeKey, tripIds] of Object.entries(tripsByRouteDir)) {
    // Pick the longest canonical trip for stop sequence + running-time offsets
    let canonTripId = null;
    let canonStops = [];
    for (const tid of tripIds) {
      const list = (stopTimesByTrip.get(tid) || []).sort((a, b) => a.seq - b.seq);
      if (list.length > canonStops.length) {
        canonStops = list;
        canonTripId = tid;
      }
    }
    if (!canonTripId || canonStops.length < 2) continue;

    const meta = tripsMeta[canonTripId];
    const baseSec = canonStops[0].depSec;
    const stopIds = [];
    const offsetsSec = [];
    let prevOff = 0;
    for (const st of canonStops) {
      if (!stopsById[st.stopId]) continue;
      stopIds.push(st.stopId);
      const rawOff = Math.max(0, Math.round(st.depSec - baseSec));
      const monoOff = Math.max(prevOff, rawOff);
      offsetsSec.push(monoOff);
      prevOff = monoOff;
    }

    const tripSet = new Set();
    const trips = [];
    for (const tid of tripIds) {
      const tm = tripsMeta[tid];
      const freqs = freqByTrip.get(tid);
      if (freqs && freqs.length > 0) {
        for (const f of freqs) {
          for (let s = f.startSec; s < f.endSec; s += f.headwaySec) {
            const dedupeKey = `${tm.serviceId}|${s}`;
            if (!tripSet.has(dedupeKey)) {
              tripSet.add(dedupeKey);
              trips.push({ startSec: s, serviceId: tm.serviceId });
            }
          }
        }
      } else {
        const list = (stopTimesByTrip.get(tid) || []).sort((a, b) => a.seq - b.seq);
        if (list.length > 0) {
          const startSec = Math.round(list[0].depSec);
          const dedupeKey = `${tm.serviceId}|${startSec}`;
          if (!tripSet.has(dedupeKey)) {
            tripSet.add(dedupeKey);
            trips.push({ startSec, serviceId: tm.serviceId });
          }
        }
      }
    }
    trips.sort((a, b) => a.startSec - b.startSec || a.serviceId.localeCompare(b.serviceId));

    const shape =
      shapesById[meta.shapeId] && shapesById[meta.shapeId].length >= 2
        ? shapesById[meta.shapeId]
        : stopIds.map((sid) => [stopsById[sid].lat, stopsById[sid].lng]);

    routes.push({
      id: routeKey,
      lineId: meta.routeId,
      direction: meta.dir,
      headsign: meta.headsign || stopsById[stopIds[stopIds.length - 1]]?.name || routeKey,
      stopIds,
      shape,
      offsetsSec,
      trips,
    });
  }

  routes.sort((a, b) => (lineOrder[a.lineId] ?? 9) - (lineOrder[b.lineId] ?? 9) || a.direction.localeCompare(b.direction));

  const transfers = [];
  const inferLineFromStopId = (sid) => {
    if (sid.endsWith(':purple')) return 'purple';
    if (sid.endsWith(':aqua')) return 'aqua';
    if (sid.endsWith(':pink')) return 'pink';
    return 'purple';
  };
  parseCsvText(entries['transfers.txt'], (cols, idx) => {
    const from = cols[idx.from_stop_id];
    const to = cols[idx.to_stop_id];
    const minSec = Number(cols[idx.min_transfer_time]);
    if (!from || !to || !Number.isFinite(minSec)) return;
    transfers.push({
      from,
      to,
      fromLine: inferLineFromStopId(from),
      toLine: inferLineFromStopId(to),
      minTransferSec: Math.round(minSec),
    });
  });

  // Compile per-OD metro fares from fare_attributes.txt + fare_rules.txt
  const farePriceById = new Map();
  const fareAgencyById = new Map();
  parseCsvText(entries['fare_attributes.txt'], (cols, idx) => {
    const fid = cols[idx.fare_id];
    const price = Number(cols[idx.price]);
    const agencyId = (cols[idx.agency_id] || '').toLowerCase();
    if (!fid || !Number.isFinite(price)) return;
    farePriceById.set(fid, Math.round(price));
    fareAgencyById.set(fid, agencyId);
  });

  const lineStopsSet = { pink: new Set(), purple: new Set(), aqua: new Set() };
  for (const route of routes) {
    for (const sid of route.stopIds) lineStopsSet[route.lineId].add(sid);
  }

  const fares = { pink: {}, purple: {}, aqua: {} };
  parseCsvText(entries['fare_rules.txt'], (cols, idx) => {
    const fid = cols[idx.fare_id];
    const origZone = cols[idx.origin_id];
    const destZone = cols[idx.destination_id];
    const price = farePriceById.get(fid);
    if (price === undefined || !origZone || !destZone) return;
    const agency = fareAgencyById.get(fid) || '';
    const origStopIds = stopIdsByZone.get(origZone) ?? (stopsById[origZone] ? [origZone] : []);
    const destStopIds = stopIdsByZone.get(destZone) ?? (stopsById[destZone] ? [destZone] : []);

    for (const o of origStopIds) {
      for (const d of destStopIds) {
        if (o === d) continue;
        if (agency === 'pitcmrl' || fid.startsWith('pitcmrl')) {
          if (lineStopsSet.pink.has(o) && lineStopsSet.pink.has(d)) {
            fares.pink[`${o}|${d}`] = price;
          }
        } else {
          // Maha Metro single-ticket network (Purple & Aqua, including cross-line via District Court)
          if (lineStopsSet.purple.has(o) || lineStopsSet.purple.has(d)) {
            fares.purple[`${o}|${d}`] = price;
          }
          if (lineStopsSet.aqua.has(o) || lineStopsSet.aqua.has(d)) {
            fares.aqua[`${o}|${d}`] = price;
          }
        }
      }
    }
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAtIso: new Date().toISOString(),
    source: sourceLabel,
    synthetic: false,
    lines,
    stops,
    routes,
    transfers,
    fares,
    services,
  };
}

async function compileMetroGtfs(network) {
  const metroOutPath = path.join(OUT_DIR, 'gtfs_metro.json');
  let buffer = null;
  let sourceLabel = '';

  // Prefer remote metro.zip (15s timeout), fall back to cached scripts/gtfs-source/metro.zip
  try {
    const res = await fetch(METRO_ZIP_URL, { signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      buffer = Buffer.from(await res.arrayBuffer());
      sourceLabel = 'reclaimchennai/India_GTFS maharashtra/pune/metro.zip';
      // Keep local cache refreshed atomically for offline builds
      const tmpZip = `${LOCAL_METRO_ZIP}.tmp`;
      fs.writeFileSync(tmpZip, buffer);
      fs.renameSync(tmpZip, LOCAL_METRO_ZIP);
    }
  } catch {
    // Fall back to cached local metro.zip below
  }

  if (!buffer && fs.existsSync(LOCAL_METRO_ZIP)) {
    buffer = fs.readFileSync(LOCAL_METRO_ZIP);
    sourceLabel = 'scripts/gtfs-source/metro.zip (cached India_GTFS)';
  }

  let metroDataset;
  if (buffer) {
    try {
      metroDataset = compileMetroFromZipBuffer(buffer, sourceLabel);
    } catch (err) {
      if (fs.existsSync(metroOutPath)) {
        console.warn(`[compile:gtfs] metro compile failed (${err.message}); keeping existing gtfs_metro.json (ok: false)`);
        const existing = JSON.parse(fs.readFileSync(metroOutPath, 'utf8'));
        return { path: metroOutPath, bytes: fs.statSync(metroOutPath).size, ok: false, dataset: existing };
      }
      metroDataset = buildSyntheticMetroFromNetwork(network);
    }
  } else if (fs.existsSync(metroOutPath)) {
    console.warn('[compile:gtfs] metro.zip unavailable; keeping existing gtfs_metro.json (ok: false)');
    const existing = JSON.parse(fs.readFileSync(metroOutPath, 'utf8'));
    return { path: metroOutPath, bytes: fs.statSync(metroOutPath).size, ok: false, dataset: existing };
  } else {
    console.warn('[compile:gtfs] metro.zip unavailable and no prior snapshot; synthesising gtfs_metro.json from headways');
    metroDataset = buildSyntheticMetroFromNetwork(network);
  }

  writeAtomic(metroOutPath, JSON.stringify(metroDataset));
  return {
    path: metroOutPath,
    bytes: fs.statSync(metroOutPath).size,
    ok: true,
    dataset: metroDataset,
  };
}

function normalizeStationName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(station|metro|line\s*\d|bhavan|chowk)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function compileStationLinks(network, metroDataset) {
  const stopById = new Map(metroDataset.stops.map((s) => [s.id, s]));
  const stopsByLine = { pink: new Set(), purple: new Set(), aqua: new Set() };
  for (const route of metroDataset.routes) {
    for (const sid of route.stopIds) {
      stopsByLine[route.lineId]?.add(sid);
    }
  }

  const links = [];
  for (const line of network.lines) {
    const candidateIds = [...(stopsByLine[line.id] || [])];
    const candidates = candidateIds.map((id) => stopById.get(id)).filter(Boolean);

    for (const member of line.membership) {
      const appStation = network.stations[member.stationId];
      if (!appStation) continue;
      const overrideKey = `${line.id}:${member.stationId}`;
      let gtfsStopId = null;

      // 1. Exact normalized name match among this line's GTFS stops
      const normApp = normalizeStationName(appStation.name.en);
      const nameMatch = candidates.find(
        (c) => normalizeStationName(c.name) === normApp
      );
      if (nameMatch) {
        gtfsStopId = nameMatch.id;
      }

      // 2. Nearest GTFS stop on this line within 150 m
      if (!gtfsStopId) {
        let bestDist = 150;
        let bestId = null;
        for (const c of candidates) {
          const d = haversineMeters(appStation.lat, appStation.lng, c.lat, c.lng);
          if (d <= bestDist) {
            bestDist = d;
            bestId = c.id;
          }
        }
        gtfsStopId = bestId;
      }

      // 3. Manual override table (§7.4 rule 3)
      if (Object.prototype.hasOwnProperty.call(MANUAL_STATION_LINK_OVERRIDES, overrideKey)) {
        const overrideVal = MANUAL_STATION_LINK_OVERRIDES[overrideKey];
        if (overrideVal === null) {
          gtfsStopId = null;
        } else if (stopById.has(overrideVal)) {
          gtfsStopId = overrideVal;
        }
      }

      links.push({
        appStationId: member.stationId,
        gtfsStopId,
        line: line.id,
      });
    }
  }

  const linksDataset = {
    schemaVersion: SCHEMA_VERSION,
    generatedAtIso: new Date().toISOString(),
    links,
  };

  const linksOutPath = path.join(OUT_DIR, 'gtfs_station_links.json');
  writeAtomic(linksOutPath, JSON.stringify(linksDataset, null, 2) + '\n');
  return {
    path: linksOutPath,
    bytes: fs.statSync(linksOutPath).size,
    linkedCount: links.filter((l) => l.gtfsStopId !== null).length,
    totalCount: links.length,
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const network = JSON.parse(fs.readFileSync(METRO_NETWORK_PATH, 'utf8'));

  const busResult = await compileBusGtfs();
  const metroResult = await compileMetroGtfs(network);
  const linksResult = compileStationLinks(network, metroResult.dataset);

  console.log('[compile:gtfs] Done!');
  console.log(
    `  gtfs_bus.json:           ${busResult.bytes} bytes (routes=${busResult.routesCount}, stops=${busResult.stopsCount}, departures=${busResult.totalDepartures})`
  );
  console.log(
    `  gtfs_metro.json:         ${metroResult.bytes} bytes (ok=${metroResult.ok}, synthetic=${metroResult.dataset.synthetic}, routes=${metroResult.dataset.routes.length}, stops=${metroResult.dataset.stops.length})`
  );
  console.log(
    `  gtfs_station_links.json: ${linksResult.bytes} bytes (linked=${linksResult.linkedCount}/${linksResult.totalCount})`
  );
}

main().catch((err) => {
  console.error('[compile:gtfs] Failed:', err);
  process.exit(1);
});
