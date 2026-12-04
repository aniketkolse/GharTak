import fs from 'node:fs';
import path from 'node:path';
import { getISTParts, haversineKm, type LatLng } from './doorToDoorEngine';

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
  nextStopName: string;
  etaNextStopSec: number;
  speedKmh: number;
  fareMinInr: number;
  fareMaxInr: number;
  frequencyMin: number;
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

/**
 * Official Pune PMPML non-AC / general stage fare calculator:
 *   <= 2 km: ₹10 | <= 5 km: ₹15 | <= 10 km: ₹20 | <= 15 km: ₹25 | <= 20 km: ₹30 | <= 30 km: ₹40 | >30 km: ₹50
 */
export function calculatePmpmlStageFare(distanceKm: number, isAc = false): number {
  const km = Math.max(0.5, Number.isFinite(distanceKm) ? distanceKm : 2);
  let fare = 10;
  if (km <= 2) fare = 10;
  else if (km <= 5) fare = 15;
  else if (km <= 10) fare = 20;
  else if (km <= 15) fare = 25;
  else if (km <= 20) fare = 30;
  else if (km <= 30) fare = 40;
  else fare = 50;
  return isAc ? fare + 10 : fare;
}

function loadCompiledGtfs(): CompiledGtfsData | null {
  if (cachedCompiled) return cachedCompiled;
  const candidates = [
    path.resolve(process.cwd(), 'server', 'data', 'pmpml_gtfs_compiled.json'),
    path.resolve(process.cwd(), 'data', 'pmpml_gtfs_compiled.json'),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) return null;
  cachedCompiled = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as CompiledGtfsData;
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
): { nextStopName: string; etaNextStopSec: number } {
  const offsets = route.stopOffsetsMin;
  for (let i = 0; i < offsets.length; i += 1) {
    if (offsets[i] >= elapsedMin) {
      const stop = stops[route.stopIds[i]];
      return {
        nextStopName: stop?.name || route.headsign,
        etaNextStopSec: Math.max(15, Math.round((offsets[i] - elapsedMin) * 60)),
      };
    }
  }
  const lastStop = stops[route.stopIds[route.stopIds.length - 1]];
  return {
    nextStopName: lastStop?.name || route.headsign,
    etaNextStopSec: 60,
  };
}

