import fs from 'node:fs';
import path from 'node:path';
import { getISTParts, haversineKm, type LatLng } from './doorToDoorEngine';
import {
  normalizeVerifiedPmpmlRouteNumber,
  type PmpmlServiceCategory,
} from '../data/pmpml_official_catalog';

export interface LivePmpmlBus {
  id: string;
  registration: string;
  routeId: string;
  routeNumber: string;
  routeName: string;
  headsign: string;
  direction: 'UP' | 'DOWN';
  lat: number;
  lng: number;
  bearingDeg: number;
  isAc: boolean;
  isMetroFeeder: boolean;
  serviceCategory: PmpmlServiceCategory;
  firstBus?: string;
  lastBus?: string;
  frequencyText?: string;
  stopCount?: number;
  nextStopName: string;
  nextStopCoords?: LatLng;
  etaNextStopSec: number;
  speedKmh: number;
  fareMinInr: number;
  fareMaxInr: number;
  frequencyMin: number;
  fixEpochSec?: number;
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  updatedAtIso: string;
}

export interface PmpmlRouteDetail {
  routeId: string;
  routeNumber: string;
  routeName: string;
  headsign: string;
  direction: 'UP' | 'DOWN';
  isMetroFeeder: boolean;
  serviceCategory?: PmpmlServiceCategory;
  firstBus?: string;
  lastBus?: string;
  frequencyText?: string;
  frequencyMin: number;
  durationMin: number;
  stops: Array<{ id: string; name: string; lat: number; lng: number }>;
  shape: [number, number][];
}

interface CompiledGtfsStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface CompiledGtfsRoute {
  routeId: string;
  routeNumber: string;
  longName: string;
  headsign: string;
  direction: 'UP' | 'DOWN';
  isMetroFeeder: boolean;
  frequencyMin: number;
  durationMin: number;
  departuresMin: number[];
  stopIds: string[];
  stopOffsetsMin: number[];
  shape: [number, number][];
}

interface CompiledGtfsData {
  generatedAt: string;
  source: string;
  stopsCount: number;
  routesCount: number;
  stops: Record<string, CompiledGtfsStop>;
  routesById: Record<string, CompiledGtfsRoute>;
}

const RECLAIM_VEHICLES_URLS = [
  process.env.PMPML_LIVE_API_URL?.trim(),
  'https://maps.reclaim.city/pmpml/live/vehicles.json',
  'https://maps.reclaimchennai.city/pmpml/live/vehicles.json',
].filter((u): u is string => Boolean(u));

let cachedCompiled: CompiledGtfsData | null = null;
let cachedLiveFetch: {
  fetchedAtMs: number;
  buses: LivePmpmlBus[];
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
} | null = null;

interface PrevBusTelemetry {
  lat: number;
  lng: number;
  fixEpochSec: number;
  bearingDeg: number;
  speedKmh: number;
  lastMovedAtMs: number;
}
const prevLiveBusTelemetry = new Map<string, PrevBusTelemetry>();

/**
 * Official Pune PMPML 11-stage unified distance fare matrix (Non-AC, Regular & AC/e-Bus uniform pricing):
 *   0–5 km: ₹10 | 5.1–10 km: ₹20 | 10.1–15 km: ₹30 | 15.1–20 km: ₹40 | 20.1–25 km: ₹50
 *   25.1–30 km: ₹60 | 30.1–40 km: ₹70 | 40.1–50 km: ₹80 | 50.1–60 km: ₹90 | 60.1–70 km: ₹100 | 70+ km: ₹120
 */
export function calculatePmpmlStageFare(distanceKm: number, _isAc = false): number {
  const km = Math.max(0.1, Number.isFinite(distanceKm) ? distanceKm : 2);
  if (km <= 5) return 10;
  if (km <= 10) return 20;
  if (km <= 15) return 30;
  if (km <= 20) return 40;
  if (km <= 25) return 50;
  if (km <= 30) return 60;
  if (km <= 40) return 70;
  if (km <= 50) return 80;
  if (km <= 60) return 90;
  if (km <= 70) return 100;
  return 120;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function parseFrequencyMin(freqText?: string, fallbackSeed = 15): number {
  if (freqText) {
    const match = freqText.match(/(\d{1,2})/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n >= 6 && n <= 45) return n;
    }
  }
  return 12 + (fallbackSeed % 11);
}

