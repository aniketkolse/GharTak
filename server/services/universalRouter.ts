import type {
  LatLng,
  LiveExitAlert,
  MetroLineId,
  MetroStation,
  PmpmlGtfsIndex,
  PmpmlRouteRecord,
  PmpmlStop,
} from './doorToDoorEngine';

// ============================================================================
// UNIVERSAL STARTUP IN-MEMORY INDEXES & END-TO-END MULTIMODAL SCORING ENGINE
// Zero locality hardcoding — pure geometry, GTFS topology, and generalized cost.
// ============================================================================

const GRID_CELL_DEG = 0.005; // ~550m spatial buckets
const STATION_BUS_RADIUS_KM = 0.65;
const PASS_THROUGH_STATION_RADIUS_KM = 0.5;
const MAJOR_TRANSFER_HUB_MIN_ROUTES = 4;
const MAX_TRANSFER_WALK_KM = 0.25;
const METRO_INTERCHANGE_PENALTY_MIN = 6;
const BUS_TRANSFER_PENALTY_MIN = 9;
const MAX_BOARDING_CANDIDATES = 10;
const MAX_ALIGHTING_CANDIDATES = 8;

export interface StopRouteEntry {
  routeIdx: number;
  stopIndexInRoute: number;
  routeNumber: string;
  dailyTrips: number;
}

export interface StationNearbyStop {
  stopId: string;
  distKm: number;
}

export interface MetroGraphEdge {
  toNodeKey: string;
  rideMin: number;
  stopsDelta: number;
  isInterchange: boolean;
}

export interface MetroGraph {
  stationByNodeKey: Map<string, MetroStation>;
  nodeKeysByStationId: Map<string, string[]>;
  edgesByNodeKey: Map<string, MetroGraphEdge[]>;
}

export interface MetroShortestPath {
  fromStation: MetroStation;
  toStation: MetroStation;
  stopsCount: number;
  rideMin: number;
  requiresInterchange: boolean;
  linesUsed: MetroLineId[];
  pathStationIds: string[];
}

export interface UniversalTransitIndexes {
  stopsByGridCell: Map<string, PmpmlStop[]>;
  routesByStopId: Map<string, StopRouteEntry[]>;
  stopsNearStation: Map<string, StationNearbyStop[]>;
  openStationsById: Map<string, MetroStation>;
  openStations: MetroStation[];
  metroGraph: MetroGraph;
  routeDailyTrips: number[];
  majorHubStopIds: Set<string>;
}

export interface ScoredBusCorridor {
  routeNumbers: string[];
  primaryRouteIdx: number;
  primaryRouteNumber: string;
  boardingStop: PmpmlStop;
  dropStop: PmpmlStop;
  walkToBoardKm: number;
  walkFromDropKm: number;
  hops: number;
  segmentKm: number;
  rideMin: number;
  combinedDailyTrips: number;
  waitMin: number;
  fareInr: number;
}

export interface ScoredMetroPairCandidate {
  family: 'metro_multimodal';
  boardingStation: MetroStation;
  alightingStation: MetroStation;
  metroPath: MetroShortestPath;
  firstMileMode: 'walk' | 'bus' | 'auto_gap';
  firstMileBus: ScoredBusCorridor | null;
  firstMileDistKm: number;
  firstMileWalkKm: number;
  firstMileRideMin: number;
  firstMileWaitMin: number;
  lastMileMode: 'walk' | 'bus' | 'auto_gap';
  lastMileBus: ScoredBusCorridor | null;
  lastMileDistKm: number;
  lastMileWalkKm: number;
  lastMileRideMin: number;
  lastMileWaitMin: number;
  totalWalkKm: number;
  totalDurationMin: number;
  totalFareInr: number;
  transferCount: number;
  maxBusHops: number;
  detourRatio: number;
  detourPenaltyMin: number;
  backtrackPenaltyMin: number;
  liveAlertPenaltyMin: number;
  unservedFirstMileGap: boolean;
  unservedLastMileGap: boolean;
  generalizedCostMin: number;
}

export interface ScoredDirectBusCandidate {
  family: 'direct_bus';
  corridor: ScoredBusCorridor;
  totalWalkKm: number;
  totalDurationMin: number;
  totalFareInr: number;
  detourRatio: number;
  detourPenaltyMin: number;
  maxBusHops: number;
  generalizedCostMin: number;
}

export interface ScoredTwoBusCandidate {
  family: 'two_bus_transfer';
  leg1: ScoredBusCorridor;
  leg2: ScoredBusCorridor;
  transferStopName: string;
  transferWalkKm: number;
  totalWalkKm: number;
  totalDurationMin: number;
  totalFareInr: number;
  detourRatio: number;
  maxBusHops: number;
  generalizedCostMin: number;
}

export interface ScoredWalkCandidate {
  family: 'direct_walk';
  totalWalkKm: number;
  totalDurationMin: number;
  totalFareInr: number;
  generalizedCostMin: number;
}

export interface ScoredAutoCandidate {
  family: 'direct_auto';
  distanceKm: number;
  totalDurationMin: number;
  totalFareInr: number;
  generalizedCostMin: number;
}

export type WinningLocalCandidate =
  | ScoredWalkCandidate
  | ScoredDirectBusCandidate
  | ScoredMetroPairCandidate
  | ScoredTwoBusCandidate
  | ScoredAutoCandidate;

export interface UniversalScoringResult {
  walkCandidate: ScoredWalkCandidate | null;
  bestDirectBus: ScoredDirectBusCandidate | null;
  bestMetroPair: ScoredMetroPairCandidate | null;
  bestTwoBus: ScoredTwoBusCandidate | null;
  autoCandidate: ScoredAutoCandidate;
  bestLocalTransit:
    | ScoredDirectBusCandidate
    | ScoredMetroPairCandidate
    | ScoredTwoBusCandidate
    | null;
  winner: WinningLocalCandidate;
  scoringElapsedMs: number;
}

export interface LocalQualityGateResult {
  shouldTriggerGoogleTransit: boolean;
  reasons: Array<
    | 'total_walk_exceeds_threshold'
    | 'zero_viable_local_transit'
    | 'severe_detour_or_hops'
    | 'unserved_first_or_last_mile_gap'
  >;
  localBestTotalWalkKm: number;
  localBestDurationMin: number;
  winningDetourRatio: number;
  winningMaxBusHops: number;
}

// ============================================================================
// GEOMETRY HELPERS
// ============================================================================

