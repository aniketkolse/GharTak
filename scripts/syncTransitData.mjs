#!/usr/bin/env node
/**
 * Zero-dependency Node 20+ OpenStreetMap transit sync script for GharTak (Pune Metro).
 *
 * Writes (atomically, only on success — never truncates existing fallback snapshots):
 *   server/data/osm_pune_transit.json
 *     Source: OpenStreetMap Overpass API (stations, subway entrances, subway tracks)
 *
 * NOTE (§7.6): GTFS timetable compilation lives exclusively in scripts/compilePmpmlGtfs.mjs
 * (`npm run compile:gtfs`). This script does NOT write any GTFS files.
 *
 * Run: npm run sync-transit
 */
import fs from 'node:fs';
import path from 'node:path';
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
    return {
      source: 'overpass',
      ok: true,
      count: `${nodes.length} nodes, ${tracks.length} tracks`,
      ms: Date.now() - started,
    };
  } catch (err) {
    return { source: 'overpass', ok: false, error: err.message, ms: Date.now() - started };
  }
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const result = await syncOverpass();

if (result.ok) {
  console.log(`[sync-transit] ${result.source}: OK (${result.count}, ${result.ms} ms)`);
} else {
  console.warn(`[sync-transit] ${result.source}: FAILED (${result.error}) — kept bundled snapshot`);
}

const osm = path.join(DATA_DIR, 'osm_pune_transit.json');
console.log(`[sync-transit] done — snapshot present: osm=${fs.existsSync(osm)}`);
if (!result.ok && !fs.existsSync(osm)) {
  console.error('[sync-transit] overpass failed and no bundled snapshot exists');
  process.exit(1);
}