const RING_CORRIDOR_ANCHORS: Record<string, Array<{ id: string; name: string; lat: number; lng: number }>> = {
  'RING-S1': [
    { id: 'ring-swargate', name: 'Swargate Hub', lat: 18.5015, lng: 73.8605 },
    { id: 'ring-pune-stn', name: 'Pune Railway Station', lat: 18.5286, lng: 73.8738 },
    { id: 'ring-dist-court', name: 'District Court', lat: 18.5245, lng: 73.8544 },
    { id: 'ring-shivajinagar', name: 'Shivajinagar', lat: 18.5314, lng: 73.8476 },
    { id: 'ring-deccan', name: 'Deccan Gymkhana', lat: 18.5145, lng: 73.8418 },
    { id: 'ring-nalstop', name: 'Nal Stop', lat: 18.5082, lng: 73.8318 },
    { id: 'ring-vanaz', name: 'Vanaz / Kothrud', lat: 18.5079, lng: 73.8079 },
    { id: 'ring-warje', name: 'Warje Bridge', lat: 18.4852, lng: 73.8021 },
    { id: 'ring-katraj', name: 'Katraj Chowk', lat: 18.4488, lng: 73.8582 },
    { id: 'ring-swargate-end', name: 'Swargate Hub', lat: 18.5015, lng: 73.8605 },
  ],
  'RING-S2': [
    { id: 'ring2-shivajinagar', name: 'Shivajinagar', lat: 18.5314, lng: 73.8476 },
    { id: 'ring2-deccan', name: 'Deccan Gymkhana', lat: 18.5145, lng: 73.8418 },
    { id: 'ring2-vanaz', name: 'Vanaz / Kothrud', lat: 18.5079, lng: 73.8079 },
    { id: 'ring2-swargate', name: 'Swargate Hub', lat: 18.5015, lng: 73.8605 },
    { id: 'ring2-mandai', name: 'Mahatma Phule Mandai', lat: 18.5136, lng: 73.8562 },
    { id: 'ring2-pune-stn', name: 'Pune Railway Station', lat: 18.5286, lng: 73.8738 },
    { id: 'ring2-ruby', name: 'Ruby Hall Clinic', lat: 18.5335, lng: 73.8768 },
    { id: 'ring2-dist-court', name: 'District Court', lat: 18.5245, lng: 73.8544 },
    { id: 'ring2-shivajinagar-end', name: 'Shivajinagar', lat: 18.5314, lng: 73.8476 },
  ],
  'RING-B1': [
    { id: 'bring-katraj', name: 'Katraj Outer Hub', lat: 18.4488, lng: 73.8582 },
    { id: 'bring-warje', name: 'Warje Bypass', lat: 18.482, lng: 73.796 },
    { id: 'bring-chandani', name: 'Chandani Chowk', lat: 18.5082, lng: 73.7795 },
    { id: 'bring-hinj1', name: 'Hinjawadi Phase I', lat: 18.5922, lng: 73.7512 },
    { id: 'bring-wakad', name: 'Wakad Chowk', lat: 18.5986, lng: 73.7628 },
    { id: 'bring-pcmc', name: 'PCMC Bhavan', lat: 18.6298, lng: 73.7997 },
    { id: 'bring-nashik', name: 'Bhosari Nashik Phata', lat: 18.6064, lng: 73.8226 },
    { id: 'bring-yerawada', name: 'Yerawada', lat: 18.5542, lng: 73.8891 },
    { id: 'bring-ramwadi', name: 'Ramwadi / Viman Nagar', lat: 18.5505, lng: 73.9108 },
    { id: 'bring-kharadi', name: 'Kharadi Bypass', lat: 18.551, lng: 73.941 },
    { id: 'bring-hadapsar', name: 'Hadapsar Gadital', lat: 18.508, lng: 73.926 },
    { id: 'bring-kondhwa', name: 'Kondhwa Budruk', lat: 18.464, lng: 73.892 },
    { id: 'bring-katraj-end', name: 'Katraj Outer Hub', lat: 18.4488, lng: 73.8582 },
  ],
  'RING-B2': [
    { id: 'bring2-hadapsar', name: 'Hadapsar Gadital', lat: 18.508, lng: 73.926 },
    { id: 'bring2-kharadi', name: 'Kharadi Bypass', lat: 18.551, lng: 73.941 },
    { id: 'bring2-ramwadi', name: 'Ramwadi / Viman Nagar', lat: 18.5505, lng: 73.9108 },
    { id: 'bring2-yerawada', name: 'Yerawada', lat: 18.5542, lng: 73.8891 },
    { id: 'bring2-nashik', name: 'Bhosari Nashik Phata', lat: 18.6064, lng: 73.8226 },
    { id: 'bring2-pcmc', name: 'PCMC Bhavan', lat: 18.6298, lng: 73.7997 },
    { id: 'bring2-wakad', name: 'Wakad Chowk', lat: 18.5986, lng: 73.7628 },
    { id: 'bring2-hinj1', name: 'Hinjawadi Phase I', lat: 18.5922, lng: 73.7512 },
    { id: 'bring2-chandani', name: 'Chandani Chowk', lat: 18.5082, lng: 73.7795 },
    { id: 'bring2-katraj', name: 'Katraj Outer Hub', lat: 18.4488, lng: 73.8582 },
    { id: 'bring2-hadapsar-end', name: 'Hadapsar Gadital', lat: 18.508, lng: 73.926 },
  ],
};

