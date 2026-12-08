import { getISTParts, haversineKm, type LatLng } from './doorToDoorEngine';
import {
  calculatePmpmlStageFare,
  loadGtfsBusData,
  resolveBusRouteIdsByNumber,
  type GtfsBusRoute,
  type GtfsBusStop,
} from './gtfsData';
import {
  normalizeVerifiedPmpmlRouteNumber,
  type PmpmlServiceCategory,
} from '../data/pmpml_official_catalog';
import { registerLiveVehicleLookup } from './journeyPlanner';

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
  rawLat?: number;
  rawLng?: number;
  projectedMeters?: number;
  isStationary?: boolean;
  serverNowMs?: number;
  shapeProgressMeters?: number;
  crossTrackMeters?: number;
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  updatedAtIso: string;
}

export interface LiveVehicleShapeSnap {
  routeId: string;
  nextStopId: string;
  nextStopName: string;
  nextStopCoords?: LatLng;
  headsign: string;
  etaNextStopSec: number;
  progressMeters: number;
  crossTrackMeters: number;
  nextStopIndex: number;
}

export interface LiveBoardingEstimate {
  departSec: number;
  etaSec: number;
  vehicleId: string;
}

export interface LiveBusArrival {
  vehicleId: string;
  registration: string;
  routeId: string;
  routeNumber: string;
  headsign: string;
  etaMin: number;
  etaSec: number;
  arrivalTimeText: string;
  gapAfterPrevMin?: number;
  remainingRoadKm: number;
  speedKmh: number;
  isStationary: boolean;
  fixAgeSec: number;
  source: 'reclaim_live';
}

export interface BusLegLiveSchedule {
  liveFeedAvailable: boolean;
  liveArrivals: LiveBusArrival[];
  nextBus: LiveBusArrival | null;
  secondBus: {
    arrival: LiveBusArrival;
    afterFirstMin: number;
  } | null;
  thirdBus?: {
    arrival: LiveBusArrival;
    afterSecondMin: number;
    afterFirstMin: number;
  } | null;
  liveRouteNumbers: string[];
  routesWithoutLiveGps: string[];
}

export interface LiveBusCandidateQuery {
  routeId: string;
  routeNumber: string;
  boardingStopId: string;
  dropStopId: string;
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

type CompiledGtfsStop = GtfsBusStop;
type CompiledGtfsRoute = GtfsBusRoute;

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
  feedTimestampSec?: number;
} | null = null;
let inFlightLiveFetch: Promise<{
  buses: LivePmpmlBus[];
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  fetchedAtMs: number;
}> | null = null;

interface PrevBusTelemetry {
  lat: number;
  lng: number;
  fixEpochSec: number;
  bearingDeg: number;
  speedKmh: number;
  isStationary: boolean;
  lastMovedAtMs: number;
}
const prevLiveBusTelemetry = new Map<string, PrevBusTelemetry>();
const loggedUnmatchedRouteIds = new Set<string>();

interface RouteShapeIndex {
  routeId: string;
  shape: [number, number][];
  cumDistM: number[];
  totalDistM: number;
  stopProgressM: number[];
  stopIndexById: Map<string, number>;
}

const routeShapeIndexCache = new Map<string, RouteShapeIndex | null>();
const COS_PUNE_LAT = Math.cos((18.52 * Math.PI) / 180);
const METERS_PER_DEG_LAT = 111_320;
const METERS_PER_DEG_LNG = 111_320 * COS_PUNE_LAT;
const DEFAULT_FALLBACK_SPEED_KMH = 18;
const MAX_SHAPE_SNAP_CROSSTRACK_M = 500;

function segmentMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dy = (bLat - aLat) * METERS_PER_DEG_LAT;
  const dx = (bLng - aLng) * METERS_PER_DEG_LNG;
  return Math.hypot(dx, dy);
}

function projectPointOntoPolyline(
  shape: [number, number][],
  cumDistM: number[],
  lat: number,
  lng: number
): { progressM: number; crossTrackM: number } {
  if (shape.length === 0) return { progressM: 0, crossTrackM: Infinity };
  if (shape.length === 1) {
    return {
      progressM: 0,
      crossTrackM: segmentMeters(lat, lng, shape[0][0], shape[0][1]),
    };
  }

  let bestDistSq = Infinity;
  let bestProgressM = 0;

  for (let i = 0; i < shape.length - 1; i += 1) {
    const [aLat, aLng] = shape[i];
    const [bLat, bLng] = shape[i + 1];
    const abX = (bLng - aLng) * METERS_PER_DEG_LNG;
    const abY = (bLat - aLat) * METERS_PER_DEG_LAT;
    const apX = (lng - aLng) * METERS_PER_DEG_LNG;
    const apY = (lat - aLat) * METERS_PER_DEG_LAT;
    const abLenSq = abX * abX + abY * abY;
    const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, (apX * abX + apY * abY) / abLenSq)) : 0;
    const projX = abX * t;
    const projY = abY * t;
    const dx = apX - projX;
    const dy = apY - projY;
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      const segLen = Math.sqrt(abLenSq);
      bestProgressM = cumDistM[i] + segLen * t;
    }
  }

  return { progressM: bestProgressM, crossTrackM: Math.sqrt(bestDistSq) };
}