function haversineKmLocal(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function cellKey(latIdx: number, lngIdx: number): string {
  return `${latIdx}:${lngIdx}`;
}

function toGridIndices(lat: number, lng: number): [number, number] {
  return [Math.floor(lat / GRID_CELL_DEG), Math.floor(lng / GRID_CELL_DEG)];
}

/**
 * Computes cos(theta) between vector(anchor -> target) and vector(anchor -> waypoint)
 * in local tangent-plane kilometers. Negative values indicate backtracking away from target.
 */
export function computeDirectionalCosine(anchor: LatLng, target: LatLng, waypoint: LatLng): number {
  const cosLat = Math.cos((anchor.lat * Math.PI) / 180);
  const kmPerLat = 111.32;
  const kmPerLng = 111.32 * cosLat;

  const tx = (target.lng - anchor.lng) * kmPerLng;
  const ty = (target.lat - anchor.lat) * kmPerLat;
  const wx = (waypoint.lng - anchor.lng) * kmPerLng;
  const wy = (waypoint.lat - anchor.lat) * kmPerLat;

  const tNorm = Math.hypot(tx, ty);
  const wNorm = Math.hypot(wx, wy);
  if (tNorm < 0.05 || wNorm < 0.05) return 1;
  return (tx * wx + ty * wy) / (tNorm * wNorm);
}

function computeWaitMinutesFromDailyTrips(combinedDailyTrips: number): number {
  if (combinedDailyTrips <= 0) return 15;
  return Math.min(18, Math.max(3, 420 / combinedDailyTrips));
}

function estimateBusStageFare(distKm: number): number {
  if (distKm <= 5) return 10;
  if (distKm <= 10) return 15;
  if (distKm <= 15) return 20;
  if (distKm <= 22) return 25;
  return 30;
}

function estimateMetroFareFromStops(stopsCount: number): number {
  if (stopsCount <= 2) return 10;
  if (stopsCount <= 5) return 20;
  if (stopsCount <= 9) return 25;
  if (stopsCount <= 14) return 30;
  return 35;
}

function parseDailyTripsFromRoute(route: PmpmlRouteRecord): number {
  if (typeof route.dailyTrips === 'number' && Number.isFinite(route.dailyTrips) && route.dailyTrips > 0) {
    return route.dailyTrips;
  }
  const freqMatch = route.frequencyText?.match(/(\d+)\s*min/i);
  if (freqMatch) {
    const mins = Math.max(4, parseInt(freqMatch[1], 10));
    return Math.max(6, Math.round(960 / mins));
  }
  return 20;
}

// ============================================================================
// STARTUP IN-MEMORY INDEX BUILDER (SINGLETON CACHED PER INDEX INSTANCE)
// ============================================================================

let cachedIndexes: UniversalTransitIndexes | null = null;
let cachedIndexesStationsRef: MetroStation[] | null = null;
let cachedIndexesPmpmlRef: PmpmlGtfsIndex | null = null;

function buildMetroGraph(stations: MetroStation[]): MetroGraph {
  const stationByNodeKey = new Map<string, MetroStation>();
  const nodeKeysByStationId = new Map<string, string[]>();
  const edgesByNodeKey = new Map<string, MetroGraphEdge[]>();

  const byLine = new Map<MetroLineId, MetroStation[]>();
  for (const st of stations) {
    if (st.status === 'closed') continue;
    const key = `${st.line}:${st.id}`;
    stationByNodeKey.set(key, st);
    const idList = nodeKeysByStationId.get(st.id) ?? [];
    idList.push(key);
    nodeKeysByStationId.set(st.id, idList);
    edgesByNodeKey.set(key, []);

    const lineList = byLine.get(st.line) ?? [];
    lineList.push(st);
    byLine.set(st.line, lineList);
  }

  for (const [, lineStations] of byLine) {
    const ordered = [...lineStations].sort((a, b) => a.sequence - b.sequence);
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const a = ordered[i];
      const b = ordered[i + 1];
      const keyA = `${a.line}:${a.id}`;
      const keyB = `${b.line}:${b.id}`;
      const stopsDelta = Math.max(1, Math.abs(b.sequence - a.sequence));
      const rideMin = Math.max(2, stopsDelta * 2.2);
      edgesByNodeKey.get(keyA)?.push({
        toNodeKey: keyB,
        rideMin,
        stopsDelta,
        isInterchange: false,
      });
      edgesByNodeKey.get(keyB)?.push({
        toNodeKey: keyA,
        rideMin,
        stopsDelta,
        isInterchange: false,
      });
    }
  }

  // Connect interchange hubs (stations appearing on 2+ lines, e.g., District Court)
  for (const [, keys] of nodeKeysByStationId) {
    if (keys.length < 2) continue;
    for (let i = 0; i < keys.length; i += 1) {
      for (let j = i + 1; j < keys.length; j += 1) {
        edgesByNodeKey.get(keys[i])?.push({
          toNodeKey: keys[j],
          rideMin: METRO_INTERCHANGE_PENALTY_MIN,
          stopsDelta: 0,
          isInterchange: true,
        });
        edgesByNodeKey.get(keys[j])?.push({
          toNodeKey: keys[i],
          rideMin: METRO_INTERCHANGE_PENALTY_MIN,
          stopsDelta: 0,
          isInterchange: true,
        });
      }
    }
  }

  return { stationByNodeKey, nodeKeysByStationId, edgesByNodeKey };
}

export function getUniversalTransitIndexes(
  stations: MetroStation[],
  pmpmlIndex: PmpmlGtfsIndex
): UniversalTransitIndexes {
  if (
    cachedIndexes &&
    cachedIndexesStationsRef === stations &&
    cachedIndexesPmpmlRef === pmpmlIndex
  ) {
    return cachedIndexes;
  }

  // 1. Spatial Grid Index: ~500m cells bucketing all PMPML stops
  const stopsByGridCell = new Map<string, PmpmlStop[]>();
  for (const stop of Object.values(pmpmlIndex.stops)) {
    if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) continue;
    const [r, c] = toGridIndices(stop.lat, stop.lng);
    const key = cellKey(r, c);
    const bucket = stopsByGridCell.get(key);
    if (bucket) {
      bucket.push(stop);
    } else {
      stopsByGridCell.set(key, [stop]);
    }
  }

  // 2. Inverted Stop -> Routes Index (with dailyTrips)
  const routesByStopId = new Map<string, StopRouteEntry[]>();
  const routeDailyTrips: number[] = new Array(pmpmlIndex.routes.length);
  for (let routeIdx = 0; routeIdx < pmpmlIndex.routes.length; routeIdx += 1) {
    const route = pmpmlIndex.routes[routeIdx];
    const dailyTrips = parseDailyTripsFromRoute(route);
    routeDailyTrips[routeIdx] = dailyTrips;
    for (let stopIndexInRoute = 0; stopIndexInRoute < route.stopIds.length; stopIndexInRoute += 1) {
      const stopId = route.stopIds[stopIndexInRoute];
      const entry: StopRouteEntry = {
        routeIdx,
        stopIndexInRoute,
        routeNumber: route.routeNumber,
        dailyTrips,
      };
      const existing = routesByStopId.get(stopId);
      if (existing) {
        existing.push(entry);
      } else {
        routesByStopId.set(stopId, [entry]);
      }
    }
  }

  // Identify major transfer hubs (>= 4 distinct routes passing through)
  const majorHubStopIds = new Set<string>();
  for (const [stopId, entries] of routesByStopId) {
    if (entries.length < MAJOR_TRANSFER_HUB_MIN_ROUTES) continue;
    const distinctRoutes = new Set(entries.map((e) => e.routeNumber));
    if (distinctRoutes.size >= MAJOR_TRANSFER_HUB_MIN_ROUTES) {
      majorHubStopIds.add(stopId);
    }
  }

  // 3. Metro Graph (Pink + Purple + Aqua connected at interchanges, skipping closed)
  const metroGraph = buildMetroGraph(stations);
  const openStationsById = new Map<string, MetroStation>();
  const openStations: MetroStation[] = [];
  for (const st of stations) {
    if (st.status === 'closed') continue;
    if (!openStationsById.has(st.id)) {
      openStationsById.set(st.id, st);
      openStations.push(st);
    }
  }

  // 4. Precomputed Station -> Nearby PMPML Stops (<= 650m)
  const stopsNearStation = new Map<string, StationNearbyStop[]>();
  for (const st of openStations) {
    const nearby = queryNearbyStopsFromGrid(stopsByGridCell, st, STATION_BUS_RADIUS_KM).map((x) => ({
      stopId: x.stop.id,
      distKm: x.distKm,
    }));
    stopsNearStation.set(st.id, nearby);
  }

  cachedIndexes = {
    stopsByGridCell,
    routesByStopId,
    stopsNearStation,
    openStationsById,
    openStations,
    metroGraph,
    routeDailyTrips,
    majorHubStopIds,
  };
  cachedIndexesStationsRef = stations;
  cachedIndexesPmpmlRef = pmpmlIndex;
  return cachedIndexes;
}

export function queryNearbyStopsFromGrid(
  stopsByGridCell: Map<string, PmpmlStop[]>,
  center: LatLng,
  radiusKm: number
): Array<{ stop: PmpmlStop; distKm: number }> {
  const [baseR, baseC] = toGridIndices(center.lat, center.lng);
  const span = Math.ceil(radiusKm / 0.45) + 1;
  const results: Array<{ stop: PmpmlStop; distKm: number }> = [];

  for (let dr = -span; dr <= span; dr += 1) {
    for (let dc = -span; dc <= span; dc += 1) {
      const bucket = stopsByGridCell.get(cellKey(baseR + dr, baseC + dc));
      if (!bucket) continue;
      for (const stop of bucket) {
        const distKm = haversineKmLocal(center, stop);
        if (distKm <= radiusKm) {
          results.push({ stop, distKm });
        }
      }
    }
  }

  results.sort((a, b) => a.distKm - b.distKm);
  return results;
}

// ============================================================================
// METRO GRAPH SHORTEST PATH (DIJKSTRA OVER ~55 OPEN STATIONS — < 0.1 MS)
// ============================================================================