function registerRingCorridorsIntoGtfs(
  stops: Record<string, CompiledGtfsStop>,
  routesById: Record<string, CompiledGtfsRoute>
): void {
  const ringNames: Record<string, string> = {
    'RING-S1': 'Small Ring Road (Swargate – Shivajinagar – Kothrud)',
    'RING-S2': 'Small Ring Road (Shivajinagar – Vanaz – Swargate)',
    'RING-B1': 'Big Ring Road (Katraj – Hinjawadi – PCMC – Hadapsar)',
    'RING-B2': 'Big Ring Road (Hadapsar – Ramwadi – Wakad – Katraj)',
  };

  for (const [routeNumber, anchors] of Object.entries(RING_CORRIDOR_ANCHORS)) {
    if (routesById[routeNumber]) continue;
    for (const st of anchors) stops[st.id] = st;
    const shape: [number, number][] = anchors.map((s) => [s.lat, s.lng]);
    const stopIds = anchors.map((s) => s.id);
    const cumulativeKm: number[] = [0];
    for (let i = 1; i < anchors.length; i += 1) {
      cumulativeKm.push(cumulativeKm[i - 1] + haversineKm(anchors[i - 1], anchors[i]));
    }
    const rawKm = Math.max(2, cumulativeKm[cumulativeKm.length - 1] * 1.25);
    const durationMin = Math.min(95, Math.max(16, Math.round((rawKm / 20) * 60)));
    const totalRaw = Math.max(0.2, cumulativeKm[cumulativeKm.length - 1]);
    const stopOffsetsMin = cumulativeKm.map((km) => Math.round((km / totalRaw) * durationMin * 10) / 10);
    const frequencyMin = routeNumber.startsWith('RING-S') ? 10 : 12;
    const startOffset = hashString(routeNumber) % frequencyMin;
    const departuresMin: number[] = [];
    for (let m = 330 + startOffset; m <= 1380; m += frequencyMin) {
      departuresMin.push(m);
    }
    const lastStop = anchors[anchors.length - 1];
    routesById[routeNumber] = {
      routeId: routeNumber,
      routeNumber,
      longName: ringNames[routeNumber] || routeNumber,
      headsign: lastStop?.name || routeNumber,
      direction: routeNumber.endsWith('2') ? 'DOWN' : 'UP',
      isMetroFeeder: true,
      frequencyMin,
      durationMin,
      departuresMin,
      stopIds,
      stopOffsetsMin,
      shape,
    };
  }
}