function getRouteShapeIndex(routeId: string): RouteShapeIndex | null {
  if (routeShapeIndexCache.has(routeId)) {
    return routeShapeIndexCache.get(routeId) ?? null;
  }
  const gtfs = loadCompiledGtfs();
  const route = gtfs?.routesById[routeId];
  if (!gtfs || !route) {
    routeShapeIndexCache.set(routeId, null);
    return null;
  }

  const shape: [number, number][] =
    route.shape.length >= 2
      ? route.shape
      : route.stopIds
          .map((sid) => gtfs.stops[sid])
          .filter((s): s is CompiledGtfsStop => Boolean(s))
          .map((s) => [s.lat, s.lng] as [number, number]);

  if (shape.length < 2) {
    routeShapeIndexCache.set(routeId, null);
    return null;
  }

  const cumDistM: number[] = [0];
  for (let i = 1; i < shape.length; i += 1) {
    cumDistM.push(cumDistM[i - 1] + segmentMeters(shape[i - 1][0], shape[i - 1][1], shape[i][0], shape[i][1]));
  }
  const totalDistM = cumDistM[cumDistM.length - 1] ?? 0;

  const stopProgressM: number[] = [];
  const stopIndexById = new Map<string, number>();
  let lastProg = 0;
  for (let i = 0; i < route.stopIds.length; i += 1) {
    const sid = route.stopIds[i];
    if (!stopIndexById.has(sid)) stopIndexById.set(sid, i);
    const st = gtfs.stops[sid];
    if (!st) {
      stopProgressM.push(lastProg);
      continue;
    }
    const { progressM } = projectPointOntoPolyline(shape, cumDistM, st.lat, st.lng);
    const monotonic = progressM >= lastProg ? progressM : lastProg;
    stopProgressM.push(monotonic);
    lastProg = monotonic;
  }

  const index: RouteShapeIndex = {
    routeId,
    shape,
    cumDistM,
    totalDistM,
    stopProgressM,
    stopIndexById,
  };
  routeShapeIndexCache.set(routeId, index);
  return index;
}

/**
 * Samples `(lat, lng, bearingDeg)` along a GTFS polyline at an exact cumulative distance `progressM`.
 */