export function findShortestMetroPath(
  graph: MetroGraph,
  fromStationId: string,
  toStationId: string
): MetroShortestPath | null {
  if (fromStationId === toStationId) return null;
  const startKeys = graph.nodeKeysByStationId.get(fromStationId);
  const targetKeys = new Set(graph.nodeKeysByStationId.get(toStationId) ?? []);
  if (!startKeys?.length || targetKeys.size === 0) return null;

  const dist = new Map<string, number>();
  const stopsDist = new Map<string, number>();
  const prev = new Map<string, { fromKey: string; isInterchange: boolean } | null>();
  const visited = new Set<string>();

  for (const sk of startKeys) {
    dist.set(sk, 0);
    stopsDist.set(sk, 0);
    prev.set(sk, null);
  }

  let bestTargetKey: string | null = null;
  let bestTargetCost = Infinity;

  while (true) {
    let currKey: string | null = null;
    let currDist = Infinity;
    for (const [k, d] of dist) {
      if (!visited.has(k) && d < currDist) {
        currDist = d;
        currKey = k;
      }
    }
    if (!currKey || currDist === Infinity) break;
    visited.add(currKey);

    if (targetKeys.has(currKey) && currDist < bestTargetCost) {
      bestTargetCost = currDist;
      bestTargetKey = currKey;
      break;
    }

    const edges = graph.edgesByNodeKey.get(currKey) ?? [];
    for (const edge of edges) {
      if (visited.has(edge.toNodeKey)) continue;
      const nextDist = currDist + edge.rideMin;
      if (nextDist < (dist.get(edge.toNodeKey) ?? Infinity)) {
        dist.set(edge.toNodeKey, nextDist);
        stopsDist.set(edge.toNodeKey, (stopsDist.get(currKey) ?? 0) + edge.stopsDelta);
        prev.set(edge.toNodeKey, { fromKey: currKey, isInterchange: edge.isInterchange });
      }
    }
  }

  if (!bestTargetKey) return null;

  const pathKeys: string[] = [];
  let requiresInterchange = false;
  let cursor: string | null = bestTargetKey;
  while (cursor) {
    pathKeys.push(cursor);
    const p = prev.get(cursor);
    if (p?.isInterchange) requiresInterchange = true;
    cursor = p ? p.fromKey : null;
  }
  pathKeys.reverse();

  const linesUsed: MetroLineId[] = [];
  const pathStationIds: string[] = [];
  for (const pk of pathKeys) {
    const st = graph.stationByNodeKey.get(pk);
    if (!st) continue;
    if (!linesUsed.includes(st.line)) linesUsed.push(st.line);
    if (pathStationIds[pathStationIds.length - 1] !== st.id) {
      pathStationIds.push(st.id);
    }
  }

  const fromStation = graph.stationByNodeKey.get(pathKeys[0]);
  const toStation = graph.stationByNodeKey.get(pathKeys[pathKeys.length - 1]);
  if (!fromStation || !toStation) return null;

  return {
    fromStation,
    toStation,
    stopsCount: Math.max(1, stopsDist.get(bestTargetKey) ?? 1),
    rideMin: Math.max(3, Math.round(bestTargetCost)),
    requiresInterchange,
    linesUsed,
    pathStationIds,
  };
}

// ============================================================================
// DIRECT BUS CORRIDOR MATCHER WITH CORRIDOR FREQUENCY AGGREGATION & HOP TIME
// ============================================================================

function computeRouteSegmentKm(
  route: PmpmlRouteRecord,
  startIdx: number,
  endIdx: number,
  stops: Record<string, PmpmlStop>
): number {
  let km = 0;
  let prevStop = stops[route.stopIds[startIdx]];
  for (let i = startIdx + 1; i <= endIdx; i += 1) {
    const nextStop = stops[route.stopIds[i]];
    if (prevStop && nextStop) {
      km += haversineKmLocal(prevStop, nextStop);
    }
    if (nextStop) prevStop = nextStop;
  }
  if (km < 0.25) {
    const a = stops[route.stopIds[startIdx]];
    const b = stops[route.stopIds[endIdx]];
    if (a && b) km = haversineKmLocal(a, b) * 1.22;
  }
  return Math.max(0.4, km);
}

interface DirectedRouteHit {
  routeIdx: number;
  routeNumber: string;
  dailyTrips: number;
  originStop: PmpmlStop;
  originStopIdx: number;
  dropStop: PmpmlStop;
  dropStopIdx: number;
  walkToBoardKm: number;
  walkFromDropKm: number;
  hops: number;
  segmentKm: number;
  rideMin: number;
}

function findDirectedBusCorridor(
  originStops: Array<{ stop: PmpmlStop; distKm: number }>,
  destStops: Array<{ stop: PmpmlStop; distKm: number }>,
  indexes: UniversalTransitIndexes,
  pmpmlIndex: PmpmlGtfsIndex,
  options?: {
    passThroughFilter?: (routeIdx: number, startIdx: number, endIdx: number) => boolean;
    walkSpeedKmh?: number;
    walkWeight?: number;
  }
): ScoredBusCorridor | null {
  if (originStops.length === 0 || destStops.length === 0) return null;

  const destStopDistById = new Map<string, { stop: PmpmlStop; distKm: number }>();
  for (const ds of destStops) {
    destStopDistById.set(ds.stop.id, ds);
  }

  // Collect best origin stop per routeIdx
  const bestOriginByRoute = new Map<
    number,
    { stop: PmpmlStop; stopIdx: number; distKm: number; routeNumber: string; dailyTrips: number }
  >();
  for (const os of originStops) {
    const entries = indexes.routesByStopId.get(os.stop.id);
    if (!entries) continue;
    for (const e of entries) {
      const prev = bestOriginByRoute.get(e.routeIdx);
      if (!prev || os.distKm < prev.distKm) {
        bestOriginByRoute.set(e.routeIdx, {
          stop: os.stop,
          stopIdx: e.stopIndexInRoute,
          distKm: os.distKm,
          routeNumber: e.routeNumber,
          dailyTrips: e.dailyTrips,
        });
      }
    }
  }

  // Collect directed hits where originStopIdx < dropStopIdx
  const hitsByRouteNumber = new Map<string, DirectedRouteHit>();
  for (const ds of destStops) {
    const entries = indexes.routesByStopId.get(ds.stop.id);
    if (!entries) continue;
    for (const e of entries) {
      const orig = bestOriginByRoute.get(e.routeIdx);
      if (!orig) continue;
      if (e.stopIndexInRoute <= orig.stopIdx) continue;

      if (
        options?.passThroughFilter &&
        !options.passThroughFilter(e.routeIdx, orig.stopIdx, e.stopIndexInRoute)
      ) {
        continue;
      }

      const route = pmpmlIndex.routes[e.routeIdx];
      const hops = e.stopIndexInRoute - orig.stopIdx;
      const segmentKm = computeRouteSegmentKm(route, orig.stopIdx, e.stopIndexInRoute, pmpmlIndex.stops);
      // Hop-Based Ride Time tuned for Pune urban stop spacing (~300m/hop, ~16 km/h avg speed)
      const rideMin = Math.max(hops * 1.25, (segmentKm / 16) * 60);
      const hit: DirectedRouteHit = {
        routeIdx: e.routeIdx,
        routeNumber: e.routeNumber,
        dailyTrips: orig.dailyTrips,
        originStop: orig.stop,
        originStopIdx: orig.stopIdx,
        dropStop: ds.stop,
        dropStopIdx: e.stopIndexInRoute,
        walkToBoardKm: orig.distKm,
        walkFromDropKm: ds.distKm,
        hops,
        segmentKm,
        rideMin,
      };

      const prev = hitsByRouteNumber.get(e.routeNumber);
      const hitScore = hit.walkToBoardKm * 22 + hit.walkFromDropKm * 22 + hit.rideMin;
      const prevScore = prev
        ? prev.walkToBoardKm * 22 + prev.walkFromDropKm * 22 + prev.rideMin
        : Infinity;
      if (hitScore < prevScore) {
        hitsByRouteNumber.set(e.routeNumber, hit);
      }
    }
  }

  const hits = [...hitsByRouteNumber.values()];
  if (hits.length === 0) return null;

  // Group into boarding/drop corridors so combinedDailyTrips reflects true headway
  const walkSpeed = options?.walkSpeedKmh ?? 4.5;
  const walkWeight = options?.walkWeight ?? 2.2;

  let bestCorridor: ScoredBusCorridor | null = null;
  let bestCorridorScore = Infinity;

  // Evaluate each anchor hit and aggregate sibling routes sharing similar stops (<= 400m)
  hits.sort(
    (a, b) =>
      a.walkToBoardKm * 22 +
      a.walkFromDropKm * 22 +
      a.rideMin -
      (b.walkToBoardKm * 22 + b.walkFromDropKm * 22 + b.rideMin)
  );
  const anchors = hits.slice(0, 12);

  for (const anchor of anchors) {
    const siblings = hits.filter(
      (h) =>
        haversineKmLocal(anchor.originStop, h.originStop) <= 0.45 &&
        haversineKmLocal(anchor.dropStop, h.dropStop) <= 0.52 &&
        h.rideMin <= anchor.rideMin + 18
    );
    const combinedDailyTrips = siblings.reduce((sum, s) => sum + s.dailyTrips, 0);
    const waitMin = computeWaitMinutesFromDailyTrips(combinedDailyTrips);
    const totalWalkMin = ((anchor.walkToBoardKm + anchor.walkFromDropKm) * 1.15 / walkSpeed) * 60;
    const score = totalWalkMin * walkWeight + waitMin * 1.6 + anchor.rideMin;

    if (score < bestCorridorScore) {
      bestCorridorScore = score;
      bestCorridor = {
        routeNumbers: siblings.map((s) => s.routeNumber),
        primaryRouteIdx: anchor.routeIdx,
        primaryRouteNumber: anchor.routeNumber,
        boardingStop: anchor.originStop,
        dropStop: anchor.dropStop,
        walkToBoardKm: Math.round(anchor.walkToBoardKm * 100) / 100,
        walkFromDropKm: Math.round(anchor.walkFromDropKm * 100) / 100,
        hops: anchor.hops,
        segmentKm: Math.round(anchor.segmentKm * 10) / 10,
        rideMin: Math.round(anchor.rideMin),
        combinedDailyTrips,
        waitMin: Math.round(waitMin * 10) / 10,
        fareInr: estimateBusStageFare(anchor.segmentKm),
      };
    }
  }

  return bestCorridor;
}