function synthesizeGtfsRealtimeBuses(now = new Date()): LivePmpmlBus[] {
  const gtfs = loadCompiledGtfs();
  if (!gtfs) return [];

  const { hour, minute } = getISTParts(now);
  const secOfDay = (hour * 60 + minute) * 60 + now.getSeconds();
  const minOfDay = secOfDay / 60;
  const updatedAtIso = now.toISOString();

  const buses: LivePmpmlBus[] = [];
  for (const route of Object.values(gtfs.routesById)) {
    const dur = Math.max(10, route.durationMin);
    for (let tIdx = 0; tIdx < route.departuresMin.length; tIdx += 1) {
      const depMin = route.departuresMin[tIdx];
      if (minOfDay < depMin || minOfDay > depMin + dur) continue;
      const elapsedMin = minOfDay - depMin;
      const progress = Math.max(0, Math.min(1, elapsedMin / dur));
      const pos = interpolateShapePoint(route.shape, progress);
      const { nextStopName, etaNextStopSec } = computeNextStopForProgress(route, gtfs.stops, elapsedMin);
      const firstStop = gtfs.stops[route.stopIds[0]];
      const lastStop = gtfs.stops[route.stopIds[route.stopIds.length - 1]];
      const routeDistKm = firstStop && lastStop ? haversineKm(firstStop, lastStop) * 1.25 : 12;

      buses.push({
        id: `gtfs-${route.routeId}-${tIdx}`,
        registration: `PMPML ${route.routeNumber}`,
        routeId: route.routeId,
        routeNumber: route.routeNumber,
        routeName: route.longName,
        headsign: route.headsign,
        direction: route.direction,
        lat: pos.lat,
        lng: pos.lng,
        bearingDeg: pos.bearingDeg,
        isAc: false,
        isMetroFeeder: route.isMetroFeeder,
        nextStopName,
        etaNextStopSec,
        speedKmh: 21,
        fareMinInr: 10,
        fareMaxInr: calculatePmpmlStageFare(routeDistKm, false),
        frequencyMin: route.frequencyMin,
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
        const routeId = String(row[1] ?? '').trim();
        const lat = Number(row[2]);
        const lng = Number(row[3]);
        const bearing = Number(row[4]) || 0;
        const fixEpoch = Number(row[5]) || Math.floor(nowMs / 1000);
        const flags = String(row[6] ?? '');
        const etaFlat = Array.isArray(row[7]) ? row[7] : [];

        if (!reg || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        // Ensure point is in Pune metropolitan bounds
        if (lat < 18.25 || lat > 18.85 || lng < 73.55 || lng > 74.2) continue;

        const route = gtfs?.routesById[routeId];
        const routeNumber = route?.routeNumber || routeId;
        const routeName = route?.longName || `PMPML Route ${routeNumber}`;
        const headsign = route?.headsign || routeName;
        const isAc = flags.includes('a');

        let nextStopName = headsign;
        let etaNextStopSec = 90;
        if (route && gtfs && etaFlat.length >= 2) {
          const stopIdx = Number(etaFlat[0]);
          const dtSec = Number(etaFlat[1]);
          if (Number.isFinite(stopIdx) && stopIdx >= 0 && stopIdx < route.stopIds.length) {
            const stId = route.stopIds[stopIdx];
            nextStopName = gtfs.stops[stId]?.name || headsign;
            const ageSec = Math.max(0, Math.floor(nowMs / 1000) - fixEpoch);
            if (Number.isFinite(dtSec)) {
              etaNextStopSec = Math.max(15, dtSec - ageSec);
            }
          }
        }

        const firstStop = route && gtfs ? gtfs.stops[route.stopIds[0]] : null;
        const lastStop = route && gtfs ? gtfs.stops[route.stopIds[route.stopIds.length - 1]] : null;
        const routeDistKm = firstStop && lastStop ? haversineKm(firstStop, lastStop) * 1.25 : 14;

        parsed.push({
          id: `live-${reg}`,
          registration: reg,
          routeId,
          routeNumber,
          routeName,
          headsign,
          direction: route?.direction ?? 'UP',
          lat: Math.round(lat * 100000) / 100000,
          lng: Math.round(lng * 100000) / 100000,
          bearingDeg: Math.round((bearing + 360) % 360),
          isAc,
          isMetroFeeder: route?.isMetroFeeder ?? /F|MS-|METRO/i.test(routeNumber),
          nextStopName,
          etaNextStopSec,
          speedKmh: 22,
          fareMinInr: 10,
          fareMaxInr: calculatePmpmlStageFare(routeDistKm, isAc),
          frequencyMin: route?.frequencyMin ?? 20,
          source: 'reclaim_live',
          updatedAtIso,
        });
      }

      if (parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Try next URL or fall back to GTFS real-time synthesis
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
  if (
    options.nowMs !== undefined ||
    !cachedLiveFetch ||
    nowMs - cachedLiveFetch.fetchedAtMs > 8_000
  ) {
    const live = options.nowMs === undefined ? await fetchReclaimLiveBuses() : null;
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
    const padLat = 0.008;
    const padLng = 0.008;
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
  const byId = gtfs.routesById[clean];
  const matched =
    byId ||
    Object.values(gtfs.routesById).find(
      (r) => r.routeNumber.toUpperCase() === clean.toUpperCase()
    );
  if (!matched) return null;

  const stops = matched.stopIds
    .map((sid) => gtfs.stops[sid])
    .filter((s): s is CompiledGtfsStop => Boolean(s));

  return {
    routeId: matched.routeId,
    routeNumber: matched.routeNumber,
    routeName: matched.longName,
    headsign: matched.headsign,
    direction: matched.direction,
    isMetroFeeder: matched.isMetroFeeder,
    frequencyMin: matched.frequencyMin,
    durationMin: matched.durationMin,
    stops,
    shape: matched.shape,
  };
}
