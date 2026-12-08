/**
 * Frequency-based RAPTOR multimodal journey planner for Pune (Phase 3 — §9).
 *
 * Searches the compiled PMPML bus timetable (`gtfs_bus.json`) and Pune Metro
 * timetable (`gtfs_metro.json`) together across walk + bus + metro in K <= 4 rounds,
 * returning up to 3 ranked Pareto journeys (`fastest`, `fewest-transfers`, `least-walking`).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  calculatePmpmlStageFare,
  loadGtfsBusData,
  loadGtfsMetroData,
  loadGtfsStationLinks,
  loadMetroOperationalOverlay,
  resolveBusRouteIdsByNumber,
  type GtfsBusDataset,
  type GtfsMetroDataset,
  type GtfsMetroLineId,
  type GtfsMetroTrip,
  type GtfsStationLinksDataset,
  type MetroOperationalOverlay,
} from './gtfsData';
import {
  haversineMeters,
  walkRoute,
  walkTable,
  type LatLng,
  type WalkLeg,
  type WalkSource,
  type WalkTableEntry,
} from './walkingNetwork';

export type JourneyMode = 'walk' | 'bus' | 'metro' | 'auto';
export type TimeSource = 'live' | 'scheduled' | 'modelled';
export type FareSource = 'gtfs' | 'stage' | 'rta' | 'free' | 'estimated';

export interface JourneyStop {
  stopId: string | null;
  name: string;
  coords: LatLng;
}

export interface JourneyLeg {
  mode: JourneyMode;
  from: JourneyStop;
  to: JourneyStop;

  departSec: number | null;
  arriveSec: number | null;
  durationMin: number;
  distanceKm: number;
  geometry: [number, number][];

  routeNumber?: string;
  routeName?: string;
  headsign?: string;
  lineId?: GtfsMetroLineId;
  stopsCount?: number;

  fareInr: number;
  fareSource: FareSource;
  timeSource: TimeSource;
  walkMeters?: number;
  walkSource?: WalkSource;
}

export interface Journey {
  id: string;
  legs: JourneyLeg[];
  departSec: number;
  arriveSec: number;
  totalMinutes: number;
  walkMinutes: number;
  walkMeters: number;
  transfers: number;
  fareInr: number;
  rankScore: number;
  tags: Array<'fastest' | 'fewest-transfers' | 'least-walking'>;
  warnings: string[];
}

export interface PlanPreferences {
  preference?: 'fastest' | 'fewest-transfers' | 'least-walking';
  maxTransfers?: number;
  maxAccessWalkMin?: number;
  searchWindowMin?: number;
  allowAutoAccess?: boolean;
}

export interface LiveVehicleBoardingEstimate {
  departSec: number;
  etaSec: number;
  vehicleId?: string;
}

export interface JourneyPlannerDeps {
  busData?: GtfsBusDataset;
  metroData?: GtfsMetroDataset;
  stationLinks?: GtfsStationLinksDataset;
  overlay?: MetroOperationalOverlay;
  walkTableFn?: (
    from: LatLng,
    to: LatLng[],
    opts?: { maxMinutes?: number }
  ) => Promise<WalkTableEntry[]>;
  walkRouteFn?: (from: LatLng, to: LatLng) => Promise<WalkLeg>;
  liveVehicleLookup?: (
    routeId: string,
    boardStopId: string,
    nowSec: number,
    frequencyMin: number
  ) => LiveVehicleBoardingEstimate | null;
}

export interface JourneyPlanResult {
  journeys: Journey[];
  warnings: string[];
  computeMs: number;
}

// ============================================================================
// CONSTANTS & SERVICE-DAY HELPERS
// ============================================================================

const MIN_BOARD_SEC = 60;
const MIN_TRANSFER_SEC = 60;
const FOOTPATH_RADIUS_M = 250;
const BUS_METRO_FOOTPATH_RADIUS_M = 450;
const GRID_CELL_DEG = 0.0025;
const WALK_TRANSFER_SPEED_MPS = 1.2; // ~4.3 km/h including crossings/stairs
const ACCESS_CANDIDATE_RADIUS_M = 2_500;
const STRICT_EGRESS_RADIUS_M = 1_200;
const FALLBACK_EGRESS_RADIUS_M = 2_500;
const MAX_CANDIDATE_STOPS = 24;
const RATRANI_DAY_START_SEC = 6 * 3600;
const RATRANI_DAY_END_SEC = 22 * 3600;
const INF = 1e12;

// Default live lookup hook wired by Phase 5 (registered lazily to avoid circular init issues)
type DefaultLiveLookupFn = (
  routeId: string,
  boardStopId: string,
  nowSec: number,
  frequencyMin: number
) => LiveVehicleBoardingEstimate | null;

let registeredLiveVehicleLookup: DefaultLiveLookupFn | null = null;

export function registerLiveVehicleLookup(fn: DefaultLiveLookupFn | null): void {
  registeredLiveVehicleLookup = fn;
}

export function resolveRoute(routeNumber: string): string[] {
  return resolveBusRouteIdsByNumber(routeNumber);
}

function getIstServiceClock(date: Date): { weekdayIndex: number; nowSec: number; dateYmd: string } {
  const dtf = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hourRaw = Number(get('hour'));
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const minute = Number(get('minute'));
  const second = Number(get('second'));
  const weekdayMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const weekdayIndex = weekdayMap[get('weekday')] ?? 0;
  const dateYmd = `${get('year')}${get('month')}${get('day')}`;
  return {
    weekdayIndex,
    nowSec: hour * 3600 + minute * 60 + second,
    dateYmd,
  };
}

function getActiveMetroServiceIds(metroData: GtfsMetroDataset, weekdayIndex: number): Set<string> {
  const active = new Set<string>();
  for (const [serviceId, svc] of Object.entries(metroData.services ?? {})) {
    if (Array.isArray(svc.days) && svc.days[weekdayIndex]) {
      active.add(serviceId);
    }
  }
  if (active.size === 0) {
    for (const serviceId of Object.keys(metroData.services ?? {})) {
      active.add(serviceId);
    }
  }
  return active;
}

function isRatraniRoute(routeNumber: string, longName: string): boolean {
  const text = `${routeNumber} ${longName}`.toUpperCase();
  return text.includes('RATRANI') || text.includes('NIGHT');
}

// ============================================================================
// METRO FARE SLAB FALLBACK (pune_metro_network.json)
// ============================================================================

interface MetroNetworkFareSlabFile {
  lines: Array<{
    id: GtfsMetroLineId;
    fareSlabs?: Array<{ maxKm: number; fareInr: number }>;
    membership?: Array<{
      stationId: string;
      status: 'OPEN' | 'CLOSED';
      redirectStationId: string | null;
    }>;
  }>;
  stations?: Record<
    string,
    {
      id: string;
      name: { en: string };
      lat: number;
      lng: number;
    }
  >;
}

let cachedMetroNetworkMeta: MetroNetworkFareSlabFile | null = null;

function loadMetroNetworkMeta(): MetroNetworkFareSlabFile | null {
  if (cachedMetroNetworkMeta) return cachedMetroNetworkMeta;
  const candidates = [
    path.resolve(process.cwd(), 'server', 'data', 'pune_metro_network.json'),
    path.resolve(process.cwd(), 'data', 'pune_metro_network.json'),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) return null;
  try {
    cachedMetroNetworkMeta = JSON.parse(fs.readFileSync(filePath, 'utf8')) as MetroNetworkFareSlabFile;
    return cachedMetroNetworkMeta;
  } catch {
    return null;
  }
}

function fallbackMetroSlabFare(lineId: GtfsMetroLineId, distanceKm: number): number {
  const meta = loadMetroNetworkMeta();
  const line = meta?.lines.find((l) => l.id === lineId);
  const slabs = line?.fareSlabs;
  if (slabs && slabs.length > 0) {
    for (const slab of slabs) {
      if (distanceKm <= slab.maxKm) return slab.fareInr;
    }
    return slabs[slabs.length - 1].fareInr;
  }
  // Published Pune Metro distance slab fallback
  if (distanceKm <= 2) return 10;
  if (distanceKm <= 4) return 15;
  if (distanceKm <= 6) return 20;
  if (distanceKm <= 9) return 25;
  if (distanceKm <= 12) return 30;
  if (distanceKm <= 16) return 35;
  if (distanceKm <= 20) return 40;
  return 45;
}

function lookupMetroFare(
  metroData: GtfsMetroDataset,
  lineId: GtfsMetroLineId,
  fromStopId: string,
  toStopId: string,
  distanceKm: number
): { fareInr: number; fareSource: FareSource } {
  const stripSuffix = (id: string) => id.replace(/:(pink|purple|aqua)$/i, '');
  const lineTable = metroData.fares?.[lineId];
  if (lineTable) {
    const candidates = [
      `${fromStopId}|${toStopId}`,
      `${toStopId}|${fromStopId}`,
      `${stripSuffix(fromStopId)}|${stripSuffix(toStopId)}`,
      `${stripSuffix(toStopId)}|${stripSuffix(fromStopId)}`,
    ];
    for (const key of candidates) {
      const val = lineTable[key];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        return { fareInr: val, fareSource: 'gtfs' };
      }
    }
  }
  return {
    fareInr: fallbackMetroSlabFare(lineId, distanceKm),
    fareSource: 'estimated',
  };
}

// ============================================================================
// SHAPE SLICING & POLYLINE DISTANCE (§9.5)
// ============================================================================

export function polylineLengthKm(pts: [number, number][]): number {
  if (pts.length < 2) return 0;
  let totalM = 0;
  for (let i = 1; i < pts.length; i += 1) {
    totalM += haversineMeters(
      { lat: pts[i - 1][0], lng: pts[i - 1][1] },
      { lat: pts[i][0], lng: pts[i][1] }
    );
  }
  return Math.round((totalM / 1000) * 1000) / 1000;
}

function nearestPointIndex(shape: [number, number][], target: LatLng): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < shape.length; i += 1) {
    const d = haversineMeters({ lat: shape[i][0], lng: shape[i][1] }, target);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function sliceShape(
  shape: [number, number][],
  from: LatLng,
  to: LatLng
): [number, number][] {
  if (!shape || shape.length < 2) {
    return [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ];
  }
  const i0 = nearestPointIndex(shape, from);
  const i1 = nearestPointIndex(shape, to);
  const out: [number, number][] =
    i0 <= i1 ? shape.slice(i0, i1 + 1) : shape.slice(i1, i0 + 1).reverse();

  if (out.length === 0) {
    return [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ];
  }
  if (haversineMeters({ lat: out[0][0], lng: out[0][1] }, from) > 30) {
    out.unshift([from.lat, from.lng]);
  }
  const last = out[out.length - 1];
  if (haversineMeters({ lat: last[0], lng: last[1] }, to) > 30) {
    out.push([to.lat, to.lng]);
  }
  return out.length >= 2
    ? out
    : [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ];
}

// ============================================================================
// PRECOMPUTED UNIFIED RAPTOR GRAPH
// ============================================================================

interface UnifiedStop {
  idx: number;
  key: string; // "bus:<id>" or "metro:<id>"
  rawId: string;
  mode: 'bus' | 'metro';
  name: string;
  lat: number;
  lng: number;
  isClosedEverywhere: boolean;
}

interface UnifiedRoute {
  routeIdx: number;
  mode: 'bus' | 'metro';
  rawRouteId: string;
  routeNumber: string;
  routeName: string;
  headsign: string;
  direction: 'UP' | 'DOWN';
  lineId?: GtfsMetroLineId;
  isRatrani: boolean;
  frequencyMin: number;
  stopIndices: Int32Array;
  stopRawIds: string[];
  offsetsSec: Int32Array;
  busDeparturesSec: Int32Array; // empty for metro
  metroTrips: GtfsMetroTrip[]; // empty for bus
  shape: [number, number][];
}

interface FootpathEdge {
  to: number;
  sec: number;
  meters: number;
  isMetroInterchange: boolean;
}

interface RaptorGraph {
  stops: UnifiedStop[];
  stopKeyToIdx: Map<string, number>;
  routes: UnifiedRoute[];
  stopRoutes: Array<Array<{ routeIdx: number; pos: number }>>;
  footpaths: FootpathEdge[][];
  busData: GtfsBusDataset;
  metroData: GtfsMetroDataset;
  overlay: MetroOperationalOverlay;
}

let cachedDefaultGraph: RaptorGraph | null = null;

export function clearJourneyPlannerCache(): void {
  cachedDefaultGraph = null;
}

function buildGraph(
  busData: GtfsBusDataset,
  metroData: GtfsMetroDataset,
  overlay: MetroOperationalOverlay
): RaptorGraph {
  const stops: UnifiedStop[] = [];
  const stopKeyToIdx = new Map<string, number>();

  // 1. Register bus stops
  for (const stop of Object.values(busData.stops ?? {})) {
    if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) continue;
    const key = `bus:${stop.id}`;
    if (stopKeyToIdx.has(key)) continue;
    const idx = stops.length;
    stopKeyToIdx.set(key, idx);
    stops.push({
      idx,
      key,
      rawId: stop.id,
      mode: 'bus',
      name: stop.name,
      lat: stop.lat,
      lng: stop.lng,
      isClosedEverywhere: false,
    });
  }

  // 2. Register metro stops
  for (const stop of metroData.stops ?? []) {
    if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) continue;
    const key = `metro:${stop.id}`;
    if (stopKeyToIdx.has(key)) continue;
    const idx = stops.length;
    stopKeyToIdx.set(key, idx);
    stops.push({
      idx,
      key,
      rawId: stop.id,
      mode: 'metro',
      name: stop.name,
      lat: stop.lat,
      lng: stop.lng,
      isClosedEverywhere: overlay.closedStopIds.has(stop.id),
    });
  }

  const routes: UnifiedRoute[] = [];
  const stopRoutes: Array<Array<{ routeIdx: number; pos: number }>> = Array.from(
    { length: stops.length },
    () => []
  );

  // 3. Register bus routes
  for (const r of Object.values(busData.routesById ?? {})) {
    if (!r || !Array.isArray(r.stopIds) || r.stopIds.length < 2) continue;
    if (!Array.isArray(r.departuresMin) || r.departuresMin.length === 0) continue;

    const mappedIndices: number[] = [];
    const mappedRawIds: string[] = [];
    const mappedOffsetsSec: number[] = [];
    for (let i = 0; i < r.stopIds.length; i += 1) {
      const sIdx = stopKeyToIdx.get(`bus:${r.stopIds[i]}`);
      if (sIdx === undefined) continue;
      mappedIndices.push(sIdx);
      mappedRawIds.push(r.stopIds[i]);
      const offMin = r.stopOffsetsMin?.[i] ?? i * 2;
      mappedOffsetsSec.push(Math.round(offMin * 60));
    }
    if (mappedIndices.length < 2) continue;

    const depsSec = Int32Array.from(
      [...r.departuresMin].sort((a, b) => a - b).map((m) => Math.round(m * 60))
    );

    const routeIdx = routes.length;
    routes.push({
      routeIdx,
      mode: 'bus',
      rawRouteId: r.routeId,
      routeNumber: r.routeNumber,
      routeName: r.longName || `PMPML ${r.routeNumber}`,
      headsign: r.headsign || r.longName || r.routeNumber,
      direction: r.direction ?? 'UP',
      isRatrani: isRatraniRoute(r.routeNumber, r.longName || ''),
      frequencyMin: r.frequencyMin > 0 ? r.frequencyMin : 20,
      stopIndices: Int32Array.from(mappedIndices),
      stopRawIds: mappedRawIds,
      offsetsSec: Int32Array.from(mappedOffsetsSec),
      busDeparturesSec: depsSec,
      metroTrips: [],
      shape: Array.isArray(r.shape) ? r.shape : [],
    });

    for (let pos = 0; pos < mappedIndices.length; pos += 1) {
      stopRoutes[mappedIndices[pos]].push({ routeIdx, pos });
    }
  }

  // 4. Register metro routes
  for (const r of metroData.routes ?? []) {
    if (!r || !Array.isArray(r.stopIds) || r.stopIds.length < 2) continue;
    if (!Array.isArray(r.trips) || r.trips.length === 0) continue;

    const mappedIndices: number[] = [];
    const mappedRawIds: string[] = [];
    const mappedOffsetsSec: number[] = [];
    for (let i = 0; i < r.stopIds.length; i += 1) {
      const sIdx = stopKeyToIdx.get(`metro:${r.stopIds[i]}`);
      if (sIdx === undefined) continue;
      mappedIndices.push(sIdx);
      mappedRawIds.push(r.stopIds[i]);
      mappedOffsetsSec.push(Math.round(r.offsetsSec?.[i] ?? i * 120));
    }
    if (mappedIndices.length < 2) continue;

    const sortedTrips = [...r.trips].sort((a, b) => a.startSec - b.startSec);
    const routeIdx = routes.length;
    const lineLabel =
      r.lineId === 'purple'
        ? 'Metro Purple Line'
        : r.lineId === 'aqua'
          ? 'Metro Aqua Line'
          : 'Metro Pink Line';

    routes.push({
      routeIdx,
      mode: 'metro',
      rawRouteId: r.id,
      routeNumber: lineLabel,
      routeName: lineLabel,
      headsign: r.headsign || lineLabel,
      direction: r.direction ?? 'UP',
      lineId: r.lineId,
      isRatrani: false,
      frequencyMin: 8,
      stopIndices: Int32Array.from(mappedIndices),
      stopRawIds: mappedRawIds,
      offsetsSec: Int32Array.from(mappedOffsetsSec),
      busDeparturesSec: new Int32Array(0),
      metroTrips: sortedTrips,
      shape: Array.isArray(r.shape) ? r.shape : [],
    });

    for (let pos = 0; pos < mappedIndices.length; pos += 1) {
      stopRoutes[mappedIndices[pos]].push({ routeIdx, pos });
    }
  }

  // 5. Spatial grid footpaths (0.0025 deg cells -> O(N) build, never O(N^2) at request time)
  const footpaths: FootpathEdge[][] = Array.from({ length: stops.length }, () => []);
  const grid = new Map<string, number[]>();

  const cellKey = (cx: number, cy: number) => `${cx},${cy}`;
  for (let i = 0; i < stops.length; i += 1) {
    const s = stops[i];
    if (s.isClosedEverywhere) continue;
    const cx = Math.floor(s.lat / GRID_CELL_DEG);
    const cy = Math.floor(s.lng / GRID_CELL_DEG);
    const k = cellKey(cx, cy);
    let bucket = grid.get(k);
    if (!bucket) {
      bucket = [];
      grid.set(k, bucket);
    }
    bucket.push(i);
  }

  for (let i = 0; i < stops.length; i += 1) {
    const a = stops[i];
    if (a.isClosedEverywhere) continue;
    const cx = Math.floor(a.lat / GRID_CELL_DEG);
    const cy = Math.floor(a.lng / GRID_CELL_DEG);
    // Metro stations search ±2 cells (~550m) so feeder bus stops within 450m always connect in RAPTOR
    const span = a.mode === 'metro' ? 2 : 1;

    for (let dx = -span; dx <= span; dx += 1) {
      for (let dy = -span; dy <= span; dy += 1) {
        const neighbors = grid.get(cellKey(cx + dx, cy + dy));
        if (!neighbors) continue;
        for (const j of neighbors) {
          if (j === i) continue;
          const b = stops[j];
          if (b.isClosedEverywhere) continue;
          // Metro <-> metro transfers come strictly from gtfs_metro.transfers
          if (a.mode === 'metro' && b.mode === 'metro') continue;
          // Avoid duplicate symmetric work for bus<->bus pairs (both have span=1)
          if (a.mode === 'bus' && b.mode === 'bus' && j <= i) continue;
          // For bus<->metro pairs, only process from the metro side (span=2) to add both directions once
          if (a.mode === 'bus' && b.mode === 'metro') continue;

          const maxRadiusM =
            a.mode === 'metro' || b.mode === 'metro'
              ? BUS_METRO_FOOTPATH_RADIUS_M
              : FOOTPATH_RADIUS_M;
          const distM = haversineMeters(a, b);
          if (distM <= maxRadiusM) {
            const walkSec = Math.max(MIN_TRANSFER_SEC, Math.round(distM / WALK_TRANSFER_SPEED_MPS));
            const meters = Math.round(distM);
            footpaths[i].push({ to: j, sec: walkSec, meters, isMetroInterchange: false });
            footpaths[j].push({ to: i, sec: walkSec, meters, isMetroInterchange: false });
          }
        }
      }
    }
  }

  // 6. Explicit metro interchange transfers from gtfs_metro.transfers (300/360/420 s)
  for (const tr of metroData.transfers ?? []) {
    const fromIdx = stopKeyToIdx.get(`metro:${tr.from}`);
    const toIdx = stopKeyToIdx.get(`metro:${tr.to}`);
    if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) continue;
    if (stops[fromIdx].isClosedEverywhere || stops[toIdx].isClosedEverywhere) continue;
    const distM = Math.max(100, Math.round(haversineMeters(stops[fromIdx], stops[toIdx])));
    const sec = Math.max(MIN_TRANSFER_SEC, tr.minTransferSec || 300);
    if (!footpaths[fromIdx].some((e) => e.to === toIdx)) {
      footpaths[fromIdx].push({ to: toIdx, sec, meters: distM, isMetroInterchange: true });
    }
    if (!footpaths[toIdx].some((e) => e.to === fromIdx)) {
      footpaths[toIdx].push({ to: fromIdx, sec, meters: distM, isMetroInterchange: true });
    }
  }

  return {
    stops,
    stopKeyToIdx,
    routes,
    stopRoutes,
    footpaths,
    busData,
    metroData,
    overlay,
  };
}

function getGraph(deps?: JourneyPlannerDeps): RaptorGraph {
  if (deps?.busData || deps?.metroData || deps?.overlay) {
    const busData = deps.busData ?? loadGtfsBusData();
    const metroData = deps.metroData ?? loadGtfsMetroData();
    const overlay = deps.overlay ?? loadMetroOperationalOverlay();
    return buildGraph(busData, metroData, overlay);
  }
  if (!cachedDefaultGraph) {
    cachedDefaultGraph = buildGraph(
      loadGtfsBusData(),
      loadGtfsMetroData(),
      loadMetroOperationalOverlay()
    );
  }
  return cachedDefaultGraph;
}

// ============================================================================
// DEPARTURE LOOKUP HELPERS
// ============================================================================

function firstBusDepartureAtOrAfter(
  departuresSec: Int32Array,
  earliestStartSec: number,
  windowEndSec: number
): number | null {
  let lo = 0;
  let hi = departuresSec.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (departuresSec[mid] >= earliestStartSec) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (ans === -1) return null;
  const dep = departuresSec[ans];
  return dep <= windowEndSec ? dep : null;
}

function firstMetroDepartureAtOrAfter(
  trips: GtfsMetroTrip[],
  activeServices: Set<string>,
  earliestStartSec: number,
  windowEndSec: number
): number | null {
  let lo = 0;
  let hi = trips.length - 1;
  let startIdx = trips.length;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (trips[mid].startSec >= earliestStartSec) {
      startIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  for (let i = startIdx; i < trips.length; i += 1) {
    const tr = trips[i];
    if (tr.startSec > windowEndSec) return null;
    if (activeServices.has(tr.serviceId)) {
      return tr.startSec;
    }
  }
  return null;
}

function stopHasDepartureInWindow(
  graph: RaptorGraph,
  stopIdx: number,
  nowSec: number,
  windowEndSec: number,
  activeMetroServices: Set<string>,
  isDaytime: boolean
): boolean {
  const incident = graph.stopRoutes[stopIdx];
  if (!incident || incident.length === 0) return false;
  for (const { routeIdx, pos } of incident) {
    const route = graph.routes[routeIdx];
    if (route.mode === 'bus' && isDaytime && route.isRatrani) continue;
    if (route.mode === 'metro' && route.lineId) {
      const stopRaw = route.stopRawIds[pos];
      if (graph.overlay.closedLineGtfsStops.has(`${route.lineId}:${stopRaw}`)) continue;
    }
    const offsetSec = route.offsetsSec[pos];
    const earliestTripStart = nowSec + MIN_BOARD_SEC - offsetSec;
    if (route.mode === 'bus') {
      if (firstBusDepartureAtOrAfter(route.busDeparturesSec, earliestTripStart, windowEndSec) !== null) {
        return true;
      }
    } else {
      if (
        firstMetroDepartureAtOrAfter(
          route.metroTrips,
          activeMetroServices,
          earliestTripStart,
          windowEndSec
        ) !== null
      ) {
        return true;
      }
    }
  }
  return false;
}

function collectClosedMetroWarningsNear(
  point: LatLng,
  overlay: MetroOperationalOverlay
): string[] {
  const meta = loadMetroNetworkMeta();
  if (!meta?.stations) return [];
  const warnings: string[] = [];
  for (const info of overlay.redirectByLineStation.values()) {
    const st = meta.stations[info.appStationId];
    if (!st) continue;
    const d = haversineMeters(point, { lat: st.lat, lng: st.lng });
    if (d <= 1_800) {
      warnings.push(info.warning);
    }
  }
  return warnings;
}

// ============================================================================
// PREDECESSOR TYPES & DRAFT RECONSTRUCTION
// ============================================================================

type RaptorPred =
  | {
      kind: 'access';
      walkSec: number;
      walkMeters: number;
      walkSource: WalkSource;
    }
  | {
      kind: 'ride';
      routeIdx: number;
      boardPos: number;
      alightPos: number;
      boardStop: number;
      boardSec: number;
      alightSec: number;
      tripStartSec: number;
      prevRound: number;
      timeSource: TimeSource;
    }
  | {
      kind: 'foot';
      fromStop: number;
      walkSec: number;
      walkMeters: number;
      sameRound: number;
    };

interface DraftJourney {
  signature: string;
  legs: JourneyLeg[];
  departSec: number;
  arriveSec: number;
  totalMinutes: number;
  walkMinutes: number;
  walkMeters: number;
  transfers: number;
  fareInr: number;
  rankScore: number;
  warnings: string[];
}

function selectCandidateStops(
  graph: RaptorGraph,
  point: LatLng,
  radiusMeters: number,
  nowSec: number,
  windowEndSec: number,
  activeMetroServices: Set<string>,
  isDaytime: boolean,
  requireFutureDeparture: boolean
): Array<{ stopIdx: number; straightMeters: number }> {
  const metroHits: Array<{ stopIdx: number; straightMeters: number }> = [];
  const busHits: Array<{ stopIdx: number; straightMeters: number }> = [];

  for (let i = 0; i < graph.stops.length; i += 1) {
    const s = graph.stops[i];
    if (s.isClosedEverywhere) continue;
    if (graph.stopRoutes[i].length === 0) continue;
    // Fast bounding-box pre-filter (~0.025 deg ≈ 2.7 km)
    if (Math.abs(s.lat - point.lat) > 0.028 || Math.abs(s.lng - point.lng) > 0.03) continue;

    const d = haversineMeters(point, s);
    if (d > radiusMeters) continue;

    if (
      requireFutureDeparture &&
      !stopHasDepartureInWindow(graph, i, nowSec, windowEndSec, activeMetroServices, isDaytime)
    ) {
      continue;
    }

    if (s.mode === 'metro') {
      metroHits.push({ stopIdx: i, straightMeters: d });
    } else {
      busHits.push({ stopIdx: i, straightMeters: d });
    }
  }

  metroHits.sort((a, b) => a.straightMeters - b.straightMeters);
  busHits.sort((a, b) => a.straightMeters - b.straightMeters);

  // Guarantee nearby open metro stations are never crowded out by dense bus stops
  const pickedMetro = metroHits.slice(0, 8);
  const remainingSlots = Math.max(0, MAX_CANDIDATE_STOPS - pickedMetro.length);
  const pickedBus = busHits.slice(0, remainingSlots);

  return [...pickedMetro, ...pickedBus].sort((a, b) => a.straightMeters - b.straightMeters);
}

// ============================================================================
// MAIN RAPTOR PLANNER
// ============================================================================

export async function planJourneys(
  originCoords: LatLng,
  destinationCoords: LatLng,
  nowIST: Date = new Date(),
  preferences: PlanPreferences = {},
  options?: {
    originLabel?: string;
    destinationLabel?: string;
    deps?: JourneyPlannerDeps;
  }
): Promise<JourneyPlanResult> {
  const tStart = performance.now();
  const originLabel = options?.originLabel ?? 'Origin';
  const destinationLabel = options?.destinationLabel ?? 'Destination';
  const deps = options?.deps;
  const walkTableFn = deps?.walkTableFn ?? walkTable;
  const walkRouteFn = deps?.walkRouteFn ?? walkRoute;
  // Use live Reclaim vehicle fusion by default when planning on real GTFS data (§11.4),
  // while keeping unit tests with injected busData/liveVehicleLookup 100% deterministic.
  const liveVehicleLookup =
    deps?.liveVehicleLookup !== undefined
      ? deps.liveVehicleLookup
      : deps?.busData
        ? undefined
        : registeredLiveVehicleLookup ?? undefined;

  const graph = getGraph(deps);
  const maxTransfers = Math.max(0, Math.min(preferences.maxTransfers ?? 3, 3));
  const K = Math.min(maxTransfers + 1, 4);
  const maxAccessWalkMin = preferences.maxAccessWalkMin ?? 15;
  const searchWindowMin = preferences.searchWindowMin ?? 180;
  const searchWindowSec = searchWindowMin * 60;

  const { weekdayIndex, nowSec } = getIstServiceClock(nowIST);
  const windowEndSec = nowSec + searchWindowSec;
  const activeMetroServices = getActiveMetroServiceIds(graph.metroData, weekdayIndex);
  const isDaytime = nowSec >= RATRANI_DAY_START_SEC && nowSec < RATRANI_DAY_END_SEC;

  const baseWarnings: string[] = [
    ...collectClosedMetroWarningsNear(originCoords, graph.overlay),
    ...collectClosedMetroWarningsNear(destinationCoords, graph.overlay),
  ].filter((w, i, arr) => arr.indexOf(w) === i);

  const buildWalkOnlyJourney = async (): Promise<Journey> => {
    const leg = await walkRouteFn(originCoords, destinationCoords);
    const walkMeters = Math.round(leg.distanceKm * 1000);
    const totalMinutes = Math.max(1, leg.durationMin);
    const arriveSec = nowSec + totalMinutes * 60;
    // rankScore = totalMinutes + 5 * transfers + 0.4 * walkMinutes (§9.3)
    const rankScore = Math.round((totalMinutes + 0.4 * totalMinutes) * 10) / 10;
    return {
      id: 'walk-only',
      legs: [
        {
          mode: 'walk',
          from: { stopId: null, name: originLabel, coords: originCoords },
          to: { stopId: null, name: destinationLabel, coords: destinationCoords },
          departSec: nowSec,
          arriveSec,
          durationMin: totalMinutes,
          distanceKm: leg.distanceKm,
          geometry: leg.geometry,
          fareInr: 0,
          fareSource: 'free',
          timeSource: 'modelled',
          walkMeters,
          walkSource: leg.source,
        },
      ],
      departSec: nowSec,
      arriveSec,
      totalMinutes,
      walkMinutes: totalMinutes,
      walkMeters,
      transfers: 0,
      fareInr: 0,
      rankScore,
      tags: ['fastest', 'fewest-transfers', 'least-walking'],
      warnings: [...baseWarnings],
    };
  };

  // Empty network guard (§13.1 #10)
  if (graph.stops.length === 0 || graph.routes.length === 0) {
    const walkOnly = await buildWalkOnlyJourney();
    return {
      journeys: [walkOnly],
      warnings: baseWarnings,
      computeMs: Math.round(performance.now() - tStart),
    };
  }

  // Step 2: Access candidate set
  const accessCandidates = selectCandidateStops(
    graph,
    originCoords,
    ACCESS_CANDIDATE_RADIUS_M,
    nowSec,
    windowEndSec,
    activeMetroServices,
    isDaytime,
    true
  );

  // Step 3: Egress candidate set (strict 1.2 km first; widen to 2.5 km ONLY with label if empty)
  let egressCandidates = selectCandidateStops(
    graph,
    destinationCoords,
    STRICT_EGRESS_RADIUS_M,
    nowSec,
    windowEndSec,
    activeMetroServices,
    isDaytime,
    false
  );
  let widenedEgress = false;
  if (egressCandidates.length === 0) {
    egressCandidates = selectCandidateStops(
      graph,
      destinationCoords,
      FALLBACK_EGRESS_RADIUS_M,
      nowSec,
      windowEndSec,
      activeMetroServices,
      isDaytime,
      false
    );
    widenedEgress = egressCandidates.length > 0;
  }

  if (accessCandidates.length === 0 || egressCandidates.length === 0) {
    const walkOnly = await buildWalkOnlyJourney();
    return {
      journeys: [walkOnly],
      warnings: baseWarnings,
      computeMs: Math.round(performance.now() - tStart),
    };
  }

  // Batched walkTable calls (ONE for access, ONE for egress) in parallel
  const [accessWalks, egressWalks] = await Promise.all([
    walkTableFn(
      originCoords,
      accessCandidates.map((c) => ({
        lat: graph.stops[c.stopIdx].lat,
        lng: graph.stops[c.stopIdx].lng,
      })),
      { maxMinutes: maxAccessWalkMin }
    ),
    walkTableFn(
      destinationCoords,
      egressCandidates.map((c) => ({
        lat: graph.stops[c.stopIdx].lat,
        lng: graph.stops[c.stopIdx].lng,
      }))
    ),
  ]);

  const numStops = graph.stops.length;
  const numRoutes = graph.routes.length;

  const tau: Float64Array[] = Array.from({ length: K + 1 }, () =>
    new Float64Array(numStops).fill(INF)
  );
  const pred: Array<Array<RaptorPred | null>> = Array.from({ length: K + 1 }, () =>
    new Array<RaptorPred | null>(numStops).fill(null)
  );
  const bestTau = new Float64Array(numStops).fill(INF);

  let marked = new Set<number>();

  // Apply Round 0 access set (strictly respecting maxAccessWalkMin)
  for (const w of accessWalks) {
    if (w.durationMin > maxAccessWalkMin) continue;
    const cand = accessCandidates[w.index];
    if (!cand) continue;
    const walkSec = Math.round(w.durationMin * 60);
    const arrSec = nowSec + walkSec;
    if (arrSec < tau[0][cand.stopIdx]) {
      tau[0][cand.stopIdx] = arrSec;
      bestTau[cand.stopIdx] = arrSec;
      pred[0][cand.stopIdx] = {
        kind: 'access',
        walkSec,
        walkMeters: Math.round(w.distanceKm * 1000),
        walkSource: w.source,
      };
      marked.add(cand.stopIdx);
    }
  }

  if (marked.size === 0) {
    const walkOnly = await buildWalkOnlyJourney();
    return {
      journeys: [walkOnly],
      warnings: baseWarnings,
      computeMs: Math.round(performance.now() - tStart),
    };
  }

  // Step 5: RAPTOR rounds k = 1 .. K
  const scannedRouteRound = new Int32Array(numRoutes).fill(-1);
  const routeEarliestPos = new Int32Array(numRoutes);

  for (let k = 1; k <= K; k += 1) {
    tau[k].set(tau[k - 1]);
    const markedPrev = Array.from(marked).sort((a, b) => tau[k - 1][a] - tau[k - 1][b]);
    const improvedByRide = new Set<number>();

    // Collect routes reachable from marked stops, storing earliest marked stop pos per route
    const touchedRoutes: number[] = [];
    for (const p of markedPrev) {
      for (const { routeIdx, pos } of graph.stopRoutes[p]) {
        if (scannedRouteRound[routeIdx] !== k) {
          scannedRouteRound[routeIdx] = k;
          routeEarliestPos[routeIdx] = pos;
          touchedRoutes.push(routeIdx);
        } else if (pos < routeEarliestPos[routeIdx]) {
          routeEarliestPos[routeIdx] = pos;
        }
      }
    }

    for (const routeIdx of touchedRoutes) {
      const route = graph.routes[routeIdx];
      // Exclude RATRANI night routes during daytime 06:00–22:00 IST (§14.1)
      if (route.mode === 'bus' && isDaytime && route.isRatrani) continue;

      const startPos = routeEarliestPos[routeIdx];
      const stopIds = route.stopIndices;
      const offsets = route.offsetsSec;

      let activeTripStartSec = INF;
      let activeBoardPos = -1;
      let activeBoardStop = -1;
      let activeBoardSec = INF;
      let activeTimeSource: TimeSource =
        route.mode === 'metro'
          ? graph.metroData.synthetic
            ? 'modelled'
            : 'scheduled'
          : 'modelled';

      for (let pos = startPos; pos < stopIds.length; pos += 1) {
        const sIdx = stopIds[pos];
        const stopRaw = route.stopRawIds[pos];
        const isClosedOnLine =
          route.mode === 'metro' &&
          route.lineId !== undefined &&
          graph.overlay.closedLineGtfsStops.has(`${route.lineId}:${stopRaw}`);

        // 1. Try alighting from active trip at stop sIdx
        if (activeTripStartSec < INF && !isClosedOnLine && pos > activeBoardPos) {
          const arrivalSec = activeTripStartSec + offsets[pos];
          if (arrivalSec < tau[k][sIdx] && arrivalSec < bestTau[sIdx]) {
            tau[k][sIdx] = arrivalSec;
            bestTau[sIdx] = arrivalSec;
            pred[k][sIdx] = {
              kind: 'ride',
              routeIdx,
              boardPos: activeBoardPos,
              alightPos: pos,
              boardStop: activeBoardStop,
              boardSec: activeBoardSec,
              alightSec: arrivalSec,
              tripStartSec: activeTripStartSec,
              prevRound: k - 1,
              timeSource: activeTimeSource,
            };
            improvedByRide.add(sIdx);
          }
        }

        // 2. Try boarding an earlier trip at stop sIdx from round k-1
        const prevArr = tau[k - 1][sIdx];
        if (prevArr < INF && !isClosedOnLine && pos < stopIds.length - 1) {
          // Guard: never board the same routeNumber twice in a row in the same direction (§9.2)
          const prevP = pred[k - 1][sIdx];
          if (prevP?.kind === 'ride') {
            const prevRoute = graph.routes[prevP.routeIdx];
            if (
              prevRoute.mode === route.mode &&
              prevRoute.routeNumber === route.routeNumber &&
              prevRoute.direction === route.direction
            ) {
              continue;
            }
          }

          const boardBuffer = k === 1 ? MIN_BOARD_SEC : MIN_TRANSFER_SEC;
          const earliestBoardAtStop = prevArr + boardBuffer;
          const offsetSec = offsets[pos];
          const earliestTripStart = earliestBoardAtStop - offsetSec;

          let candTripStart: number | null = null;
          let candTimeSource: TimeSource =
            route.mode === 'metro'
              ? graph.metroData.synthetic
                ? 'modelled'
                : 'scheduled'
              : 'modelled';

          // Phase 5 live vehicle boarding lookup hook (§11.4)
          if (route.mode === 'bus' && liveVehicleLookup) {
            const liveEst = liveVehicleLookup(
              route.rawRouteId,
              stopRaw,
              earliestBoardAtStop,
              route.frequencyMin
            );
            if (
              liveEst &&
              liveEst.departSec >= earliestBoardAtStop &&
              liveEst.departSec - earliestBoardAtStop <= route.frequencyMin * 2 * 60
            ) {
              candTripStart = liveEst.departSec - offsetSec;
              candTimeSource = 'live';
            }
          }

          if (candTripStart === null) {
            if (route.mode === 'bus') {
              candTripStart = firstBusDepartureAtOrAfter(
                route.busDeparturesSec,
                earliestTripStart,
                windowEndSec
              );
            } else {
              candTripStart = firstMetroDepartureAtOrAfter(
                route.metroTrips,
                activeMetroServices,
                earliestTripStart,
                windowEndSec
              );
            }
          }

          if (candTripStart !== null && candTripStart < activeTripStartSec) {
            activeTripStartSec = candTripStart;
            activeBoardPos = pos;
            activeBoardStop = sIdx;
            activeBoardSec = candTripStart + offsetSec;
            activeTimeSource = candTimeSource;
          }
        }
      }
    }

    // Footpath relaxation ONLY from stops improved by a transit ride in round k
    const nextMarked = new Set<number>(improvedByRide);
    for (const p of improvedByRide) {
      const pTime = tau[k][p];
      for (const fp of graph.footpaths[p]) {
        const arrViaFoot = pTime + fp.sec;
        if (arrViaFoot < tau[k][fp.to] && arrViaFoot < bestTau[fp.to]) {
          tau[k][fp.to] = arrViaFoot;
          bestTau[fp.to] = arrViaFoot;
          pred[k][fp.to] = {
            kind: 'foot',
            fromStop: p,
            walkSec: fp.sec,
            walkMeters: fp.meters,
            sameRound: k,
          };
          nextMarked.add(fp.to);
        }
      }
    }

    marked = nextMarked;
    if (marked.size === 0) break;
  }

  // Step 6: Collect best egress stops across rounds 1..K (strictly requiring a ride pred)
  const egressWalkByStop = new Map<
    number,
    { walkSec: number; walkMeters: number; walkSource: WalkSource; straightMeters: number }
  >();
  for (const w of egressWalks) {
    const cand = egressCandidates[w.index];
    if (!cand) continue;
    egressWalkByStop.set(cand.stopIdx, {
      walkSec: Math.round(w.durationMin * 60),
      walkMeters: Math.round(w.distanceKm * 1000),
      walkSource: w.source,
      straightMeters: Math.round(cand.straightMeters),
    });
  }

  interface EgressOption {
    round: number;
    stopIdx: number;
    totalArrSec: number;
  }

  const candidateEgressOptions: EgressOption[] = [];
  for (let k = 1; k <= K; k += 1) {
    const roundOptions: EgressOption[] = [];
    for (const [stopIdx, ew] of egressWalkByStop.entries()) {
      const p = pred[k][stopIdx];
      // Require alighting directly from a transit ride (never egress after an extra transfer footpath)
      if (!p || p.kind !== 'ride') continue;
      if (tau[k][stopIdx] >= INF) continue;
      roundOptions.push({
        round: k,
        stopIdx,
        totalArrSec: tau[k][stopIdx] + ew.walkSec,
      });
    }
    roundOptions.sort((a, b) => a.totalArrSec - b.totalArrSec);
    candidateEgressOptions.push(...roundOptions.slice(0, 6));
  }

  // Step 7: Reconstruct draft journeys & deduplicate
  const draftsBySignature = new Map<string, DraftJourney>();

  for (const opt of candidateEgressOptions) {
    const ew = egressWalkByStop.get(opt.stopIdx);
    if (!ew) continue;

    const rawLegs: JourneyLeg[] = [];
    let curRound = opt.round;
    let curStop = opt.stopIdx;
    let validChain = true;
    let safetySteps = 0;

    // Egress walk leg (placeholder 2-pt geometry replaced by real walkRoute only for top 3!)
    const alightStopObj = graph.stops[opt.stopIdx];
    const egressDepartSec = Math.round(tau[opt.round][opt.stopIdx]);
    const egressArriveSec = egressDepartSec + ew.walkSec;
    if (ew.walkMeters >= 15) {
      rawLegs.push({
        mode: 'walk',
        from: {
          stopId: alightStopObj.rawId,
          name: alightStopObj.name,
          coords: { lat: alightStopObj.lat, lng: alightStopObj.lng },
        },
        to: { stopId: null, name: destinationLabel, coords: destinationCoords },
        departSec: egressDepartSec,
        arriveSec: egressArriveSec,
        durationMin: Math.max(1, Math.round(ew.walkSec / 60)),
        distanceKm: Math.round((ew.walkMeters / 1000) * 1000) / 1000,
        geometry: [
          [alightStopObj.lat, alightStopObj.lng],
          [destinationCoords.lat, destinationCoords.lng],
        ],
        fareInr: 0,
        fareSource: 'free',
        timeSource: 'modelled',
        walkMeters: ew.walkMeters,
        walkSource: ew.walkSource,
      });
    }

    while (safetySteps < 16) {
      safetySteps += 1;
      const p = pred[curRound][curStop];
      if (!p) {
        validChain = false;
        break;
      }

      if (p.kind === 'access') {
        const firstStop = graph.stops[curStop];
        if (p.walkMeters >= 15) {
          rawLegs.push({
            mode: 'walk',
            from: { stopId: null, name: originLabel, coords: originCoords },
            to: {
              stopId: firstStop.rawId,
              name: firstStop.name,
              coords: { lat: firstStop.lat, lng: firstStop.lng },
            },
            departSec: nowSec,
            arriveSec: nowSec + p.walkSec,
            durationMin: Math.max(1, Math.round(p.walkSec / 60)),
            distanceKm: Math.round((p.walkMeters / 1000) * 1000) / 1000,
            geometry: [
              [originCoords.lat, originCoords.lng],
              [firstStop.lat, firstStop.lng],
            ],
            fareInr: 0,
            fareSource: 'free',
            timeSource: 'modelled',
            walkMeters: p.walkMeters,
            walkSource: p.walkSource,
          });
        }
        break;
      }

      if (p.kind === 'foot') {
        const fromStop = graph.stops[p.fromStop];
        const toStop = graph.stops[curStop];
        const footArr = Math.round(tau[p.sameRound][curStop]);
        const footDep = footArr - p.walkSec;
        rawLegs.push({
          mode: 'walk',
          from: {
            stopId: fromStop.rawId,
            name: fromStop.name,
            coords: { lat: fromStop.lat, lng: fromStop.lng },
          },
          to: {
            stopId: toStop.rawId,
            name: toStop.name,
            coords: { lat: toStop.lat, lng: toStop.lng },
          },
          departSec: footDep,
          arriveSec: footArr,
          durationMin: Math.max(1, Math.round(p.walkSec / 60)),
          distanceKm: Math.round((p.walkMeters / 1000) * 1000) / 1000,
          geometry: [
            [fromStop.lat, fromStop.lng],
            [toStop.lat, toStop.lng],
          ],
          fareInr: 0,
          fareSource: 'free',
          timeSource: 'modelled',
          walkMeters: p.walkMeters,
          walkSource: 'estimated',
        });
        curStop = p.fromStop;
        curRound = p.sameRound;
        continue;
      }

      // Ride leg
      const route = graph.routes[p.routeIdx];
      const boardStopObj = graph.stops[p.boardStop];
      const alightObj = graph.stops[curStop];
      const geometry = sliceShape(
        route.shape,
        { lat: boardStopObj.lat, lng: boardStopObj.lng },
        { lat: alightObj.lat, lng: alightObj.lng }
      );
      const distanceKm = Math.max(0.1, polylineLengthKm(geometry));
      const rideSec = Math.max(60, Math.round(p.alightSec - p.boardSec));
      const stopsCount = Math.max(1, p.alightPos - p.boardPos);

      let fareInr = 0;
      let fareSource: FareSource = 'stage';
      if (route.mode === 'bus') {
        fareInr = calculatePmpmlStageFare(distanceKm, false);
        fareSource = 'stage';
      } else if (route.lineId) {
        const f = lookupMetroFare(
          graph.metroData,
          route.lineId,
          boardStopObj.rawId,
          alightObj.rawId,
          distanceKm
        );
        fareInr = f.fareInr;
        fareSource = f.fareSource;
      }

      rawLegs.push({
        mode: route.mode,
        from: {
          stopId: boardStopObj.rawId,
          name: boardStopObj.name,
          coords: { lat: boardStopObj.lat, lng: boardStopObj.lng },
        },
        to: {
          stopId: alightObj.rawId,
          name: alightObj.name,
          coords: { lat: alightObj.lat, lng: alightObj.lng },
        },
        departSec: Math.round(p.boardSec),
        arriveSec: Math.round(p.alightSec),
        durationMin: Math.max(1, Math.round(rideSec / 60)),
        distanceKm,
        geometry,
        routeNumber: route.mode === 'bus' ? route.routeNumber : undefined,
        routeName: route.routeName,
        headsign: route.headsign,
        lineId: route.lineId,
        stopsCount,
        fareInr,
        fareSource,
        timeSource: p.timeSource,
      });

      curStop = p.boardStop;
      curRound = p.prevRound;
    }

    if (!validChain) continue;
    rawLegs.reverse();

    const transitLegs = rawLegs.filter((l) => l.mode === 'bus' || l.mode === 'metro');
    if (transitLegs.length === 0) continue;

    // Deduplicate signature by (mode + routeNumber/lineId + boardStop + alightStop)
    const signature = transitLegs
      .map(
        (l) =>
          `${l.mode}:${l.routeNumber ?? l.lineId ?? ''}:${l.from.stopId ?? ''}>${l.to.stopId ?? ''}`
      )
      .join('|');

    const totalWalkMeters = rawLegs
      .filter((l) => l.mode === 'walk')
      .reduce((acc, l) => acc + (l.walkMeters ?? Math.round(l.distanceKm * 1000)), 0);
    const walkMinutes = rawLegs
      .filter((l) => l.mode === 'walk')
      .reduce((acc, l) => acc + l.durationMin, 0);
    const transfers = Math.max(0, transitLegs.length - 1);
    const totalMinutes = Math.max(1, Math.round((egressArriveSec - nowSec) / 60));

    // Fare sum — Pink Line is a separate operator from Maha Metro (Purple/Aqua) (§9.4)
    const fareInr = rawLegs.reduce((acc, l) => acc + l.fareInr, 0);
    const metroLinesUsed = new Set(
      transitLegs.filter((l) => l.mode === 'metro' && l.lineId).map((l) => l.lineId as GtfsMetroLineId)
    );
    const crossesOperators =
      metroLinesUsed.has('pink') && (metroLinesUsed.has('purple') || metroLinesUsed.has('aqua'));

    const warnings = [...baseWarnings];
    if (crossesOperators) {
      warnings.push(
        'Separate tickets required at District Court (Pink Line is a different operator).'
      );
    }
    if (widenedEgress && ew.straightMeters > STRICT_EGRESS_RADIUS_M) {
      warnings.push(
        `Nearest reachable transit stop is ${(ew.straightMeters / 1000).toFixed(1)} km from destination — consider an auto for the last leg.`
      );
    }

    // Generalized Google Maps-style transit cost:
    // totalMinutes already includes walking; adding 1.1 * walkMinutes properly reflects real
    // pedestrian effort vs riding a frequent bus/metro corridor, plus 5 min per transfer.
    const rankScore =
      Math.round((totalMinutes + 5 * transfers + 1.1 * walkMinutes) * 10) / 10;

    const draft: DraftJourney = {
      signature,
      legs: rawLegs,
      departSec: nowSec,
      arriveSec: egressArriveSec,
      totalMinutes,
      walkMinutes,
      walkMeters: totalWalkMeters,
      transfers,
      fareInr,
      rankScore,
      warnings,
    };

    const existing = draftsBySignature.get(signature);
    if (!existing || draft.rankScore < existing.rankScore) {
      draftsBySignature.set(signature, draft);
    }
  }

  // If no transit journey was found, fall back gracefully to walk-only
  const allDrafts = Array.from(draftsBySignature.values());
  if (allDrafts.length === 0) {
    const walkOnly = await buildWalkOnlyJourney();
    return {
      journeys: [walkOnly],
      warnings: baseWarnings,
      computeMs: Math.round(performance.now() - tStart),
    };
  }

  // Deduplicate corridor variants (same sequence of modes/routeNumbers) so 3 alight-stop
  // variations of the same bus route don't crowd out distinct multimodal (Bus + Metro) options.
  const corridorKey = (d: DraftJourney): string =>
    d.legs
      .filter((l) => l.mode === 'bus' || l.mode === 'metro')
      .map((l) => `${l.mode}:${l.routeNumber ?? l.lineId ?? ''}`)
      .join('>');

  const bestByCorridor = new Map<string, DraftJourney>();
  for (const d of allDrafts) {
    const ck = corridorKey(d);
    const prev = bestByCorridor.get(ck);
    if (!prev || d.rankScore < prev.rankScore) {
      bestByCorridor.set(ck, d);
    }
  }
  const diverseDrafts = Array.from(bestByCorridor.values());

  // Compute Pareto frontier on (totalMinutes, transfers, walkMeters) over diverse corridors
  const pareto = diverseDrafts.filter(
    (a) =>
      !diverseDrafts.some(
        (b) =>
          b !== a &&
          b.totalMinutes <= a.totalMinutes &&
          b.transfers <= a.transfers &&
          b.walkMeters <= a.walkMeters &&
          (b.totalMinutes < a.totalMinutes ||
            b.transfers < a.transfers ||
            b.walkMeters < a.walkMeters)
      )
  );
  const pool = pareto.length > 0 ? pareto : diverseDrafts;

  // Pick named tags (§9.3)
  const pickFastest = [...pool].sort(
    (a, b) => a.totalMinutes - b.totalMinutes || a.rankScore - b.rankScore
  )[0];
  const pickFewestTransfers = [...pool].sort(
    (a, b) =>
      a.transfers - b.transfers ||
      a.totalMinutes - b.totalMinutes ||
      a.walkMeters - b.walkMeters
  )[0];
  const pickLeastWalking = [...pool].sort(
    (a, b) =>
      a.walkMeters - b.walkMeters ||
      a.totalMinutes - b.totalMinutes ||
      a.transfers - b.transfers
  )[0];

  const selectedMap = new Map<
    string,
    { draft: DraftJourney; tags: Array<'fastest' | 'fewest-transfers' | 'least-walking'> }
  >();

  const registerPick = (
    draft: DraftJourney | undefined,
    tag: 'fastest' | 'fewest-transfers' | 'least-walking'
  ) => {
    if (!draft) return;
    const entry = selectedMap.get(draft.signature);
    if (entry) {
      if (!entry.tags.includes(tag)) entry.tags.push(tag);
    } else {
      selectedMap.set(draft.signature, { draft, tags: [tag] });
    }
  };

  registerPick(pickFastest, 'fastest');
  registerPick(pickFewestTransfers, 'fewest-transfers');
  registerPick(pickLeastWalking, 'least-walking');

  // Multimodal diversity: if a viable Metro journey exists within 1.6x + 10 min of fastest
  // and isn't already in selectedMap, surface it ahead of redundant bus variants.
  const hasMetroSelected = Array.from(selectedMap.values()).some((e) =>
    e.draft.legs.some((l) => l.mode === 'metro')
  );
  if (!hasMetroSelected && selectedMap.size < 3 && pickFastest) {
    const bestMetroDraft = diverseDrafts
      .filter(
        (d) =>
          d.legs.some((l) => l.mode === 'metro') &&
          d.totalMinutes <= pickFastest.totalMinutes * 1.6 + 10
      )
      .sort((a, b) => a.rankScore - b.rankScore)[0];
    if (bestMetroDraft && !selectedMap.has(bestMetroDraft.signature)) {
      selectedMap.set(bestMetroDraft.signature, { draft: bestMetroDraft, tags: [] });
    }
  }

  // Fill up to 3 journeys from next-best ranked diverse alternatives
  if (selectedMap.size < 3) {
    const byRank = [...diverseDrafts].sort((a, b) => a.rankScore - b.rankScore);
    for (const d of byRank) {
      if (selectedMap.size >= 3) break;
      if (!selectedMap.has(d.signature)) {
        selectedMap.set(d.signature, { draft: d, tags: [] });
      }
    }
  }

  let selectedList = Array.from(selectedMap.values()).slice(0, 3);

  // Respect explicit user preference ordering (§10.1)
  if (preferences.preference === 'fewest-transfers') {
    selectedList.sort(
      (a, b) =>
        a.draft.transfers - b.draft.transfers ||
        a.draft.totalMinutes - b.draft.totalMinutes ||
        a.draft.rankScore - b.draft.rankScore
    );
  } else if (preferences.preference === 'least-walking') {
    selectedList.sort(
      (a, b) =>
        a.draft.walkMeters - b.draft.walkMeters ||
        a.draft.totalMinutes - b.draft.totalMinutes ||
        a.draft.rankScore - b.draft.rankScore
    );
  } else if (preferences.preference === 'fastest') {
    selectedList.sort(
      (a, b) =>
        a.draft.totalMinutes - b.draft.totalMinutes || a.draft.rankScore - b.draft.rankScore
    );
  } else {
    selectedList.sort((a, b) => a.draft.rankScore - b.draft.rankScore);
  }

  // Materialize real walkRoute geometries ONLY for the <= 3 selected journeys (deduplicated in parallel)
  const walkKey = (a: LatLng, b: LatLng) =>
    `${a.lat.toFixed(5)},${a.lng.toFixed(5)}->${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
  const uniqueWalkPairs = new Map<string, { from: LatLng; to: LatLng }>();
  for (const item of selectedList) {
    for (const leg of item.draft.legs) {
      if (leg.mode === 'walk') {
        const k = walkKey(leg.from.coords, leg.to.coords);
        if (!uniqueWalkPairs.has(k)) {
          uniqueWalkPairs.set(k, { from: leg.from.coords, to: leg.to.coords });
        }
      }
    }
  }

  const walkRouteResults = new Map<string, WalkLeg>();
  await Promise.all(
    Array.from(uniqueWalkPairs.entries()).map(async ([k, pair]) => {
      const leg = await walkRouteFn(pair.from, pair.to);
      walkRouteResults.set(k, leg);
    })
  );

  const journeys: Journey[] = selectedList.map((item, idx) => {
    const legs = item.draft.legs.map((leg) => {
      if (leg.mode !== 'walk') return leg;
      const resolved = walkRouteResults.get(walkKey(leg.from.coords, leg.to.coords));
      if (!resolved) return leg;
      return {
        ...leg,
        geometry: resolved.geometry,
        distanceKm: resolved.distanceKm > 0 ? resolved.distanceKm : leg.distanceKm,
        walkMeters:
          resolved.distanceKm > 0 ? Math.round(resolved.distanceKm * 1000) : leg.walkMeters,
        walkSource: resolved.source,
      };
    });

    const walkMeters = legs
      .filter((l) => l.mode === 'walk')
      .reduce((acc, l) => acc + (l.walkMeters ?? Math.round(l.distanceKm * 1000)), 0);

    return {
      id: `journey-${idx + 1}-${item.draft.signature.slice(0, 48)}`,
      legs,
      departSec: item.draft.departSec,
      arriveSec: item.draft.arriveSec,
      totalMinutes: item.draft.totalMinutes,
      walkMinutes: item.draft.walkMinutes,
      walkMeters,
      transfers: item.draft.transfers,
      fareInr: item.draft.fareInr,
      rankScore: item.draft.rankScore,
      tags: item.tags,
      warnings: item.draft.warnings,
    };
  });

  const computeMs = Math.round(performance.now() - tStart);
  if (computeMs > 400) {
    console.warn(`[journeyPlanner] slow planJourneys execution: ${computeMs} ms`);
  }

  const allWarnings = Array.from(
    new Set([...baseWarnings, ...journeys.flatMap((j) => j.warnings)])
  );

  return {
    journeys,
    warnings: allWarnings,
    computeMs,
  };
}