// ============================================================================
// FAMILY D — 1-TRANSFER (2-BUS) MAJOR HUB MATCHER (FAST INVERTED INDEX)
// ============================================================================

function findBestTwoBusCandidate(
  origin: LatLng,
  destination: LatLng,
  originStops: Array<{ stop: PmpmlStop; distKm: number }>,
  destStops: Array<{ stop: PmpmlStop; distKm: number }>,
  indexes: UniversalTransitIndexes,
  pmpmlIndex: PmpmlGtfsIndex,
  walkSpeedKmh: number,
  walkWeight: number
): ScoredTwoBusCandidate | null {
  if (originStops.length === 0 || destStops.length === 0) return null;

  // Step 1: From origin stops, collect reachable major hub stops on Leg 1
  const leg1ToHub = new Map<
    string,
    {
      routeIdx: number;
      routeNumber: string;
      dailyTrips: number;
      originStop: PmpmlStop;
      originStopIdx: number;
      walkToBoardKm: number;
      hubStop: PmpmlStop;
      hubStopIdx: number;
      hops: number;
      rideMin: number;
      segmentKm: number;
    }
  >();

  const checkedOriginRoutes = new Set<number>();
  for (const os of originStops.slice(0, 14)) {
    const entries = indexes.routesByStopId.get(os.stop.id);
    if (!entries) continue;
    for (const e of entries) {
      if (checkedOriginRoutes.has(e.routeIdx)) continue;
      checkedOriginRoutes.add(e.routeIdx);
      const route = pmpmlIndex.routes[e.routeIdx];
      const maxEnd = Math.min(route.stopIds.length - 1, e.stopIndexInRoute + 28);
      for (let idx = e.stopIndexInRoute + 1; idx <= maxEnd; idx += 1) {
        const sid = route.stopIds[idx];
        if (!indexes.majorHubStopIds.has(sid)) continue;
        const hubStop = pmpmlIndex.stops[sid];
        if (!hubStop) continue;
        const hops = idx - e.stopIndexInRoute;
        const segKm = Math.max(0.5, haversineKmLocal(os.stop, hubStop) * 1.22);
        const rideMin = Math.max(hops * 1.8, (segKm / 16) * 60);
        const prev = leg1ToHub.get(sid);
        if (!prev || rideMin + os.distKm * 20 < prev.rideMin + prev.walkToBoardKm * 20) {
          leg1ToHub.set(sid, {
            routeIdx: e.routeIdx,
            routeNumber: e.routeNumber,
            dailyTrips: e.dailyTrips,
            originStop: os.stop,
            originStopIdx: e.stopIndexInRoute,
            walkToBoardKm: os.distKm,
            hubStop,
            hubStopIdx: idx,
            hops,
            rideMin,
            segmentKm: segKm,
          });
        }
      }
    }
  }

  if (leg1ToHub.size === 0) return null;

  // Step 2: From destination stops, scan backwards to find routes leaving those hubs (or <= 250m)
  const directKm = Math.max(0.5, haversineKmLocal(origin, destination));
  let bestCandidate: ScoredTwoBusCandidate | null = null;
  let bestCost = Infinity;

  const checkedDestRoutes = new Set<number>();
  for (const ds of destStops.slice(0, 14)) {
    const entries = indexes.routesByStopId.get(ds.stop.id);
    if (!entries) continue;
    for (const e of entries) {
      if (checkedDestRoutes.has(e.routeIdx)) continue;
      checkedDestRoutes.add(e.routeIdx);
      const route = pmpmlIndex.routes[e.routeIdx];
      const minStart = Math.max(0, e.stopIndexInRoute - 28);
      for (let idx = minStart; idx < e.stopIndexInRoute; idx += 1) {
        const sid = route.stopIds[idx];
        const l1 = leg1ToHub.get(sid);
        if (!l1 || l1.routeNumber === e.routeNumber) continue;

        const hubStop = l1.hubStop;
        const transferWalkKm = haversineKmLocal(l1.hubStop, pmpmlIndex.stops[sid] ?? hubStop);
        if (transferWalkKm > MAX_TRANSFER_WALK_KM) continue;

        const hops2 = e.stopIndexInRoute - idx;
        const segKm2 = Math.max(0.5, haversineKmLocal(hubStop, ds.stop) * 1.22);
        const rideMin2 = Math.max(hops2 * 1.8, (segKm2 / 16) * 60);
        const detourRatio = (l1.segmentKm + segKm2) / directKm;
        if (detourRatio > 2.2) continue;

        const totalWalkKm = l1.walkToBoardKm + transferWalkKm + ds.distKm;
        const totalWalkMin = (totalWalkKm * 1.15 / walkSpeedKmh) * 60;
        const wait1 = computeWaitMinutesFromDailyTrips(l1.dailyTrips);
        const wait2 = computeWaitMinutesFromDailyTrips(e.dailyTrips);
        const detourPenaltyMin = detourRatio > 1.4 ? (detourRatio - 1.4) * 25 : 0;

        const cost =
          totalWalkMin * walkWeight +
          (wait1 + wait2) * 1.6 +
          (l1.rideMin + rideMin2) * 1.0 +
          BUS_TRANSFER_PENALTY_MIN +
          7.0 +
          detourPenaltyMin;

        if (cost < bestCost) {
          bestCost = cost;
          const fare1 = estimateBusStageFare(l1.segmentKm);
          const fare2 = estimateBusStageFare(segKm2);
          bestCandidate = {
            family: 'two_bus_transfer',
            leg1: {
              routeNumbers: [l1.routeNumber],
              primaryRouteIdx: l1.routeIdx,
              primaryRouteNumber: l1.routeNumber,
              boardingStop: l1.originStop,
              dropStop: l1.hubStop,
              walkToBoardKm: Math.round(l1.walkToBoardKm * 100) / 100,
              walkFromDropKm: 0,
              hops: l1.hops,
              segmentKm: Math.round(l1.segmentKm * 10) / 10,
              rideMin: Math.round(l1.rideMin),
              combinedDailyTrips: l1.dailyTrips,
              waitMin: Math.round(wait1 * 10) / 10,
              fareInr: fare1,
            },
            leg2: {
              routeNumbers: [e.routeNumber],
              primaryRouteIdx: e.routeIdx,
              primaryRouteNumber: e.routeNumber,
              boardingStop: hubStop,
              dropStop: ds.stop,
              walkToBoardKm: Math.round(transferWalkKm * 100) / 100,
              walkFromDropKm: Math.round(ds.distKm * 100) / 100,
              hops: hops2,
              segmentKm: Math.round(segKm2 * 10) / 10,
              rideMin: Math.round(rideMin2),
              combinedDailyTrips: e.dailyTrips,
              waitMin: Math.round(wait2 * 10) / 10,
              fareInr: fare2,
            },
            transferStopName: hubStop.name,
            transferWalkKm: Math.round(transferWalkKm * 100) / 100,
            totalWalkKm: Math.round(totalWalkKm * 100) / 100,
            totalDurationMin: Math.round(totalWalkMin + wait1 + l1.rideMin + BUS_TRANSFER_PENALTY_MIN + rideMin2),
            totalFareInr: fare1 + fare2,
            detourRatio: Math.round(detourRatio * 100) / 100,
            maxBusHops: Math.max(l1.hops, hops2),
            generalizedCostMin: Math.round(cost * 10) / 10,
          };
        }
      }
    }
  }

  return bestCandidate;
}