export function samplePolylineAtProgressM(
  shape: [number, number][],
  cumDistM: number[],
  progressM: number
): { lat: number; lng: number; bearingDeg: number } {
  if (shape.length === 0) return { lat: 18.5204, lng: 73.8567, bearingDeg: 0 };
  if (shape.length === 1) return { lat: shape[0][0], lng: shape[0][1], bearingDeg: 0 };

  const totalDistM = cumDistM[cumDistM.length - 1] ?? 0;
  const targetM = Math.max(0, Math.min(totalDistM, progressM));

  let segIdx = 0;
  for (let i = 0; i < cumDistM.length - 1; i += 1) {
    if (cumDistM[i + 1] >= targetM) {
      segIdx = i;
      break;
    }
    segIdx = i;
  }

  const d0 = cumDistM[segIdx] ?? 0;
  const d1 = cumDistM[segIdx + 1] ?? d0;
  const span = d1 - d0;
  const frac = span > 1e-3 ? Math.max(0, Math.min(1, (targetM - d0) / span)) : 0;

  const [lat0, lng0] = shape[segIdx];
  const [lat1, lng1] = shape[Math.min(shape.length - 1, segIdx + 1)];
  const lat = lat0 + (lat1 - lat0) * frac;
  const lng = lng0 + (lng1 - lng0) * frac;

  const dLat = lat1 - lat0;
  const dLng = (lng1 - lng0) * Math.cos((lat0 * Math.PI) / 180);
  const bearingDeg =
    Math.hypot(dLat, dLng) > 1e-8
      ? Math.round(((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360)
      : 0;

  return {
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
    bearingDeg,
  };
}

export interface ProjectedBusPosition {
  lat: number;
  lng: number;
  bearingDeg: number;
  projectedMeters: number;
  progressMeters: number;
  crossTrackMeters: number;
  nextStopId: string;
  nextStopName: string;
  nextStopCoords?: LatLng;
  etaNextStopSec: number;
  headsign: string;
  nextStopIndex: number;
}

const MAX_PROJECTED_ADVANCE_METERS = 220;
const STOP_GUARD_CLEARANCE_METERS = 15;

/**
 * Projects a raw GPS bus fix forward along its verified GTFS route road polyline to compensate
 * for GPS beacon age (`nowMs - fixEpochSec`), while obeying signal-stop and bus-stop guards.
 */
export function projectBusForwardOnRoute(params: {
  routeId: string;
  rawLat: number;
  rawLng: number;
  fixEpochSec: number;
  nowMs: number;
  speedKmh: number;
  isStationary: boolean;
  rawBearingDeg: number;
}): ProjectedBusPosition | null {
  const {
    routeId,
    rawLat,
    rawLng,
    fixEpochSec,
    nowMs,
    speedKmh,
    isStationary,
    rawBearingDeg,
  } = params;
  const gtfs = loadCompiledGtfs();
  const route = gtfs?.routesById[routeId];
  const idx = getRouteShapeIndex(routeId);
  if (!gtfs || !route || !idx || route.stopIds.length === 0) return null;

  const { progressM, crossTrackM } = projectPointOntoPolyline(idx.shape, idx.cumDistM, rawLat, rawLng);
  if (!Number.isFinite(progressM) || crossTrackM > MAX_SHAPE_SNAP_CROSSTRACK_M) {
    return null;
  }

  let nextStopIndex = route.stopIds.length - 1;
  for (let i = 0; i < idx.stopProgressM.length; i += 1) {
    if (idx.stopProgressM[i] >= progressM + STOP_GUARD_CLEARANCE_METERS) {
      nextStopIndex = i;
      break;
    }
  }

  const nextStopProgressM = idx.stopProgressM[nextStopIndex] ?? progressM;
  const rawAgeSec = Math.max(0, nowMs / 1000 - fixEpochSec);

  let projectedProgressM = progressM;
  if (!isStationary && speedKmh >= 3 && rawAgeSec > 0) {
    // Linear up to 15s, smoothly damped asymptotically to 25s max so offline beacons never run away
    const effectiveAgeSec =
      rawAgeSec <= 15 ? rawAgeSec : 15 + 10 * (1 - Math.exp(-(rawAgeSec - 15) / 10));
    const clampedSpeedKmh = Math.min(58, Math.max(4, speedKmh));
    const speedMps = clampedSpeedKmh / 3.6;
    const rawAdvanceM = Math.min(MAX_PROJECTED_ADVANCE_METERS, effectiveAgeSec * speedMps);
    // Stop Arrival Guard: hold cleanly ~15m before the upcoming stop until GPS confirms departure
    const maxBeforeStopM = Math.max(progressM, nextStopProgressM - STOP_GUARD_CLEARANCE_METERS);
    projectedProgressM = Math.min(progressM + rawAdvanceM, maxBeforeStopM, idx.totalDistM);
  }

  const advanceM = Math.max(0, projectedProgressM - progressM);
  const sampled = samplePolylineAtProgressM(idx.shape, idx.cumDistM, projectedProgressM);

  const nextStopId = route.stopIds[nextStopIndex];
  const nextStopObj = gtfs.stops[nextStopId];
  const remainingMeters = Math.max(0, nextStopProgressM - projectedProgressM);
  const effectiveEtaSpeedKmh =
    typeof speedKmh === 'number' && Number.isFinite(speedKmh) && speedKmh >= 4
      ? Math.min(58, speedKmh)
      : DEFAULT_FALLBACK_SPEED_KMH;
  const speedMps = effectiveEtaSpeedKmh / 3.6;
  const etaNextStopSec = Math.max(10, Math.round(remainingMeters / speedMps));

  return {
    lat: advanceM >= 1 ? sampled.lat : rawLat,
    lng: advanceM >= 1 ? sampled.lng : rawLng,
    bearingDeg: sampled.bearingDeg || rawBearingDeg,
    projectedMeters: Math.round(advanceM),
    progressMeters: Math.round(projectedProgressM),
    crossTrackMeters: Math.round(crossTrackM),
    nextStopId,
    nextStopName: nextStopObj?.name || route.headsign,
    nextStopCoords: nextStopObj ? { lat: nextStopObj.lat, lng: nextStopObj.lng } : undefined,
    etaNextStopSec,
    headsign: route.headsign || route.longName,
    nextStopIndex,
  };
}

/**
 * Projects a cached live bus snapshot forward to `nowMs` from its raw GPS beacon without compounding drift.
 */
export function projectCachedBusToNow(bus: LivePmpmlBus, nowMs: number = Date.now()): LivePmpmlBus {
  if (bus.source !== 'reclaim_live') {
    return { ...bus, serverNowMs: nowMs };
  }

  const rawLat = bus.rawLat ?? bus.lat;
  const rawLng = bus.rawLng ?? bus.lng;
  const fixEpochSec = bus.fixEpochSec ?? Math.floor(nowMs / 1000);
  const isStationary = Boolean(bus.isStationary) || bus.speedKmh < 3;

  const projected = projectBusForwardOnRoute({
    routeId: bus.routeId,
    rawLat,
    rawLng,
    fixEpochSec,
    nowMs,
    speedKmh: bus.speedKmh,
    isStationary,
    rawBearingDeg: bus.bearingDeg,
  });

  if (!projected) {
    return {
      ...bus,
      rawLat,
      rawLng,
      projectedMeters: 0,
      isStationary,
      serverNowMs: nowMs,
    };
  }

  return {
    ...bus,
    lat: projected.lat,
    lng: projected.lng,
    rawLat,
    rawLng,
    bearingDeg: projected.bearingDeg,
    headsign: projected.headsign || bus.headsign,
    nextStopName: projected.nextStopName,
    nextStopCoords: projected.nextStopCoords ?? bus.nextStopCoords,
    etaNextStopSec: projected.etaNextStopSec,
    shapeProgressMeters: projected.progressMeters,
    crossTrackMeters: projected.crossTrackMeters,
    projectedMeters: projected.projectedMeters,
    isStationary,
    serverNowMs: nowMs,
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

/**
 * Projects a live vehicle GPS coordinate onto its GTFS route shape, identifies
 * the next stop along the shape, and computes ETA using observed speed (or 18 km/h fallback) (§11.3).
 */
export function snapVehicleToRouteShape(
  routeId: string,
  lat: number,
  lng: number,
  observedSpeedKmh?: number
): LiveVehicleShapeSnap | null {
  const gtfs = loadCompiledGtfs();
  const route = gtfs?.routesById[routeId];
  const idx = getRouteShapeIndex(routeId);
  if (!gtfs || !route || !idx || route.stopIds.length === 0) return null;

  const { progressM, crossTrackM } = projectPointOntoPolyline(idx.shape, idx.cumDistM, lat, lng);
  if (!Number.isFinite(progressM) || crossTrackM > MAX_SHAPE_SNAP_CROSSTRACK_M) {
    return null;
  }

  let nextStopIndex = route.stopIds.length - 1;
  for (let i = 0; i < idx.stopProgressM.length; i += 1) {
    if (idx.stopProgressM[i] >= progressM + 15) {
      nextStopIndex = i;
      break;
    }
  }

  const nextStopId = route.stopIds[nextStopIndex];
  const nextStopObj = gtfs.stops[nextStopId];
  const remainingMeters = Math.max(0, (idx.stopProgressM[nextStopIndex] ?? progressM) - progressM);
  const effectiveSpeedKmh =
    typeof observedSpeedKmh === 'number' && Number.isFinite(observedSpeedKmh) && observedSpeedKmh >= 4
      ? Math.min(58, observedSpeedKmh)
      : DEFAULT_FALLBACK_SPEED_KMH;
  const speedMps = effectiveSpeedKmh / 3.6;
  const etaNextStopSec = Math.max(15, Math.round(remainingMeters / speedMps));

  return {
    routeId,
    nextStopId,
    nextStopName: nextStopObj?.name || route.headsign,
    nextStopCoords: nextStopObj ? { lat: nextStopObj.lat, lng: nextStopObj.lng } : undefined,
    headsign: route.headsign || route.longName,
    etaNextStopSec,
    progressMeters: Math.round(progressM),
    crossTrackMeters: Math.round(crossTrackM),
    nextStopIndex,
  };
}

/**
 * Live vehicle boarding ETA lookup for the RAPTOR planner (§11.4–11.5).
 * Only consults genuinely matched `reclaim_live` vehicles (never synthetic ones)
 * and only returns an estimate when within `2 * frequencyMin` minutes.
 */
export function getLiveBoardingEstimate(
  routeId: string,
  boardStopId: string,
  nowSec: number,
  frequencyMin: number,
  nowMs: number = Date.now()
): LiveBoardingEstimate | null {
  if (!cachedLiveFetch || cachedLiveFetch.source !== 'reclaim_live') return null;
  if (nowMs - cachedLiveFetch.fetchedAtMs > 120_000) return null;

  const idx = getRouteShapeIndex(routeId);
  if (!idx) return null;
  const stopIdx = idx.stopIndexById.get(boardStopId);
  if (stopIdx === undefined) return null;
  const stopProgressM = idx.stopProgressM[stopIdx];
  if (!Number.isFinite(stopProgressM)) return null;

  const maxEtaSec = Math.max(60, frequencyMin * 2 * 60);
  let best: LiveBoardingEstimate | null = null;

  for (const rawBus of cachedLiveFetch.buses) {
    if (rawBus.source !== 'reclaim_live') continue;
    if (rawBus.routeId !== routeId) continue;

    const bus = projectCachedBusToNow(rawBus, nowMs);
    let vehProgressM = bus.shapeProgressMeters;
    let crossTrackM = bus.crossTrackMeters;
    if (vehProgressM === undefined || crossTrackM === undefined) {
      const proj = projectPointOntoPolyline(idx.shape, idx.cumDistM, bus.lat, bus.lng);
      vehProgressM = proj.progressM;
      crossTrackM = proj.crossTrackM;
    }
    if (crossTrackM > MAX_SHAPE_SNAP_CROSSTRACK_M) continue;
    if (vehProgressM > stopProgressM + 40) continue;

    const remainingM = Math.max(0, stopProgressM - vehProgressM);
    const speedKmh = bus.speedKmh >= 4 ? Math.min(58, bus.speedKmh) : DEFAULT_FALLBACK_SPEED_KMH;
    const etaSec = Math.max(15, Math.round(remainingM / (speedKmh / 3.6)));
    if (etaSec > maxEtaSec) continue;

    const departSec = nowSec + etaSec;
    if (!best || departSec < best.departSec) {
      best = { departSec, etaSec, vehicleId: bus.id };
    }
  }

  return best;
}

registerLiveVehicleLookup(getLiveBoardingEstimate);

let testLiveBusesOverride: { buses: LivePmpmlBus[]; fetchedAtMs: number } | null = null;

/**
 * Test-only hook to inject deterministic `reclaim_live` vehicles without hitting external feeds.
 */
export function setLivePmpmlBusesForTests(
  override: { buses: LivePmpmlBus[]; fetchedAtMs?: number } | null
): void {
  if (!override) {
    testLiveBusesOverride = null;
    return;
  }
  testLiveBusesOverride = {
    buses: override.buses,
    fetchedAtMs: override.fetchedAtMs ?? Date.now(),
  };
}

function formatIstClockTime(epochMs: number): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(epochMs))
    .replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
}

/**
 * Ensures the live Reclaim cache is warm without stalling trip planning if upstream is slow.
 */
export async function ensureFreshLiveFeedForPlanner(
  nowMs: number = Date.now(),
  timeoutMs: number = 1400
): Promise<boolean> {
  if (testLiveBusesOverride) {
    return true;
  }
  if (
    cachedLiveFetch &&
    cachedLiveFetch.source === 'reclaim_live' &&
    nowMs - cachedLiveFetch.fetchedAtMs < 12_000
  ) {
    return true;
  }
  try {
    await Promise.race([
      refreshLivePmpmlCacheIfNeeded(nowMs),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  } catch {
    // Non-fatal: caller checks cachedLiveFetch.source === 'reclaim_live'
  }
  return Boolean(cachedLiveFetch && cachedLiveFetch.source === 'reclaim_live');
}

/**
 * Queries genuine `reclaim_live` GPS vehicles approaching a stop-pair along verified directional
 * GTFS shapes (`boardIdx < dropIdx`, vehicle upstream of `boardingStop`).
 *
 * Returns approaching buses sorted strictly chronologically by arrival ETA (preserving repeated
 * route numbers such as `64 -> 144 -> 64`), plus next/second bus timing and an explicit
 * `routesWithoutLiveGps` list for verified routes that currently have no live approaching vehicle.
 * Never fabricates or falls back to synthetic schedule ghosts.
 */
export function getLiveBusScheduleForCandidates(params: {
  candidates: LiveBusCandidateQuery[];
  allVerifiedRouteNumbers: string[];
  nowMs?: number;
  minEtaSec?: number;
}): BusLegLiveSchedule {
  const nowMs = params.nowMs ?? Date.now();
  const minEtaSec = Math.max(0, params.minEtaSec ?? 0);

  const uniqueVerified: string[] = [];
  const seenVerified = new Set<string>();
  for (const num of params.allVerifiedRouteNumbers) {
    const clean = num.trim();
    if (!clean) continue;
    const upper = clean.toUpperCase();
    if (!seenVerified.has(upper)) {
      seenVerified.add(upper);
      uniqueVerified.push(clean);
    }
  }

  const activeSource = testLiveBusesOverride
    ? {
        source: 'reclaim_live' as const,
        fetchedAtMs: testLiveBusesOverride.fetchedAtMs,
        buses: testLiveBusesOverride.buses,
      }
    : cachedLiveFetch;

  const liveFeedAvailable = Boolean(
    activeSource &&
      activeSource.source === 'reclaim_live' &&
      nowMs - activeSource.fetchedAtMs <= 180_000
  );

  if (!liveFeedAvailable || !activeSource) {
    return {
      liveFeedAvailable: false,
      liveArrivals: [],
      nextBus: null,
      secondBus: null,
      thirdBus: null,
      liveRouteNumbers: [],
      routesWithoutLiveGps: uniqueVerified,
    };
  }

  const bestArrivalByVehicle = new Map<string, LiveBusArrival>();

  for (const cand of params.candidates) {
    if (!cand.routeId || !cand.boardingStopId || !cand.dropStopId) continue;
    const idx = getRouteShapeIndex(cand.routeId);
    if (!idx) continue;

    const boardIdx = idx.stopIndexById.get(cand.boardingStopId);
    const dropIdx = idx.stopIndexById.get(cand.dropStopId);
    if (boardIdx === undefined || dropIdx === undefined || boardIdx >= dropIdx) continue;

    const boardProgressM = idx.stopProgressM[boardIdx];
    if (!Number.isFinite(boardProgressM)) continue;

    for (const rawBus of activeSource.buses) {
      if (rawBus.source !== 'reclaim_live') continue;

      const exactRouteIdMatch = rawBus.routeId === cand.routeId;
      const chartrDirectCodeMatch =
        rawBus.routeId.startsWith('c:') &&
        rawBus.routeNumber.trim().toUpperCase() === cand.routeNumber.trim().toUpperCase();
      if (!exactRouteIdMatch && !chartrDirectCodeMatch) continue;

      const bus = projectCachedBusToNow(rawBus, nowMs);
      let vehProgressM = exactRouteIdMatch ? bus.shapeProgressMeters : undefined;
      let crossTrackM = exactRouteIdMatch ? bus.crossTrackMeters : undefined;
      if (vehProgressM === undefined || crossTrackM === undefined) {
        const proj = projectPointOntoPolyline(idx.shape, idx.cumDistM, bus.lat, bus.lng);
        vehProgressM = proj.progressM;
        crossTrackM = proj.crossTrackM;
      }

      if (crossTrackM > MAX_SHAPE_SNAP_CROSSTRACK_M) continue;
      // Bus must still be upstream of (or within 40m clearance at) the boarding stop
      if (vehProgressM > boardProgressM + 40) continue;

      const remainingM = Math.max(0, boardProgressM - vehProgressM);
      const speedKmh =
        bus.speedKmh >= 4 ? Math.min(58, bus.speedKmh) : DEFAULT_FALLBACK_SPEED_KMH;
      const etaSec = Math.max(15, Math.round(remainingM / (speedKmh / 3.6)));
      if (etaSec < minEtaSec || etaSec > 5400) continue;

      const fixAgeSec = Math.max(
        0,
        Math.round(nowMs / 1000 - (rawBus.fixEpochSec ?? Math.floor(nowMs / 1000)))
      );
      if (fixAgeSec > 300) continue;

      const etaMin = Math.max(1, Math.round(etaSec / 60));
      const arrivalTimeText = formatIstClockTime(nowMs + etaSec * 1000);
      const candidateArrival: LiveBusArrival = {
        vehicleId: bus.id,
        registration: bus.registration,
        routeId: cand.routeId,
        routeNumber: cand.routeNumber,
        headsign: bus.headsign || cand.routeNumber,
        etaMin,
        etaSec,
        arrivalTimeText,
        remainingRoadKm: Math.round((remainingM / 1000) * 10) / 10,
        speedKmh: Math.round(bus.speedKmh),
        isStationary: Boolean(bus.isStationary),
        fixAgeSec,
        source: 'reclaim_live',
      };

      const existing = bestArrivalByVehicle.get(bus.id);
      if (!existing || candidateArrival.etaSec < existing.etaSec) {
        bestArrivalByVehicle.set(bus.id, candidateArrival);
      }
    }
  }

  const sortedArrivals = [...bestArrivalByVehicle.values()].sort(
    (a, b) => a.etaSec - b.etaSec
  );

  for (let i = 1; i < sortedArrivals.length; i += 1) {
    sortedArrivals[i].gapAfterPrevMin = Math.max(
      0,
      sortedArrivals[i].etaMin - sortedArrivals[i - 1].etaMin
    );
  }

  const liveRouteNumbers: string[] = [];
  const liveRouteSet = new Set<string>();
  for (const arr of sortedArrivals) {
    const upper = arr.routeNumber.trim().toUpperCase();
    if (!liveRouteSet.has(upper)) {
      liveRouteSet.add(upper);
      liveRouteNumbers.push(arr.routeNumber.trim());
    }
  }

  const routesWithoutLiveGps = uniqueVerified.filter(
    (num) => !liveRouteSet.has(num.toUpperCase())
  );

  const nextBus = sortedArrivals[0] ?? null;
  const secondBus =
    sortedArrivals.length >= 2
      ? {
          arrival: sortedArrivals[1],
          afterFirstMin: Math.max(0, sortedArrivals[1].etaMin - sortedArrivals[0].etaMin),
        }
      : null;
  const thirdBus =
    sortedArrivals.length >= 3
      ? {
          arrival: sortedArrivals[2],
          afterSecondMin: Math.max(0, sortedArrivals[2].etaMin - sortedArrivals[1].etaMin),
          afterFirstMin: Math.max(0, sortedArrivals[2].etaMin - sortedArrivals[0].etaMin),
        }
      : null;

  return {
    liveFeedAvailable: true,
    liveArrivals: sortedArrivals,
    nextBus,
    secondBus,
    thirdBus,
    liveRouteNumbers,
    routesWithoutLiveGps,
  };
}

export { calculatePmpmlStageFare };

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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
  try {
    const busData = loadGtfsBusData();
    const stops: Record<string, CompiledGtfsStop> = { ...busData.stops };
    const routesById: Record<string, CompiledGtfsRoute> = { ...busData.routesById };
    registerRingCorridorsIntoGtfs(stops, routesById);
    cachedCompiled = {
      generatedAt: busData.generatedAtIso,
      source: busData.source,
      stopsCount: Object.keys(stops).length,
      routesCount: Object.keys(routesById).length,
      stops,
      routesById,
    };
    return cachedCompiled;
  } catch {
    return null;
  }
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
        if (!route && rawRouteId && !/^c:/i.test(rawRouteId) && !loggedUnmatchedRouteIds.has(rawRouteId)) {
          loggedUnmatchedRouteIds.add(rawRouteId);
          console.warn(`[pmpmlLive] unmatched live feed routeId="${rawRouteId}"`);
        }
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
        let computedSpeedKmh = 18;
        let isStationary = false;

        const prevTel = prevLiveBusTelemetry.get(busId);
        if (prevTel) {
          const movedKm = haversineKm({ lat: prevTel.lat, lng: prevTel.lng }, { lat: roundedLat, lng: roundedLng });
          const dtFixSec = fixEpoch - prevTel.fixEpochSec;
          if (movedKm >= 0.012 && dtFixSec > 0 && dtFixSec <= 180) {
            const measuredSpeed = (movedKm / dtFixSec) * 3600;
            const blended = prevTel.speedKmh > 2 ? prevTel.speedKmh * 0.35 + measuredSpeed * 0.65 : measuredSpeed;
            computedSpeedKmh = Math.max(6, Math.min(58, Math.round(blended)));
            isStationary = false;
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
              isStationary: false,
              lastMovedAtMs: nowMs,
            });
          } else if (dtFixSec > 0) {
            // New GPS beacon arrived at a newer timestamp with < 12m movement -> stopped at signal or bus bay
            computedSpeedKmh = 0;
            isStationary = true;
            if (!bearing || bearing === 0) computedBearing = prevTel.bearingDeg;
            prevLiveBusTelemetry.set(busId, {
              lat: roundedLat,
              lng: roundedLng,
              fixEpochSec: fixEpoch,
              bearingDeg: computedBearing,
              speedKmh: 0,
              isStationary: true,
              lastMovedAtMs: prevTel.lastMovedAtMs,
            });
          } else {
            // Identical cached GPS ping still present in upstream feed
            const staleSec = (nowMs - prevTel.lastMovedAtMs) / 1000;
            isStationary = prevTel.isStationary || staleSec > 45;
            computedSpeedKmh = isStationary ? 0 : prevTel.speedKmh;
            if (!bearing || bearing === 0) computedBearing = prevTel.bearingDeg;
          }
        } else {
          prevLiveBusTelemetry.set(busId, {
            lat: roundedLat,
            lng: roundedLng,
            fixEpochSec: fixEpoch,
            bearingDeg: computedBearing,
            speedKmh: computedSpeedKmh,
            isStationary: false,
            lastMovedAtMs: nowMs,
          });
        }

        // Phase 5 (§11.3): snap raw GPS onto GTFS route shape for base stop metadata & ETA
        let snappedHeadsign = headsign;
        let shapeProgressMeters: number | undefined;
        let crossTrackMeters: number | undefined;
        if (route) {
          const snap = snapVehicleToRouteShape(
            route.routeId,
            roundedLat,
            roundedLng,
            computedSpeedKmh >= 4 ? computedSpeedKmh : DEFAULT_FALLBACK_SPEED_KMH
          );
          if (snap) {
            nextStopName = snap.nextStopName;
            nextStopCoords = snap.nextStopCoords ?? nextStopCoords;
            snappedHeadsign = snap.headsign;
            etaNextStopSec = snap.etaNextStopSec;
            shapeProgressMeters = snap.progressMeters;
            crossTrackMeters = snap.crossTrackMeters;
          }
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
          headsign: snappedHeadsign,
          direction: route?.direction ?? 'UP',
          lat: roundedLat,
          lng: roundedLng,
          rawLat: roundedLat,
          rawLng: roundedLng,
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
          isStationary,
          projectedMeters: 0,
          fareMinInr: isAc ? 15 : 10,
          fareMaxInr: calculatePmpmlStageFare(routeDistKm, isAc),
          frequencyMin: route?.frequencyMin ?? 20,
          fixEpochSec: fixEpoch,
          shapeProgressMeters,
          crossTrackMeters,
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

export async function refreshLivePmpmlCacheIfNeeded(
  nowMs: number = Date.now()
): Promise<{
  buses: LivePmpmlBus[];
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  fetchedAtMs: number;
}> {
  const isStale =
    !cachedLiveFetch ||
    (cachedLiveFetch.source === 'reclaim_live'
      ? nowMs - cachedLiveFetch.fetchedAtMs >= 1_500
      : nowMs - cachedLiveFetch.fetchedAtMs >= 20_000);

  if (!isStale && cachedLiveFetch) {
    return cachedLiveFetch;
  }

  if (inFlightLiveFetch) {
    return inFlightLiveFetch;
  }

  inFlightLiveFetch = (async () => {
    try {
      const live = await fetchReclaimLiveBuses();
      const completedAtMs = Date.now();
      if (live && live.length > 0) {
        cachedLiveFetch = {
          fetchedAtMs: completedAtMs,
          buses: live,
          source: 'reclaim_live',
        };
      } else {
        cachedLiveFetch = {
          fetchedAtMs: completedAtMs,
          buses: synthesizeGtfsRealtimeBuses(new Date(completedAtMs)),
          source: 'gtfs_schedule_realtime',
        };
      }
      return cachedLiveFetch;
    } finally {
      inFlightLiveFetch = null;
    }
  })();

  return inFlightLiveFetch;
}

export async function getLivePmpmlBuses(options: {
  center?: LatLng | null;
  bounds?: MapViewportBounds | null;
  routeNumber?: string | null;
  limit?: number;
  nowMs?: number;
  skipUpstreamFetch?: boolean;
} = {}): Promise<{
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  updatedAtIso: string;
  serverNowMs: number;
  totalActiveCount: number;
  buses: LivePmpmlBus[];
}> {
  const nowMs = options.nowMs ?? Date.now();

  if (options.nowMs !== undefined) {
    cachedLiveFetch = {
      fetchedAtMs: cachedLiveFetch?.fetchedAtMs ?? nowMs,
      buses: synthesizeGtfsRealtimeBuses(new Date(nowMs)),
      source: 'gtfs_schedule_realtime',
    };
  } else if (!options.skipUpstreamFetch) {
    await refreshLivePmpmlCacheIfNeeded(nowMs);
  } else if (!cachedLiveFetch) {
    cachedLiveFetch = {
      fetchedAtMs: nowMs,
      buses: synthesizeGtfsRealtimeBuses(new Date(nowMs)),
      source: 'gtfs_schedule_realtime',
    };
  }

  const activeCache = cachedLiveFetch!;
  // Project live GPS fixes dynamically to `nowMs` along each bus's GTFS road shape
  let pool: LivePmpmlBus[] =
    activeCache.source === 'reclaim_live'
      ? activeCache.buses.map((b) => projectCachedBusToNow(b, nowMs))
      : synthesizeGtfsRealtimeBuses(new Date(nowMs)).map((b) => ({ ...b, serverNowMs: nowMs }));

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
    source: activeCache.source,
    updatedAtIso: new Date(nowMs).toISOString(),
    serverNowMs: nowMs,
    totalActiveCount: pool.length,
    buses: pool.slice(0, maxBuses),
  };
}

export function getPmpmlRouteDetail(
  routeIdOrNumber: string,
  options?: { routeId?: string | null }
): PmpmlRouteDetail | null {
  const gtfs = loadCompiledGtfs();
  if (!gtfs) return null;

  const explicitRouteId = options?.routeId?.trim() || '';
  if (explicitRouteId) {
    const exact = gtfs.routesById[explicitRouteId];
    if (!exact) return null;
    const verified = normalizeVerifiedPmpmlRouteNumber(exact.routeNumber);
    const catalogMeta = verified?.catalogMeta ?? null;
    const stops = exact.stopIds
      .map((sid) => gtfs.stops[sid])
      .filter((s): s is CompiledGtfsStop => Boolean(s));
    return {
      routeId: exact.routeId,
      routeNumber: verified?.displayNumber ?? exact.routeNumber,
      routeName: catalogMeta ? `${catalogMeta.from} → ${catalogMeta.to}` : exact.longName,
      headsign: exact.headsign || (catalogMeta ? catalogMeta.to : exact.longName),
      direction: exact.direction,
      isMetroFeeder: exact.isMetroFeeder || Boolean(catalogMeta?.isMetroFeeder),
      serviceCategory: verified?.serviceCategory ?? 'REGULAR',
      firstBus: catalogMeta?.firstBus,
      lastBus: catalogMeta?.lastBus,
      frequencyText: catalogMeta?.frequencyText,
      frequencyMin: exact.frequencyMin,
      durationMin: exact.durationMin,
      stops,
      shape: exact.shape,
    };
  }

  const clean = routeIdOrNumber.trim();
  if (!clean) return null;

  // Route numbers MUST win over route IDs (§3.2): resolve via routeNumberIndex first.
  const numberRouteIds = resolveBusRouteIdsByNumber(clean);
  const byNumber = numberRouteIds.length > 0 ? gtfs.routesById[numberRouteIds[0]] : undefined;
  const matched =
    byNumber ||
    Object.values(gtfs.routesById).find(
      (r) => r.routeNumber.toUpperCase() === clean.toUpperCase()
    ) ||
    gtfs.routesById[clean];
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
  routeCount?: number;
}

interface InternalMapStop extends PmpmlMapStop {
  normName: string;
  routeCount: number;
  isTerminal: boolean;
}

const UPPERCASE_STOP_ACRONYMS = new Set([
  'SNDT',
  'HDFC',
  'SBI',
  'ITI',
  'RTO',
  'PMC',
  'PMPML',
  'PCMC',
  'BRT',
  'BRTS',
  'MIT',
  'COEP',
  'IIT',
  'BSNL',
  'SP',
  'FC',
  'JM',
  'MG',
  'MSEB',
  'MIDC',
  'CIDCO',
  'IT',
  'BMCC',
  'ILS',
  'ICICI',
  'LIC',
  'DRDO',
  'ISRO',
  'BHEL',
  'PWD',
]);

export function cleanOfficialPmpmlStopName(rawName: string): string {
  let clean = rawName.replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  // Slash-concatenated GTFS aliases ("Maruti Mandir Karve Road / Maruti Mandir Kothrud") -> primary official name
  if (clean.includes('/')) {
    const parts = clean
      .split('/')
      .map((p) => p.trim())
      .filter((p) => p.length >= 3);
    if (parts.length > 0) {
      clean = parts[0];
    }
  }

  // Strip noisy direction/platform suffixes
  clean = clean
    .replace(/\s*\((?:towards|toward|up|down|opp\.?)[^)]*\)\s*/gi, ' ')
    .replace(/\s*[-–]\s*(?:up|down)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Fix common acronym capitalization while preserving official Pune stop names
  clean = clean
    .split(' ')
    .map((word) => {
      const upper = word.toUpperCase();
      if (UPPERCASE_STOP_ACRONYMS.has(upper)) return upper;
      return word;
    })
    .join(' ');

  return clean;
}

function normalizeStopNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(?:bus\s*stop|stop|stand|chowk|corner)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

let cachedOfficialMapStops: InternalMapStop[] | null = null;

function buildOfficialMapStopsIndex(): InternalMapStop[] {
  const gtfs = loadCompiledGtfs();
  if (!gtfs) return [];

  const routeNumbersByStopId = new Map<string, Set<string>>();
  const terminalStopIds = new Set<string>();

  for (const r of Object.values(gtfs.routesById)) {
    if (!Array.isArray(r.stopIds) || r.stopIds.length === 0) continue;
    terminalStopIds.add(r.stopIds[0]);
    terminalStopIds.add(r.stopIds[r.stopIds.length - 1]);
    const verified = normalizeVerifiedPmpmlRouteNumber(r.routeNumber);
    const rKey = (verified?.displayNumber ?? r.routeNumber).trim().toUpperCase();
    for (const sid of r.stopIds) {
      let set = routeNumbersByStopId.get(sid);
      if (!set) {
        set = new Set<string>();
        routeNumbersByStopId.set(sid, set);
      }
      set.add(rKey);
    }
  }

  const rawCandidates: InternalMapStop[] = [];
  for (const s of Object.values(gtfs.stops)) {
    if (!s?.id || !Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
    const routeCount = routeNumbersByStopId.get(s.id)?.size ?? 0;
    if (routeCount === 0) continue;

    const cleanName = cleanOfficialPmpmlStopName(s.name || '');
    // Filter out invalid/code/placeholder names (e.g. "Ha", pure numbers, "Unknown")
    if (cleanName.length < 3 || !/[a-z]/i.test(cleanName) || /^\d+$/.test(cleanName)) continue;
    if (/^(?:unknown|unnamed|test|null|n\/a|bus\s*stop|stop)$/i.test(cleanName)) continue;
    // Suppress internal non-passenger yard/workshop points unless served by >= 5 active routes
    if (
      routeCount < 5 &&
      /\b(?:vehicle\s*depot|workshop|bus\s*yard|parking\s*yard|scrap\s*yard)\b/i.test(cleanName)
    ) {
      continue;
    }

    const normName = normalizeStopNameKey(cleanName) || cleanName.toLowerCase();
    rawCandidates.push({
      id: s.id,
      name: cleanName,
      lat: s.lat,
      lng: s.lng,
      normName,
      routeCount,
      isTerminal: terminalStopIds.has(s.id),
    });
  }

  // Sort highest-service official stops first so major verified stops win spatial deduplication
  rawCandidates.sort(
    (a, b) =>
      b.routeCount - a.routeCount ||
      (b.isTerminal ? 1 : 0) - (a.isTerminal ? 1 : 0) ||
      a.name.length - b.name.length
  );

  // Spatial grid deduplication (~220m cells) to eliminate excess/duplicate/ghost stops
  const CELL_DEG = 0.002;
  const grid = new Map<string, InternalMapStop[]>();
  const accepted: InternalMapStop[] = [];

  for (const cand of rawCandidates) {
    const cx = Math.floor(cand.lat / CELL_DEG);
    const cy = Math.floor(cand.lng / CELL_DEG);

    let suppressed = false;
    for (let dx = -1; dx <= 1 && !suppressed; dx += 1) {
      for (let dy = -1; dy <= 1 && !suppressed; dy += 1) {
        const bucket = grid.get(`${cx + dx}:${cy + dy}`);
        if (!bucket) continue;
        for (const existing of bucket) {
          const distM = haversineKm(cand, existing) * 1000;
          // 1. Same canonical stop name within 210m (opposing-roadside / junction duplicate) -> keep one clean marker
          if (distM <= 210 && cand.normName === existing.normName) {
            suppressed = true;
            break;
          }
          // 2. Low-route ghost alias (<= 2 routes) stacked within 85m of a major official stop (>= 5 routes)
          if (distM <= 85 && cand.routeCount <= 2 && existing.routeCount >= 5) {
            suppressed = true;
            break;
          }
          // 3. Obscure 1-route non-terminal stop within 185m of a multi-route official stop
          if (distM <= 185 && cand.routeCount === 1 && !cand.isTerminal && existing.routeCount >= 2) {
            suppressed = true;
            break;
          }
          // 4. Exact coordinate overlap (< 25m) regardless of slightly different spelling
          if (distM <= 25) {
            suppressed = true;
            break;
          }
        }
      }
    }

    if (suppressed) continue;

    accepted.push(cand);
    const key = `${cx}:${cy}`;
    const list = grid.get(key);
    if (list) list.push(cand);
    else grid.set(key, [cand]);
  }

  return accepted;
}

/**
 * Returns clean, deduplicated, verified official PMPML bus stops
 * inside the active zoomed-in map viewport — suppressing duplicate opposing-side
 * pins, ghost aliases, and invalid/unserved stop entries.
 */
export function getPmpmlStopsInBounds(
  bounds: MapViewportBounds,
  limit = 110
): PmpmlMapStop[] {
  if (!cachedOfficialMapStops) {
    cachedOfficialMapStops = buildOfficialMapStopsIndex();
  }

  const pad = 0.0015;
  const south = bounds.south - pad;
  const north = bounds.north + pad;
  const west = bounds.west - pad;
  const east = bounds.east + pad;

  const hits: InternalMapStop[] = [];
  for (const s of cachedOfficialMapStops) {
    if (s.lat >= south && s.lat <= north && s.lng >= west && s.lng <= east) {
      hits.push(s);
    }
  }

  const maxItems = Math.max(20, Math.min(200, limit));
  const selected =
    hits.length <= maxItems
      ? hits
      : (() => {
          const centerLat = (bounds.south + bounds.north) / 2;
          const centerLng = (bounds.west + bounds.east) / 2;
          return hits
            .sort((a, b) => {
              // Prioritize high-frequency official stops (Google Maps / Apli PMPML visibility),
              // tie-broken by closeness to viewport center.
              const routeDiff = b.routeCount - a.routeCount;
              if (Math.abs(routeDiff) >= 3) return routeDiff;
              return (
                (a.lat - centerLat) ** 2 +
                (a.lng - centerLng) ** 2 -
                ((b.lat - centerLat) ** 2 + (b.lng - centerLng) ** 2)
              );
            })
            .slice(0, maxItems);
        })();

  return selected.map((s) => ({
    id: s.id,
    name: s.name,
    lat: s.lat,
    lng: s.lng,
    routeCount: s.routeCount,
  }));
}