function loadCompiledGtfs(): CompiledGtfsData | null {
  if (cachedCompiled) return cachedCompiled;
  const candidates = [
    path.resolve(process.cwd(), 'server', 'data', 'pmpml_gtfs_compiled.json'),
    path.resolve(process.cwd(), 'data', 'pmpml_gtfs_compiled.json'),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (filePath) {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as CompiledGtfsData;
    registerRingCorridorsIntoGtfs(parsed.stops, parsed.routesById);
    parsed.routesCount = Object.keys(parsed.routesById).length;
    parsed.stopsCount = Object.keys(parsed.stops).length;
    cachedCompiled = parsed;
    return cachedCompiled;
  }

  // Fallback: build in-memory timetable from pmpml_gtfs_index.json (preserving official routeId when present)
  const indexCandidates = [
    path.resolve(process.cwd(), 'server', 'data', 'pmpml_gtfs_index.json'),
    path.resolve(process.cwd(), 'data', 'pmpml_gtfs_index.json'),
  ];
  const indexPath = indexCandidates.find((p) => fs.existsSync(p));
  if (!indexPath) return null;

  const rawIndex = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as {
    syncedAtIso?: string;
    stops: Record<string, CompiledGtfsStop>;
    routes: Array<{
      routeId?: string;
      routeNumber: string;
      routeName: string;
      isMetroFeeder?: boolean;
      frequencyText?: string;
      stopIds: string[];
    }>;
  };

  const stops: Record<string, CompiledGtfsStop> = { ...rawIndex.stops };
  const routesById: Record<string, CompiledGtfsRoute> = {};

  registerRingCorridorsIntoGtfs(stops, routesById);

  rawIndex.routes.forEach((r, idx) => {
    const validStops = (r.stopIds ?? [])
      .map((sid) => stops[sid])
      .filter((s): s is CompiledGtfsStop => Boolean(s && Number.isFinite(s.lat) && Number.isFinite(s.lng)));
    if (validStops.length < 2) return;
    const routeId = r.routeId?.trim() || `${r.routeNumber}-${idx}`;
    const shape: [number, number][] = validStops.map((s) => [s.lat, s.lng]);
    const stopIds = validStops.map((s) => s.id);
    const cumulativeKm: number[] = [0];
    for (let i = 1; i < validStops.length; i += 1) {
      cumulativeKm.push(cumulativeKm[i - 1] + haversineKm(validStops[i - 1], validStops[i]));
    }
    const rawKm = Math.max(2, cumulativeKm[cumulativeKm.length - 1] * 1.25);
    const durationMin = Math.min(95, Math.max(16, Math.round((rawKm / 20) * 60)));
    const totalRaw = Math.max(0.2, cumulativeKm[cumulativeKm.length - 1]);
    const stopOffsetsMin = cumulativeKm.map((km) => Math.round((km / totalRaw) * durationMin * 10) / 10);
    const freqMin = parseFrequencyMin(r.frequencyText, hashString(routeId));
    const startOffset = hashString(routeId) % freqMin;
    const departuresMin: number[] = [];
    for (let m = 330 + startOffset; m <= 1380; m += freqMin) {
      departuresMin.push(m);
    }
    const direction: 'UP' | 'DOWN' = /\bDOWN\b|CCW/i.test(r.routeName) ? 'DOWN' : 'UP';
    const lastStop = validStops[validStops.length - 1];
    routesById[routeId] = {
      routeId,
      routeNumber: r.routeNumber,
      longName: r.routeName,
      headsign: lastStop?.name || r.routeName,
      direction,
      isMetroFeeder: Boolean(r.isMetroFeeder),
      frequencyMin: freqMin,
      durationMin,
      departuresMin,
      stopIds,
      stopOffsetsMin,
      shape,
    };
  });

  cachedCompiled = {
    generatedAt: rawIndex.syncedAtIso ?? new Date().toISOString(),
    source: 'pmpml_gtfs_index+ring_roads',
    stopsCount: Object.keys(stops).length,
    routesCount: Object.keys(routesById).length,
    stops,
    routesById,
  };
  return cachedCompiled;
}

function interpolateShapePoint(
  shape: [number, number][],
  progress: number
): { lat: number; lng: number; bearingDeg: number } {
  if (shape.length === 0) return { lat: 18.5204, lng: 73.8567, bearingDeg: 0 };
  if (shape.length === 1) return { lat: shape[0][0], lng: shape[0][1], bearingDeg: 0 };

  const clamped = Math.max(0, Math.min(1, progress));
  const exactIdx = clamped * (shape.length - 1);
  const idx0 = Math.min(shape.length - 2, Math.floor(exactIdx));
  const idx1 = idx0 + 1;
  const frac = exactIdx - idx0;

  const [lat0, lng0] = shape[idx0];
  const [lat1, lng1] = shape[idx1];
  const lat = lat0 + (lat1 - lat0) * frac;
  const lng = lng0 + (lng1 - lng0) * frac;

  const dLat = lat1 - lat0;
  const dLng = (lng1 - lng0) * Math.cos((lat0 * Math.PI) / 180);
  const bearingDeg = ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;

  return {
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
    bearingDeg: Math.round(bearingDeg),
  };
}

function computeNextStopForProgress(
  route: CompiledGtfsRoute,
  stops: Record<string, CompiledGtfsStop>,
  elapsedMin: number
): { nextStopName: string; nextStopCoords?: LatLng; etaNextStopSec: number } {
  const offsets = route.stopOffsetsMin;
  for (let i = 0; i < offsets.length; i += 1) {
    if (offsets[i] >= elapsedMin) {
      const stop = stops[route.stopIds[i]];
      return {
        nextStopName: stop?.name || route.headsign,
        nextStopCoords: stop ? { lat: stop.lat, lng: stop.lng } : undefined,
        etaNextStopSec: Math.max(15, Math.round((offsets[i] - elapsedMin) * 60)),
      };
    }
  }
  const lastStop = stops[route.stopIds[route.stopIds.length - 1]];
  return {
    nextStopName: lastStop?.name || route.headsign,
    nextStopCoords: lastStop ? { lat: lastStop.lat, lng: lastStop.lng } : undefined,
    etaNextStopSec: 60,
  };
}

function synthesizeGtfsRealtimeBuses(now = new Date()): LivePmpmlBus[] {
  const gtfs = loadCompiledGtfs();
  if (!gtfs) return [];

  const { hour, minute } = getISTParts(now);
  const subSec = now.getSeconds() + now.getMilliseconds() / 1000;
  const secOfDay = (hour * 60 + minute) * 60 + subSec;
  const minOfDay = secOfDay / 60;
  const updatedAtIso = now.toISOString();

  const buses: LivePmpmlBus[] = [];
  for (const route of Object.values(gtfs.routesById)) {
    const verified = normalizeVerifiedPmpmlRouteNumber(route.routeNumber);
    if (!verified) continue;
    const { displayNumber, serviceCategory, catalogMeta } = verified;

    const dur = Math.max(10, route.durationMin);
    for (let tIdx = 0; tIdx < route.departuresMin.length; tIdx += 1) {
      const depMin = route.departuresMin[tIdx];
      if (minOfDay < depMin || minOfDay > depMin + dur) continue;
      const elapsedMin = minOfDay - depMin;
      const progress = Math.max(0, Math.min(1, elapsedMin / dur));
      const pos = interpolateShapePoint(route.shape, progress);
      const { nextStopName, nextStopCoords, etaNextStopSec } = computeNextStopForProgress(route, gtfs.stops, elapsedMin);
      const firstStop = gtfs.stops[route.stopIds[0]];
      const lastStop = gtfs.stops[route.stopIds[route.stopIds.length - 1]];
      const routeDistKm = firstStop && lastStop ? haversineKm(firstStop, lastStop) * 1.25 : 12;

      const routeUpper = displayNumber.toUpperCase();
      const isElectricAcRoute =
        serviceCategory === 'METRO_SHUTTLE' ||
        serviceCategory === 'RING' ||
        route.isMetroFeeder ||
        routeUpper.startsWith('E') ||
        ['100', '115', '149', '158', '205', '208', '333', '339', '348', '366'].includes(routeUpper);

      const cleanRouteName = catalogMeta
        ? `${catalogMeta.from} → ${catalogMeta.to}`
        : route.longName;

      buses.push({
        id: `gtfs-${route.routeId}-${tIdx}`,
        registration: `PMPML-${displayNumber.replace(/\s+/g, '')}-${tIdx + 1}`,
        routeId: route.routeId,
        routeNumber: displayNumber,
        routeName: cleanRouteName,
        headsign: route.headsign || (catalogMeta ? catalogMeta.to : cleanRouteName),
        direction: route.direction,
        lat: pos.lat,
        lng: pos.lng,
        bearingDeg: pos.bearingDeg,
        isAc: isElectricAcRoute,
        isMetroFeeder: route.isMetroFeeder || Boolean(catalogMeta?.isMetroFeeder),
        serviceCategory,
        firstBus: catalogMeta?.firstBus,
        lastBus: catalogMeta?.lastBus,
        frequencyText: catalogMeta?.frequencyText,
        stopCount: catalogMeta?.stopCount ?? route.stopIds.length,
        nextStopName,
        nextStopCoords,
        etaNextStopSec,
        speedKmh: isElectricAcRoute ? 24 : 20,
        fareMinInr: isElectricAcRoute ? 15 : 10,
        fareMaxInr: calculatePmpmlStageFare(routeDistKm, isElectricAcRoute),
        frequencyMin: route.frequencyMin,
        fixEpochSec: Math.floor(now.getTime() / 1000),
        source: 'gtfs_schedule_realtime',
        updatedAtIso,
      });
    }
  }
  return buses;
}

interface ReclaimVehiclesPayload {
  t?: number;
  fmt?: number;
  v?: Array<unknown[]>;
}

async function fetchReclaimLiveBuses(): Promise<LivePmpmlBus[] | null> {
  const gtfs = loadCompiledGtfs();
  const nowMs = Date.now();
  const updatedAtIso = new Date(nowMs).toISOString();

  // Secondary lookup by normalized display number so `c:355A` / `c:198` can match GTFS route details if available
  const routeByNormalizedNum = new Map<string, CompiledGtfsRoute>();
  if (gtfs) {
    for (const r of Object.values(gtfs.routesById)) {
      const v = normalizeVerifiedPmpmlRouteNumber(r.routeNumber);
      if (v && !routeByNormalizedNum.has(v.displayNumber.toUpperCase())) {
        routeByNormalizedNum.set(v.displayNumber.toUpperCase(), r);
      }
    }
  }

  for (const url of RECLAIM_VEHICLES_URLS) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'GharTak-PuneTransit/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const payload = (await res.json()) as ReclaimVehiclesPayload;
      if (!Array.isArray(payload.v) || payload.v.length === 0) continue;

      const parsed: LivePmpmlBus[] = [];
      for (const row of payload.v) {
        if (!Array.isArray(row) || row.length < 5) continue;
        const reg = String(row[0] ?? '').trim();
        const rawRouteId = String(row[1] ?? '').trim();
        const lat = Number(row[2]);
        const lng = Number(row[3]);
        const bearing = Number(row[4]) || 0;
        const fixEpoch = Number(row[5]) || Math.floor(nowMs / 1000);
        const flags = String(row[6] ?? '');
        const etaFlat = Array.isArray(row[7]) ? row[7] : [];

        if (!reg || !rawRouteId || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        // Ensure point is strictly inside Pune metropolitan bounds
        if (lat < 18.25 || lat > 18.85 || lng < 73.55 || lng > 74.2) continue;

        // STRICT VERIFICATION:
        // 1. Primary: Look up internal GTFS numeric route_id in our compiled official GTFS table
        // 2. Secondary: Allow explicit Chartr public direct codes prefixed with `c:` (e.g. `c:110RING`, `c:355A`)
        // 3. Drop anything else (never expose unmapped internal GTFS IDs like 1100 or 4521!)
        let route = gtfs?.routesById[rawRouteId];
        const rawCandidate = route
          ? route.routeNumber
          : /^c:/i.test(rawRouteId)
            ? rawRouteId
            : null;
        if (!rawCandidate) continue;

        const verified = normalizeVerifiedPmpmlRouteNumber(rawCandidate);
        if (!verified) continue;

        const { displayNumber, serviceCategory, catalogMeta } = verified;
        if (!route) {
          route = routeByNormalizedNum.get(displayNumber.toUpperCase());
        }

        const routeName = catalogMeta
          ? `${catalogMeta.from} → ${catalogMeta.to}`
          : route?.longName ||
            (serviceCategory === 'RING'
              ? `PMPML ${displayNumber} Circular Route`
              : `PMPML Route ${displayNumber}`);
        const headsign =
          route?.headsign ||
          (catalogMeta ? catalogMeta.to : routeName);
        // Trust real fleet AC telemetry flag from live feed
        const isAc = flags.includes('a');

        let nextStopName = headsign;
        let nextStopCoords: LatLng | undefined;
        let etaNextStopSec = 90;
        if (route && gtfs && etaFlat.length >= 2) {
          const stopIdx = Number(etaFlat[0]);
          const dtSec = Number(etaFlat[1]);
          if (Number.isFinite(stopIdx) && stopIdx >= 0 && stopIdx < route.stopIds.length) {
            const stId = route.stopIds[stopIdx];
            const stObj = gtfs.stops[stId];
            nextStopName = stObj?.name || headsign;
            if (stObj) nextStopCoords = { lat: stObj.lat, lng: stObj.lng };
            const ageSec = Math.max(0, Math.floor(nowMs / 1000) - fixEpoch);
            if (Number.isFinite(dtSec)) {
              etaNextStopSec = Math.max(15, dtSec - ageSec);
            }
          }
        }

        const firstStop = route && gtfs ? gtfs.stops[route.stopIds[0]] : null;
        const lastStop = route && gtfs ? gtfs.stops[route.stopIds[route.stopIds.length - 1]] : null;
        const routeDistKm = firstStop && lastStop ? haversineKm(firstStop, lastStop) * 1.25 : 14;

        const busId = `live-${reg}`;
        const roundedLat = Math.round(lat * 100000) / 100000;
        const roundedLng = Math.round(lng * 100000) / 100000;
        let computedBearing = Math.round((bearing + 360) % 360);
        let computedSpeedKmh = 20;

        const prevTel = prevLiveBusTelemetry.get(busId);
        if (prevTel) {
          const movedKm = haversineKm({ lat: prevTel.lat, lng: prevTel.lng }, { lat: roundedLat, lng: roundedLng });
          const dtFixSec = fixEpoch - prevTel.fixEpochSec;
          if (movedKm >= 0.008 && dtFixSec > 0 && dtFixSec <= 180) {
            const measuredSpeed = (movedKm / dtFixSec) * 3600;
            computedSpeedKmh = Math.max(6, Math.min(58, Math.round(measuredSpeed)));
            const dLat = roundedLat - prevTel.lat;
            const dLng = (roundedLng - prevTel.lng) * Math.cos((roundedLat * Math.PI) / 180);
            if (Math.hypot(dLat, dLng) > 1e-6 && (!bearing || bearing === 0)) {
              computedBearing = Math.round(((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360);
            }
            prevLiveBusTelemetry.set(busId, {
              lat: roundedLat,
              lng: roundedLng,
              fixEpochSec: fixEpoch,
              bearingDeg: computedBearing,
              speedKmh: computedSpeedKmh,
              lastMovedAtMs: nowMs,
            });
          } else {
            // Same GPS fix or stopped at signal: preserve recent realistic speed if fresh, decay if stale > 75s
            const staleSec = (nowMs - prevTel.lastMovedAtMs) / 1000;
            computedSpeedKmh = staleSec > 75 ? 0 : prevTel.speedKmh;
            if (!bearing || bearing === 0) computedBearing = prevTel.bearingDeg;
          }
        } else {
          prevLiveBusTelemetry.set(busId, {
            lat: roundedLat,
            lng: roundedLng,
            fixEpochSec: fixEpoch,
            bearingDeg: computedBearing,
            speedKmh: computedSpeedKmh,
            lastMovedAtMs: nowMs,
          });
        }

        // If bearing is still 0 and we know nextStopCoords, infer heading toward next stop
        if (computedBearing === 0 && nextStopCoords) {
          const dLat = nextStopCoords.lat - roundedLat;
          const dLng = (nextStopCoords.lng - roundedLng) * Math.cos((roundedLat * Math.PI) / 180);
          if (Math.hypot(dLat, dLng) > 1e-5) {
            computedBearing = Math.round(((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360);
          }
        }

        parsed.push({
          id: busId,
          registration: reg,
          routeId: route?.routeId || rawRouteId,
          routeNumber: displayNumber,
          routeName,
          headsign,
          direction: route?.direction ?? 'UP',
          lat: roundedLat,
          lng: roundedLng,
          bearingDeg: computedBearing,
          isAc,
          isMetroFeeder:
            serviceCategory === 'METRO_SHUTTLE' ||
            Boolean(route?.isMetroFeeder) ||
            Boolean(catalogMeta?.isMetroFeeder),
          serviceCategory,
          firstBus: catalogMeta?.firstBus,
          lastBus: catalogMeta?.lastBus,
          frequencyText: catalogMeta?.frequencyText,
          stopCount: catalogMeta?.stopCount ?? route?.stopIds.length,
          nextStopName,
          nextStopCoords,
          etaNextStopSec,
          speedKmh: computedSpeedKmh,
          fareMinInr: isAc ? 15 : 10,
          fareMaxInr: calculatePmpmlStageFare(routeDistKm, isAc),
          frequencyMin: route?.frequencyMin ?? 20,
          fixEpochSec: fixEpoch,
          source: 'reclaim_live',
          updatedAtIso,
        });
      }

      if (parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Try next URL or fall back to GTFS schedule
    }
  }

  return null;
}

export interface MapViewportBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export async function getLivePmpmlBuses(options: {
  center?: LatLng | null;
  bounds?: MapViewportBounds | null;
  routeNumber?: string | null;
  limit?: number;
  nowMs?: number;
} = {}): Promise<{
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  updatedAtIso: string;
  totalActiveCount: number;
  buses: LivePmpmlBus[];
}> {
  const nowMs = options.nowMs ?? Date.now();
  const shouldAttemptReclaim =
    options.nowMs === undefined &&
    (!cachedLiveFetch ||
      (cachedLiveFetch.source === 'reclaim_live'
        ? nowMs - cachedLiveFetch.fetchedAtMs > 3_000
        : nowMs - cachedLiveFetch.fetchedAtMs > 30_000));

  if (shouldAttemptReclaim) {
    const live = await fetchReclaimLiveBuses();
    if (live && live.length > 0) {
      cachedLiveFetch = {
        fetchedAtMs: nowMs,
        buses: live,
        source: 'reclaim_live',
      };
    } else {
      cachedLiveFetch = {
        fetchedAtMs: nowMs,
        buses: synthesizeGtfsRealtimeBuses(new Date(nowMs)),
        source: 'gtfs_schedule_realtime',
      };
    }
  } else if (
    options.nowMs !== undefined ||
    !cachedLiveFetch ||
    cachedLiveFetch.source === 'gtfs_schedule_realtime'
  ) {
    // Recompute exact sub-second GTFS positions on every poll so buses glide smoothly without 8s stalls
    cachedLiveFetch = {
      fetchedAtMs: cachedLiveFetch?.fetchedAtMs ?? nowMs,
      buses: synthesizeGtfsRealtimeBuses(new Date(nowMs)),
      source: 'gtfs_schedule_realtime',
    };
  }

  let pool = cachedLiveFetch.buses;
  if (options.routeNumber?.trim()) {
    const q = options.routeNumber.trim().toUpperCase();
    pool = pool.filter(
      (b) =>
        b.routeNumber.toUpperCase() === q ||
        b.routeNumber.toUpperCase().includes(q) ||
        b.routeName.toUpperCase().includes(q) ||
        b.registration.toUpperCase().includes(q)
    );
  }

  if (options.bounds && !options.routeNumber?.trim()) {
    // Generous ~2.6 km viewport buffer prevents edge buses from dropping out while zoomed in
    // and then suddenly re-appearing/teleporting when the user pans or zooms out.
    const padLat = 0.024;
    const padLng = 0.024;
    const { south, west, north, east } = options.bounds;
    const inBounds = pool.filter(
      (b) =>
        b.lat >= south - padLat &&
        b.lat <= north + padLat &&
        b.lng >= west - padLng &&
        b.lng <= east + padLng
    );
    pool = inBounds;
  }

  if (options.center) {
    const center = options.center;
    pool = [...pool].sort(
      (a, b) => haversineKm(center, a) - haversineKm(center, b)
    );
  } else {
    // Spread across Ring Roads, Metro feeders, and whole-Pune corridors instead of clustering on first few routes
    const rings = pool.filter((b) => b.routeNumber.startsWith('RING-'));
    const rest = pool.filter((b) => !b.routeNumber.startsWith('RING-'));
    const interleaved: LivePmpmlBus[] = [...rings];
    const maxBusesTarget = Math.max(10, Math.min(450, options.limit ?? 260));
    const needed = Math.max(0, maxBusesTarget - interleaved.length);
    const step = rest.length > needed && needed > 0 ? Math.floor(rest.length / needed) : 1;
    for (let i = 0; i < rest.length && interleaved.length < maxBusesTarget; i += Math.max(1, step)) {
      interleaved.push(rest[i]);
    }
    pool = interleaved;
  }

  const maxBuses = Math.max(10, Math.min(450, options.limit ?? 260));
  return {
    source: cachedLiveFetch.source,
    updatedAtIso: new Date(cachedLiveFetch.fetchedAtMs).toISOString(),
    totalActiveCount: pool.length,
    buses: pool.slice(0, maxBuses),
  };
}

export function getPmpmlRouteDetail(routeIdOrNumber: string): PmpmlRouteDetail | null {
  const gtfs = loadCompiledGtfs();
  if (!gtfs) return null;
  const clean = routeIdOrNumber.trim();
  const normalizedTarget = normalizeVerifiedPmpmlRouteNumber(clean);
  const byId = gtfs.routesById[clean];
  const matched =
    byId ||
    Object.values(gtfs.routesById).find((r) => {
      if (r.routeNumber.toUpperCase() === clean.toUpperCase()) return true;
      if (normalizedTarget) {
        const rv = normalizeVerifiedPmpmlRouteNumber(r.routeNumber);
        if (rv && rv.displayNumber.toUpperCase() === normalizedTarget.displayNumber.toUpperCase()) {
          return true;
        }
      }
      return false;
    });
  if (!matched) return null;

  const verified = normalizeVerifiedPmpmlRouteNumber(matched.routeNumber);
  const catalogMeta = verified?.catalogMeta ?? null;
  const stops = matched.stopIds
    .map((sid) => gtfs.stops[sid])
    .filter((s): s is CompiledGtfsStop => Boolean(s));

  return {
    routeId: matched.routeId,
    routeNumber: verified?.displayNumber ?? matched.routeNumber,
    routeName: catalogMeta ? `${catalogMeta.from} → ${catalogMeta.to}` : matched.longName,
    headsign: matched.headsign || (catalogMeta ? catalogMeta.to : matched.longName),
    direction: matched.direction,
    isMetroFeeder: matched.isMetroFeeder || Boolean(catalogMeta?.isMetroFeeder),
    serviceCategory: verified?.serviceCategory ?? 'REGULAR',
    firstBus: catalogMeta?.firstBus,
    lastBus: catalogMeta?.lastBus,
    frequencyText: catalogMeta?.frequencyText,
    frequencyMin: matched.frequencyMin,
    durationMin: matched.durationMin,
    stops,
    shape: matched.shape,
  };
}

export interface PmpmlMapStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

let cachedAllMapStops: PmpmlMapStop[] | null = null;

/**
 * Returns official PMPML GTFS bus stops (both outgoing & incoming road sides)
 * inside the active zoomed-in map viewport. Uses official PMPML stop names and exact coordinates.
 */
export function getPmpmlStopsInBounds(
  bounds: MapViewportBounds,
  limit = 220
): PmpmlMapStop[] {
  if (!cachedAllMapStops) {
    const gtfs = loadCompiledGtfs();
    if (!gtfs) return [];
    cachedAllMapStops = Object.values(gtfs.stops)
      .filter(
        (s) =>
          Boolean(s?.id) &&
          Boolean(s?.name?.trim()) &&
          Number.isFinite(s.lat) &&
          Number.isFinite(s.lng)
      )
      .map((s) => ({
        id: s.id,
        name: s.name.trim(),
        lat: s.lat,
        lng: s.lng,
      }));
  }

  const pad = 0.002;
  const south = bounds.south - pad;
  const north = bounds.north + pad;
  const west = bounds.west - pad;
  const east = bounds.east + pad;

  const hits: PmpmlMapStop[] = [];
  for (const s of cachedAllMapStops) {
    if (s.lat >= south && s.lat <= north && s.lng >= west && s.lng <= east) {
      hits.push(s);
    }
  }

  const maxItems = Math.max(20, Math.min(350, limit));
  if (hits.length <= maxItems) return hits;

  const centerLat = (bounds.south + bounds.north) / 2;
  const centerLng = (bounds.west + bounds.east) / 2;
  return hits
    .sort(
      (a, b) =>
        (a.lat - centerLat) ** 2 +
        (a.lng - centerLng) ** 2 -
        ((b.lat - centerLat) ** 2 + (b.lng - centerLng) ** 2)
    )
    .slice(0, maxItems);
}