// ============================================================================
// FAMILY C — TOP-K REACHABLE METRO PAIRS + PASS-THROUGH DOMINANCE + BACKTRACK
// ============================================================================

function selectReachableMetroCandidates(
  anchor: LatLng,
  otherAnchor: LatLng,
  role: 'boarding' | 'alighting',
  anchorStops: Array<{ stop: PmpmlStop; distKm: number }>,
  indexes: UniversalTransitIndexes,
  pmpmlIndex: PmpmlGtfsIndex,
  maxCandidates: number
): MetroStation[] {
  // 1. Always include 3 nearest open stations within 6 km
  const byDist = indexes.openStations
    .map((st) => ({ st, distKm: haversineKmLocal(anchor, st) }))
    .filter((x) => x.distKm <= 8.0)
    .sort((a, b) => a.distKm - b.distKm);

  const chosen = new Map<string, { st: MetroStation; priority: number }>();
  for (const item of byDist.filter((x) => x.distKm <= 6.0).slice(0, 3)) {
    const cos = computeDirectionalCosine(anchor, otherAnchor, item.st);
    const dirPenalty = cos < 0.5 ? (0.5 - Math.max(-0.6, cos)) * 2.4 : 0;
    chosen.set(item.st.id, { st: item.st, priority: item.distKm + dirPenalty });
  }

  // 2. Also include open stations within 8 km directly reachable by a directed PMPML bus,
  //    prioritizing forward-aligned stations served by high-frequency multi-route bus corridors
  //    (Google Maps transit hub principle — works universally across all corridors).
  const anchorRoutePositions = new Map<number, number[]>();
  for (const s of anchorStops.slice(0, 18)) {
    const entries = indexes.routesByStopId.get(s.stop.id);
    if (!entries) continue;
    for (const e of entries) {
      const list = anchorRoutePositions.get(e.routeIdx) ?? [];
      list.push(e.stopIndexInRoute);
      anchorRoutePositions.set(e.routeIdx, list);
    }
  }

  for (const item of byDist) {
    const stationStops = indexes.stopsNearStation.get(item.st.id) ?? [];
    let bestHops = Infinity;
    const distinctBusRoutes = new Set<string>();
    for (const ss of stationStops) {
      const entries = indexes.routesByStopId.get(ss.stopId);
      if (!entries) continue;
      for (const e of entries) {
        const anchorIdxs = anchorRoutePositions.get(e.routeIdx);
        if (!anchorIdxs) continue;
        for (const aIdx of anchorIdxs) {
          const valid =
            role === 'boarding' ? aIdx < e.stopIndexInRoute : e.stopIndexInRoute < aIdx;
          if (!valid) continue;
          const hops = Math.abs(e.stopIndexInRoute - aIdx);
          if (hops <= 24) {
            distinctBusRoutes.add(e.routeNumber);
            if (hops < bestHops) bestHops = hops;
          }
        }
      }
    }

    if (bestHops < Infinity) {
      const cos = computeDirectionalCosine(anchor, otherAnchor, item.st);
      const forwardPenalty = (1 - Math.max(-0.5, cos)) * 2.2;
      const corridorFreqBonus = Math.min(1.8, Math.log2(1 + distinctBusRoutes.size) * 0.6);
      const busPriority =
        item.distKm * 0.55 + bestHops * 0.12 + forwardPenalty - corridorFreqBonus;
      const existing = chosen.get(item.st.id);
      if (!existing || busPriority < existing.priority) {
        chosen.set(item.st.id, { st: item.st, priority: busPriority });
      }
    }
  }

  return [...chosen.values()]
    .sort((a, b) => a.priority - b.priority)
    .slice(0, maxCandidates)
    .map((x) => x.st);
}

/**
 * Pass-Through Station Dominance Guard:
 * Returns false if the bus from startIdx -> endIdx passes within 500m of another
 * open Metro station `Smid` that is strictly fewer Metro stops from the other end.
 */
function passesThroughDominantStation(
  route: PmpmlRouteRecord,
  startIdx: number,
  endIdx: number,
  currentStation: MetroStation,
  otherEndStationId: string,
  currentMetroStops: number,
  direction: 'first_mile' | 'last_mile',
  indexes: UniversalTransitIndexes,
  pmpmlIndex: PmpmlGtfsIndex
): boolean {
  for (let i = startIdx + 1; i < endIdx; i += 1) {
    const stop = pmpmlIndex.stops[route.stopIds[i]];
    if (!stop) continue;
    for (const midSt of indexes.openStations) {
      if (midSt.id === currentStation.id || midSt.id === otherEndStationId) continue;
      if (haversineKmLocal(stop, midSt) > PASS_THROUGH_STATION_RADIUS_KM) continue;

      const midPath =
        direction === 'first_mile'
          ? findShortestMetroPath(indexes.metroGraph, midSt.id, otherEndStationId)
          : findShortestMetroPath(indexes.metroGraph, otherEndStationId, midSt.id);
      if (midPath && midPath.stopsCount < currentMetroStops) {
        return true; // Dominated!
      }
    }
  }
  return false;
}

function computeLiveAlertPenalty(
  alerts: LiveExitAlert[],
  stationId: string,
  legMode: 'walk' | 'bus' | 'auto_gap',
  extraHelp: boolean
): number {
  let penalty = 0;
  for (const alert of alerts) {
    if (alert.stationId !== stationId) continue;
    const type = (alert.problemType || alert.type || '').toUpperCase();
    if (type === 'BUS_LATE' && legMode === 'bus') penalty += 8;
    if (type === 'NO_AUTOS' && legMode === 'auto_gap') penalty += 8;
    if (type === 'LIFT_BROKEN' && extraHelp) penalty += 8;
  }
  return penalty;
}

// ============================================================================
// MAIN UNIVERSAL SCORING ENTRY POINT (< 15 MS TYPICAL)
// ============================================================================

export function scoreUniversalMultimodalCandidates(params: {
  origin: LatLng;
  destination: LatLng;
  stations: MetroStation[];
  pmpmlIndex: PmpmlGtfsIndex;
  activeAlerts?: LiveExitAlert[];
  extraHelp?: boolean;
  isNightWindow?: boolean;
}): UniversalScoringResult {
  const t0 = performance.now();
  const {
    origin,
    destination,
    stations,
    pmpmlIndex,
    activeAlerts = [],
    extraHelp = false,
    isNightWindow = false,
  } = params;

  const indexes = getUniversalTransitIndexes(stations, pmpmlIndex);
  const directKm = haversineKmLocal(origin, destination);
  const walkSpeedKmh = extraHelp ? 3.5 : 4.5;
  const walkWeight = extraHelp ? 3.2 : 2.2;

  // Query nearby stops for O and D (widen automatically if empty)
  let originStops = queryNearbyStopsFromGrid(indexes.stopsByGridCell, origin, 0.7);
  if (originStops.length === 0) {
    originStops = queryNearbyStopsFromGrid(indexes.stopsByGridCell, origin, 1.0);
  }
  let destStops = queryNearbyStopsFromGrid(indexes.stopsByGridCell, destination, 0.8);
  if (destStops.length === 0) {
    destStops = queryNearbyStopsFromGrid(indexes.stopsByGridCell, destination, 1.2);
  }

  // Family A — Direct Walk
  const maxDirectWalkKm = extraHelp ? 0.8 : 1.2;
  let walkCandidate: ScoredWalkCandidate | null = null;
  if (directKm <= maxDirectWalkKm) {
    const walkKm = Math.round(directKm * 1.15 * 100) / 100;
    const walkMin = Math.max(1, Math.round((walkKm / walkSpeedKmh) * 60));
    walkCandidate = {
      family: 'direct_walk',
      totalWalkKm: walkKm,
      totalDurationMin: walkMin,
      totalFareInr: 0,
      generalizedCostMin: Math.round(walkMin * walkWeight * 10) / 10,
    };
  }

  // Family B — Direct PMPML Bus (Corridor Frequency Aggregation + Hop-Based Ride Time)
  const directCorridor = findDirectedBusCorridor(originStops, destStops, indexes, pmpmlIndex, {
    walkSpeedKmh,
    walkWeight,
  });
  let bestDirectBus: ScoredDirectBusCandidate | null = null;
  if (directCorridor) {
    const totalWalkKm =
      Math.round((directCorridor.walkToBoardKm + directCorridor.walkFromDropKm) * 100) / 100;
    const totalWalkMin = (totalWalkKm * 1.15 / walkSpeedKmh) * 60;
    const detourRatio = Math.round((directCorridor.segmentKm / Math.max(0.5, directKm)) * 100) / 100;
    const detourPenaltyMin = detourRatio > 1.4 ? (detourRatio - 1.4) * 25 : 0;
    const generalizedCostMin =
      totalWalkMin * walkWeight +
      directCorridor.waitMin * 1.6 +
      directCorridor.rideMin * 1.0 +
      detourPenaltyMin;

    bestDirectBus = {
      family: 'direct_bus',
      corridor: directCorridor,
      totalWalkKm,
      totalDurationMin: Math.max(
        5,
        Math.round(totalWalkMin + directCorridor.waitMin + directCorridor.rideMin)
      ),
      totalFareInr: directCorridor.fareInr,
      detourRatio,
      detourPenaltyMin: Math.round(detourPenaltyMin * 10) / 10,
      maxBusHops: directCorridor.hops,
      generalizedCostMin: Math.round(generalizedCostMin * 10) / 10,
    };
  }

  // Family C — Multimodal Metro + Bus/Walk (Top-K Reachable Pairs)
  let bestPureTransitMetroPair: ScoredMetroPairCandidate | null = null;
  let bestAnyMetroPair: ScoredMetroPairCandidate | null = null;
  if (directKm > 1.2) {
    const boardingCandidates = selectReachableMetroCandidates(
      origin,
      destination,
      'boarding',
      originStops,
      indexes,
      pmpmlIndex,
      MAX_BOARDING_CANDIDATES
    );
    const alightingCandidates = selectReachableMetroCandidates(
      destination,
      origin,
      'alighting',
      destStops,
      indexes,
      pmpmlIndex,
      MAX_ALIGHTING_CANDIDATES
    );

    const maxWalkLegKm = extraHelp ? 0.9 : 1.5;

    for (const sb of boardingCandidates) {
      const sbStops = (indexes.stopsNearStation.get(sb.id) ?? [])
        .map((x) => {
          const stop = pmpmlIndex.stops[x.stopId];
          return stop ? { stop, distKm: x.distKm } : null;
        })
        .filter((x): x is { stop: PmpmlStop; distKm: number } => Boolean(x));

      const distOSb = haversineKmLocal(origin, sb);
      const cosOrigin = computeDirectionalCosine(origin, destination, sb);
      // Penalize both strict backtracking (cos < -0.15) and off-axis lateral detours (cos < 0.55)
      // so forward stations along the travel vector beat sideways/backward closer stations.
      const originBacktrackPenalty =
        cosOrigin < -0.15 && distOSb > 0.45
          ? 14 + distOSb * 7
          : cosOrigin < 0.55 && distOSb > 0.65
            ? (0.55 - cosOrigin) * distOSb * 7
            : 0;

      for (const sa of alightingCandidates) {
        if (sb.id === sa.id) continue;
        const metroPath = findShortestMetroPath(indexes.metroGraph, sb.id, sa.id);
        if (!metroPath) continue;

        const saStops = (indexes.stopsNearStation.get(sa.id) ?? [])
          .map((x) => {
            const stop = pmpmlIndex.stops[x.stopId];
            return stop ? { stop, distKm: x.distKm } : null;
          })
          .filter((x): x is { stop: PmpmlStop; distKm: number } => Boolean(x));

        const distSaD = haversineKmLocal(sa, destination);
        const distSbSa = haversineKmLocal(sb, sa);

        // First mile evaluation (Walk vs Bus with Pass-Through Dominance Guard vs Auto Gap)
        const fmBus =
          distOSb > 0.35
            ? findDirectedBusCorridor(originStops, sbStops, indexes, pmpmlIndex, {
                walkSpeedKmh,
                walkWeight,
                passThroughFilter: (routeIdx, startIdx, endIdx) =>
                  !passesThroughDominantStation(
                    pmpmlIndex.routes[routeIdx],
                    startIdx,
                    endIdx,
                    sb,
                    sa.id,
                    metroPath.stopsCount,
                    'first_mile',
                    indexes,
                    pmpmlIndex
                  ),
              })
            : null;

        let firstMileMode: 'walk' | 'bus' | 'auto_gap';
        let firstMileWalkKm: number;
        let firstMileRideMin: number;
        let firstMileWaitMin: number;
        let firstMileFareInr: number;
        let unservedFirstMileGap = false;

        const fmWalkCost = ((distOSb * 1.15) / walkSpeedKmh) * 60 * walkWeight;
        const fmBusCost = fmBus
          ? (((fmBus.walkToBoardKm + fmBus.walkFromDropKm) * 1.15) / walkSpeedKmh) * 60 * walkWeight +
            fmBus.waitMin * 1.6 +
            fmBus.rideMin +
            3.5
          : Infinity;

        if (distOSb <= 0.35 || (distOSb <= maxWalkLegKm && fmWalkCost <= fmBusCost)) {
          firstMileMode = 'walk';
          firstMileWalkKm = Math.round(distOSb * 1.15 * 100) / 100;
          firstMileRideMin = 0;
          firstMileWaitMin = 0;
          firstMileFareInr = 0;
        } else if (fmBus) {
          firstMileMode = 'bus';
          firstMileWalkKm = Math.round((fmBus.walkToBoardKm + fmBus.walkFromDropKm) * 100) / 100;
          firstMileRideMin = fmBus.rideMin;
          firstMileWaitMin = fmBus.waitMin;
          firstMileFareInr = fmBus.fareInr;
        } else {
          firstMileMode = 'auto_gap';
          firstMileWalkKm = Math.round(distOSb * 1.15 * 100) / 100;
          firstMileRideMin = Math.max(4, Math.round((distOSb * 1.25 / 20) * 60));
          firstMileWaitMin = 6;
          firstMileFareInr = computeRtaAutoFareQuick(distOSb * 1.25, isNightWindow);
          unservedFirstMileGap = distOSb > 1.2;
        }

        // Last mile evaluation (Walk vs Bus with Pass-Through Dominance Guard vs Auto Gap)
        const lmBus =
          distSaD > 0.35
            ? findDirectedBusCorridor(saStops, destStops, indexes, pmpmlIndex, {
                walkSpeedKmh,
                walkWeight,
                passThroughFilter: (routeIdx, startIdx, endIdx) =>
                  !passesThroughDominantStation(
                    pmpmlIndex.routes[routeIdx],
                    startIdx,
                    endIdx,
                    sa,
                    sb.id,
                    metroPath.stopsCount,
                    'last_mile',
                    indexes,
                    pmpmlIndex
                  ),
              })
            : null;

        let lastMileMode: 'walk' | 'bus' | 'auto_gap';
        let lastMileWalkKm: number;
        let lastMileRideMin: number;
        let lastMileWaitMin: number;
        let lastMileFareInr: number;
        let unservedLastMileGap = false;

        const lmWalkCost = ((distSaD * 1.15) / walkSpeedKmh) * 60 * walkWeight;
        const lmBusCost = lmBus
          ? (((lmBus.walkToBoardKm + lmBus.walkFromDropKm) * 1.15) / walkSpeedKmh) * 60 * walkWeight +
            lmBus.waitMin * 1.6 +
            lmBus.rideMin +
            3.5
          : Infinity;

        if (distSaD <= 0.35 || (distSaD <= maxWalkLegKm && lmWalkCost <= lmBusCost)) {
          lastMileMode = 'walk';
          lastMileWalkKm = Math.round(distSaD * 1.15 * 100) / 100;
          lastMileRideMin = 0;
          lastMileWaitMin = 0;
          lastMileFareInr = 0;
        } else if (lmBus) {
          lastMileMode = 'bus';
          lastMileWalkKm = Math.round((lmBus.walkToBoardKm + lmBus.walkFromDropKm) * 100) / 100;
          lastMileRideMin = lmBus.rideMin;
          lastMileWaitMin = lmBus.waitMin;
          lastMileFareInr = lmBus.fareInr;
        } else {
          lastMileMode = 'auto_gap';
          lastMileWalkKm = Math.round(distSaD * 1.15 * 100) / 100;
          lastMileRideMin = Math.max(4, Math.round((distSaD * 1.25 / 20) * 60));
          lastMileWaitMin = 6;
          lastMileFareInr = computeRtaAutoFareQuick(distSaD * 1.25, isNightWindow);
          unservedLastMileGap = distSaD > 1.2;
        }

        // Detour, Overshoot & Backtracking Penalties
        const detourRatio = (distOSb + distSbSa + distSaD) / Math.max(0.5, directKm);
        const detourPenaltyMin = detourRatio > 1.35 ? (detourRatio - 1.35) * 26 : 0;

        // Universal Metro-direction alignment: the Metro leg (sb -> sa) must move forward along (origin -> destination).
        // Prevents overshooting the destination by bus just to ride Metro backward 1+ stops.
        const odLat = destination.lat - origin.lat;
        const odLng =
          (destination.lng - origin.lng) * Math.cos(((origin.lat + destination.lat) / 2) * (Math.PI / 180));
        const msLat = sa.lat - sb.lat;
        const msLng = (sa.lng - sb.lng) * Math.cos(((sb.lat + sa.lat) / 2) * (Math.PI / 180));
        const odMag = Math.hypot(odLat, odLng);
        const msMag = Math.hypot(msLat, msLng);
        const metroForwardCos =
          odMag > 1e-6 && msMag > 1e-6 ? (odLat * msLat + odLng * msLng) / (odMag * msMag) : 1;
        const metroDirectionPenalty =
          metroForwardCos < 0
            ? 28 + Math.abs(metroForwardCos) * 24
            : metroForwardCos < 0.25
              ? (0.25 - metroForwardCos) * 22
              : 0;
        const boardingOvershootPenalty =
          distOSb > directKm + 0.15 ? (distOSb - directKm) * 22 : 0;

        const cosDest = computeDirectionalCosine(destination, origin, sa);
        const destBacktrackPenalty =
          cosDest < -0.15 && distSaD > 0.45
            ? 14 + distSaD * 7
            : cosDest < 0.55 && distSaD > 0.65
              ? (0.55 - cosDest) * distSaD * 7
              : 0;
        const backtrackPenaltyMin =
          originBacktrackPenalty +
          destBacktrackPenalty +
          metroDirectionPenalty +
          boardingOvershootPenalty;

        const liveAlertPenaltyMin =
          computeLiveAlertPenalty(activeAlerts, sb.id, firstMileMode, extraHelp) +
          computeLiveAlertPenalty(activeAlerts, sa.id, lastMileMode, extraHelp);

        // Switching from Auto-Rickshaw to Metro is a real mode transfer too
        const transferCount =
          (firstMileMode === 'bus' || firstMileMode === 'auto_gap' ? 1 : 0) +
          (lastMileMode === 'bus' || lastMileMode === 'auto_gap' ? 1 : 0) +
          (metroPath.requiresInterchange ? 1 : 0);

        const totalWalkKm =
          Math.round(
            ((firstMileMode === 'auto_gap' ? 0.15 : firstMileWalkKm) +
              (lastMileMode === 'auto_gap' ? 0.15 : lastMileWalkKm)) *
              100
          ) / 100;
        const totalWalkMin = (totalWalkKm / walkSpeedKmh) * 60;
        const metroWaitMin = 5;
        const totalWaitMin = firstMileWaitMin + metroWaitMin + lastMileWaitMin;
        const totalBusRideMin =
          (firstMileMode === 'bus' ? firstMileRideMin : 0) +
          (lastMileMode === 'bus' ? lastMileRideMin : 0);
        const autoLegRideMin =
          (firstMileMode === 'auto_gap' ? firstMileRideMin : 0) +
          (lastMileMode === 'auto_gap' ? lastMileRideMin : 0);
        // Strong realistic penalty on unserved auto-gap legs (extra fare + hailing + unserved corridor)
        // so genuinely bus/walk-connected forward Metro stations always beat unserved closer stations.
        const autoGapPenalty =
          (firstMileMode === 'auto_gap' ? 16 + Math.round(firstMileFareInr / 8) : 0) +
          (lastMileMode === 'auto_gap' ? 16 + Math.round(lastMileFareInr / 8) : 0) +
          (unservedFirstMileGap ? 10 : 0) +
          (unservedLastMileGap ? 10 : 0);

        const generalizedCostMin =
          totalWalkMin * walkWeight +
          totalWaitMin * 1.6 +
          (totalBusRideMin + autoLegRideMin) * 1.0 +
          metroPath.rideMin * 0.9 +
          transferCount * 7.0 +
          detourPenaltyMin +
          backtrackPenaltyMin +
          liveAlertPenaltyMin +
          autoGapPenalty;

        const metroFare = estimateMetroFareFromStops(metroPath.stopsCount);
        const totalDurationMin = Math.max(
          8,
          Math.round(totalWalkMin + totalWaitMin + totalBusRideMin + autoLegRideMin + metroPath.rideMin)
        );

        const candidate: ScoredMetroPairCandidate = {
          family: 'metro_multimodal',
          boardingStation: sb,
          alightingStation: sa,
          metroPath,
          firstMileMode,
          firstMileBus: firstMileMode === 'bus' ? fmBus : null,
          firstMileDistKm: Math.round(distOSb * 100) / 100,
          firstMileWalkKm,
          firstMileRideMin,
          firstMileWaitMin,
          lastMileMode,
          lastMileBus: lastMileMode === 'bus' ? lmBus : null,
          lastMileDistKm: Math.round(distSaD * 100) / 100,
          lastMileWalkKm,
          lastMileRideMin,
          lastMileWaitMin,
          totalWalkKm,
          totalDurationMin,
          totalFareInr: firstMileFareInr + metroFare + lastMileFareInr,
          transferCount,
          maxBusHops: Math.max(fmBus?.hops ?? 0, lmBus?.hops ?? 0),
          detourRatio: Math.round(detourRatio * 100) / 100,
          detourPenaltyMin: Math.round(detourPenaltyMin * 10) / 10,
          backtrackPenaltyMin: Math.round(backtrackPenaltyMin * 10) / 10,
          liveAlertPenaltyMin,
          unservedFirstMileGap,
          unservedLastMileGap,
          generalizedCostMin: Math.round(generalizedCostMin * 10) / 10,
        };

        if (!bestAnyMetroPair || candidate.generalizedCostMin < bestAnyMetroPair.generalizedCostMin) {
          bestAnyMetroPair = candidate;
        }
        const isPureTransit = firstMileMode !== 'auto_gap' && lastMileMode !== 'auto_gap';
        if (
          isPureTransit &&
          (!bestPureTransitMetroPair ||
            candidate.generalizedCostMin < bestPureTransitMetroPair.generalizedCostMin)
        ) {
          bestPureTransitMetroPair = candidate;
        }
      }
    }
  }

  // Google Maps Pure-Transit Priority: prefer a genuinely walk/bus-connected Metro pair
  // over an unserved auto-gap pair unless the pure-transit option is an extreme detour (> +22 generalized min).
  const bestMetroPair: ScoredMetroPairCandidate | null =
    bestPureTransitMetroPair &&
    (!bestAnyMetroPair ||
      bestPureTransitMetroPair.generalizedCostMin <= bestAnyMetroPair.generalizedCostMin + 22)
      ? bestPureTransitMetroPair
      : bestAnyMetroPair;

  // Family D — 1-Transfer (2-Bus) Local GTFS Route
  const bestTwoBus = findBestTwoBusCandidate(
    origin,
    destination,
    originStops,
    destStops,
    indexes,
    pmpmlIndex,
    walkSpeedKmh,
    walkWeight
  );

  // Family E — Verified Pune RTA Auto-Rickshaw Reference
  const autoDistKm = Math.max(0.5, Math.round(directKm * 1.25 * 10) / 10);
  const autoDurationMin = Math.max(5, Math.round((autoDistKm / 20) * 60));
  const autoFareInr = computeRtaAutoFareQuick(autoDistKm, isNightWindow);
  const autoCandidate: ScoredAutoCandidate = {
    family: 'direct_auto',
    distanceKm: autoDistKm,
    totalDurationMin: autoDurationMin,
    totalFareInr: autoFareInr,
    // Keep auto competitive for short/unserved gaps while letting good public transit win
    generalizedCostMin: Math.round((autoDurationMin + 8 + autoFareInr * 0.12) * 10) / 10,
  };

  // Pick winning local transit candidate (B vs C vs D)
  const transitCandidates: Array<
    ScoredDirectBusCandidate | ScoredMetroPairCandidate | ScoredTwoBusCandidate
  > = [];
  if (bestDirectBus) transitCandidates.push(bestDirectBus);
  if (bestMetroPair) transitCandidates.push(bestMetroPair);
  if (bestTwoBus) transitCandidates.push(bestTwoBus);
  transitCandidates.sort((a, b) => a.generalizedCostMin - b.generalizedCostMin);
  const bestLocalTransit = transitCandidates[0] ?? null;

  const allCandidates: WinningLocalCandidate[] = [autoCandidate];
  if (walkCandidate) allCandidates.push(walkCandidate);
  allCandidates.push(...transitCandidates);
  allCandidates.sort((a, b) => a.generalizedCostMin - b.generalizedCostMin);

  const winner = allCandidates[0];

  return {
    walkCandidate,
    bestDirectBus,
    bestMetroPair,
    bestTwoBus,
    autoCandidate,
    bestLocalTransit,
    winner,
    scoringElapsedMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}

function computeRtaAutoFareQuick(distanceKm: number, isNightWindow: boolean): number {
  const extraKm = Math.max(0, distanceKm - 1.5);
  const dayFare = Math.round(30 + extraKm * 20);
  return isNightWindow ? Math.round(dayFare * 1.25) : dayFare;
}

// ============================================================================
// 4-CONDITION DETERMINISTIC ROUTE QUALITY GATE + "MUST BEAT LOCAL" COMPARISON
// ============================================================================

export function evaluateUniversalRouteQualityGate(params: {
  scoring: UniversalScoringResult;
  extraHelp?: boolean;
  directWalkKm: number;
  actualBestLocalWalkKm?: number;
  actualBestLocalDurationMin?: number;
  actualHasViableTransitWithin1_2Km?: boolean;
  actualUnservedFirstMileGap?: boolean;
  actualUnservedLastMileGap?: boolean;
}): LocalQualityGateResult {
  const {
    scoring,
    extraHelp = false,
    directWalkKm,
    actualBestLocalWalkKm,
    actualBestLocalDurationMin,
    actualHasViableTransitWithin1_2Km,
    actualUnservedFirstMileGap,
    actualUnservedLastMileGap,
  } = params;

  const walkThresholdKm = extraHelp ? 0.9 : 1.5;

  // If destination is easily walkable directly, never call Google Transit
  if (directWalkKm <= 0.35 || (scoring.winner.family === 'direct_walk' && directWalkKm <= walkThresholdKm)) {
    return {
      shouldTriggerGoogleTransit: false,
      reasons: [],
      localBestTotalWalkKm: directWalkKm,
      localBestDurationMin: scoring.walkCandidate?.totalDurationMin ?? Math.max(2, Math.round((directWalkKm / 4.5) * 60)),
      winningDetourRatio: 1,
      winningMaxBusHops: 0,
    };
  }

  const bestTransit = scoring.bestLocalTransit;
  const localBestTotalWalkKm =
    actualBestLocalWalkKm ?? bestTransit?.totalWalkKm ?? directWalkKm;
  const localBestDurationMin =
    actualBestLocalDurationMin ?? bestTransit?.totalDurationMin ?? scoring.autoCandidate.totalDurationMin;

  const winningDetourRatio = bestTransit?.detourRatio ?? 1;
  const winningMaxBusHops = bestTransit?.maxBusHops ?? 0;

  // Check if any local transit option lands within 1.2 km of destination
  const hasViableLocalTransit =
    actualHasViableTransitWithin1_2Km ??
    Boolean(
      (scoring.bestDirectBus && scoring.bestDirectBus.corridor.walkFromDropKm <= 1.2) ||
        (scoring.bestTwoBus && scoring.bestTwoBus.leg2.walkFromDropKm <= 1.2) ||
        (scoring.bestMetroPair &&
          (scoring.bestMetroPair.lastMileMode === 'walk'
            ? scoring.bestMetroPair.lastMileDistKm <= 1.2
            : scoring.bestMetroPair.lastMileBus
              ? scoring.bestMetroPair.lastMileBus.walkFromDropKm <= 1.2
              : false))
    );

  const reasons: LocalQualityGateResult['reasons'] = [];

  // Condition 1: Total local walk exceeds threshold (1.5 km, or 0.9 km in Extra Help)
  if (localBestTotalWalkKm > walkThresholdKm) {
    reasons.push('total_walk_exceeds_threshold');
  }

  // Condition 2: Zero viable local transit options within 1.2 km of destination
  if (!hasViableLocalTransit) {
    reasons.push('zero_viable_local_transit');
  }

  // Condition 3: Winning local transit plan has severe detour (> 1.55) or excessive hops (> 25)
  if (bestTransit && (winningDetourRatio > 1.55 || winningMaxBusHops > 25)) {
    reasons.push('severe_detour_or_hops');
  }

  // Condition 4: FirstMile or LastMile is an unserved transit gap (0 buses & > 1.2 km) on winning Metro plan
  const metroUnservedGap =
    bestTransit?.family === 'metro_multimodal' &&
    Boolean(
      actualUnservedFirstMileGap ??
        bestTransit.unservedFirstMileGap ??
        false
    ) ||
    (bestTransit?.family === 'metro_multimodal' &&
      Boolean(actualUnservedLastMileGap ?? bestTransit.unservedLastMileGap ?? false));

  if (metroUnservedGap) {
    reasons.push('unserved_first_or_last_mile_gap');
  }

  return {
    shouldTriggerGoogleTransit: reasons.length > 0,
    reasons,
    localBestTotalWalkKm: Math.round(localBestTotalWalkKm * 100) / 100,
    localBestDurationMin,
    winningDetourRatio,
    winningMaxBusHops,
  };
}

/**
 * Strict "Must Beat Local" Comparison:
 * Only accept Google's transit leg if it actually reduces total walking by >= 0.3 km
 * OR cuts total travel time by >= 15% compared to GharTak's winning local plan.
 */
export function shouldAcceptGoogleTransitVsLocal(params: {
  googleTotalWalkKm: number;
  googleDurationMin?: number;
  localBestTotalWalkKm: number;
  localBestDurationMin?: number;
}): boolean {
  const reducesWalkEnough = params.googleTotalWalkKm <= params.localBestTotalWalkKm - 0.3;
  const cutsTimeEnough =
    typeof params.googleDurationMin === 'number' &&
    typeof params.localBestDurationMin === 'number' &&
    params.localBestDurationMin > 0 &&
    params.googleDurationMin <= params.localBestDurationMin * 0.85 &&
    params.googleTotalWalkKm <= params.localBestTotalWalkKm;
  return reducesWalkEnough || cutsTimeEnough;
}
