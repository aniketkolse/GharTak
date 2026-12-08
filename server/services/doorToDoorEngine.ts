import fs from 'node:fs';
import path from 'node:path';
import {
  calculatePmpmlStageFare,
  ensureFreshLiveFeedForPlanner,
  getLiveBusScheduleForCandidates,
  type BusLegLiveSchedule,
  type LiveBusCandidateQuery,
} from './pmpmlLive';
import { findAlias } from './geo';
import {
  BoundedTtlCache,
  consumeGoogleFreeTierSlot,
  haltGoogleFreeTierBucket,
} from './freeTierGuard';
import {
  GOOGLE_ROUTES_ESSENTIALS_FIELD_MASK,
  buildGoogleMapsTransitDeepLink,
  buildGoogleTransitCoalesceKey,
  coalesceInFlightGoogleTransit,
  consumeGoogleRoutesTransitQuota,
  tripGoogleRoutesCircuitBreaker,
} from './googleQuotaGuard';
import {
  evaluateUniversalRouteQualityGate,
  scoreUniversalMultimodalCandidates,
  shouldAcceptGoogleTransitVsLocal,
  type UniversalScoringResult,
} from './universalRouter';
import {
  buildDistrictCourtInterchangeGuide,
  getStationArchitecture,
  resolvePlatformForLeg,
  type InterchangeTransferGuide,
  type PlatformDirectionSpec,
} from '../data/stationArchitecture';
import {
  loadGtfsBusData,
  loadGtfsMetroData,
  loadGtfsStationLinks,
} from './gtfsData';
import { walkRoute } from './walkingNetwork';
import {
  planJourneys,
  type Journey,
  type PlanPreferences,
} from './journeyPlanner';

// ============================================================================
// TYPES & CONTRACTS (STRICT TYPESCRIPT — ZERO `any`)
// ============================================================================

export interface LatLng {
  lat: number;
  lng: number;
}

export type MetroLineId = 'pink' | 'purple' | 'aqua';

export interface StationExit {
  id: string;
  label: string; // e.g., "Exit 1" or "Gate A"
  side: string; // e.g., "PMPML Feeder Bus & Auto Stand Side"
  lat: number;
  lng: number;
  hasLift: boolean;
  hasAutoStand: boolean;
  hasPmpmlStop: boolean;
  connectsTo?: string[];
}

export interface MetroStation {
  id: string; // e.g., "wakad-chowk"
  code?: string; // e.g., "PMR-09"
  name: string;
  line: MetroLineId;
  sequence: number;
  lat: number;
  lng: number;
  status: 'open' | 'closed';
  redirectStationId?: string;
  firstTrain?: string;
  lastTrainToEnd?: string;
  lastTrainToStart?: string;
  isInterchange?: boolean;
  interchangeNote?: string;
  singleStaircaseWarning?: boolean;
  aliases?: string[];
  exits?: StationExit[];
}

export interface PmpmlStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface PmpmlRouteRecord {
  routeId?: string;
  routeNumber: string;
  routeName: string;
  isMetroFeeder?: boolean;
  frequencyText?: string;
  dailyTrips?: number;
  stopIds: string[];
  shape?: [number, number][];
}

export interface PmpmlGtfsIndex {
  stops: Record<string, PmpmlStop>;
  routes: PmpmlRouteRecord[];
}

export interface BundledFeederRecord {
  routeNumber: string;
  origin: string;
  destination: string;
  connectedStationIds: string[];
  boardingPoint: string;
  frequency: string;
}

export interface LiveExitAlert {
  stationId: string;
  station?: string;
  stationName?: string;
  exit?: string;
  type?: string;
  problemType?: string;
  text?: string;
  summary?: string;
  confirmations?: number;
  minutesAgo?: number;
}

export interface AutoFareBreakdown {
  distanceKm: number;
  durationMin: number;
  baseFareInr: number;
  extraDistanceKm: number;
  extraFareInr: number;
  dayFareInr: number;
  isNightWindow: boolean;
  nightSurchargeInr: number;
  luggageFeeInr: number;
  finalFareInr: number;
  approxMinInr: number;
  approxMaxInr: number;
  breakdownText: string;
  nightRuleNote: string;
  distanceSource: 'google_routes' | 'osrm' | 'estimated_haversine';
  routeGeometry?: [number, number][];
}

export type TopRouteMode = 'metro' | 'direct_bus' | 'auto_walk';

export interface WalkLegDetail {
  distanceKm: number;
  distanceMeters: number;
  durationMin: number;
  walkOnly: boolean;
  guidanceNote?: string;
  routeGeometry?: [number, number][];
  source?: 'osrm' | 'google_routes' | 'estimated';
}

export interface PmpmlBusMatch {
  routeNumber: string;
  allRouteNumbers?: string[];
  routeName: string;
  isAc?: boolean;
  isMetroFeeder: boolean;
  boardingStopName: string;
  boardingStopCoords?: LatLng;
  boardingWalkMeters: number;
  boardingWalkGeometry?: [number, number][];
  dropStopName: string;
  dropStopCoords: LatLng;
  stopsCount: number;
  busDistanceKm: number;
  estimatedRideMin?: number;
  estimatedFareInr: number;
  busRouteGeometry?: [number, number][];
  walkToDestinationKm: number;
  walkToDestinationMin: number;
  walkGeometry?: [number, number][];
  frequencyText: string;
  liveSchedule?: BusLegLiveSchedule;
  timingRole?: 'immediate' | 'downstream';
  source?: 'pmpml_gtfs' | 'google_transit';
}

export interface DirectBusLeg {
  routeNumber: string;
  allRouteNumbers?: string[];
  routeName: string;
  isAc?: boolean;
  isMetroFeeder: boolean;
  boardingStopName: string;
  boardingStopCoords: LatLng;
  dropStopName: string;
  dropStopCoords: LatLng;
  stopsCount: number;
  busDistanceKm: number;
  estimatedRideMin: number;
  estimatedFareInr: number;
  frequencyText: string;
  routeGeometry?: [number, number][];
  liveSchedule?: BusLegLiveSchedule;
  timingRole?: 'immediate' | 'downstream';
}

export interface DirectBusItinerary {
  kind: 'direct' | 'one_transfer';
  directTier?: 'exact' | 'nearby' | 'outer_corridor';
  headline: string;
  allRouteNumbers?: string[];
  busCount?: number;
  legs: DirectBusLeg[];
  transferStopName?: string;
  transferStopCoords?: LatLng;
  transferWaitMin?: number;
  walkToFirstStopKm: number;
  walkToFirstStopMin: number;
  walkToFirstStopGeometry?: [number, number][];
  walkFromLastStopKm: number;
  walkFromLastStopMin: number;
  walkFromLastStopGeometry?: [number, number][];
  totalFareInr: number;
  totalDurationMin: number;
  totalDistanceKm: number;
  liveSchedule?: BusLegLiveSchedule;
  source: 'pmpml_gtfs' | 'google_transit';
}

export type GoalRouteOptionTag =
  | 'best_overall'
  | 'zero_transfers'
  | 'fastest_metro'
  | 'least_walking'
  | 'direct_auto';

export interface GoalRouteOption {
  id: string;
  tag: GoalRouteOptionTag;
  mode: TopRouteMode;
  subTab?: 'direct' | 'switch';
  metroLines?: MetroLineId[];
  usesBus: boolean;
  usesWalk: boolean;
  usesAuto: boolean;
  totalDurationMin: number;
  totalFareInr: number;
  totalWalkKm: number;
  transfers: number;
  isWinner: boolean;
  isLeastWalking?: boolean;
}

export interface GoogleTransitFallbackStep {
  routeNumber: string;
  routeName: string;
  boardingStopName: string;
  dropStopName: string;
  stopsCount: number;
  estimatedRideMin: number;
}

export interface GoogleTransitFallbackInfo {
  triggered: boolean;
  accepted: boolean;
  throttled?: boolean;
  throttleReason?: 'daily_cap_reached' | 'circuit_open' | 'client_cooldown' | 'client_hourly_cap';
  skipReason?: string;
  qualityGateReasons?: string[];
  googleMapsDeepLink: string;
  card?: {
    kind: 'direct' | 'one_transfer';
    totalDurationMin: number;
    walkToFirstStopKm: number;
    walkFromLastStopKm: number;
    steps: GoogleTransitFallbackStep[];
  };
}

export interface DoorToDoorInput {
  destinationQuery: string;
  destinationCoords?: LatLng | null;
  originText?: string;
  userCoords?: LatLng | null;
  luggageCount?: number;
  currentTimeIST?: Date;
  activeAlerts?: LiveExitAlert[];
  preference?: PlanPreferences['preference'];
  extraHelp?: boolean;
  clientKey?: string;
  googleTransitOptions?: FetchGoogleTransitOptions;
}

export interface TravelModeRecommendation {
  recommendedMode: 'walk' | 'bus' | 'auto' | 'metro';
  headline: string;
  reason: string;
  walkSummary: string;
  busSummary: string;
  autoSummary: string;
  metroSummary?: string;
}

export interface DoorToDoorPlan {
  status: 'ok' | 'needs_origin' | 'destination_not_found' | 'needs_clarification';
  errorMessage?: string;
  origin: {
    label: string;
    coords: LatLng;
    source: 'live_gps' | 'origin_text';
  };
  destination: {
    name: string;
    coords: LatLng;
    source: 'local_cache' | 'google_geocode' | 'photon' | 'nominatim';
  };
  skipMetro: boolean;
  skipMetroReason?: string;
  recommendedTopMode?: TopRouteMode;
  firstMile?: {
    distanceKm: number;
    distanceMeters?: number;
    walkMin: number;
    walkOnly?: boolean;
    estimatedAutoInr: number;
    estimatedAutoApproxMinInr?: number;
    estimatedAutoApproxMaxInr?: number;
    buses: PmpmlBusMatch[];
    transferBuses?: DirectBusItinerary[];
    noDirectBusNote?: string;
    routeGeometry?: [number, number][];
    walkGeometry?: [number, number][];
  };
  metroLeg?: {
    boardingStation: MetroStation;
    alightingStation: MetroStation;
    closedStationWarnings: string[];
    linesUsed: MetroLineId[];
    requiresInterchange: boolean;
    interchangeNote?: string;
    interchangeTransfer?: InterchangeTransferGuide;
    boardingPlatform?: PlatformDirectionSpec;
    boardingFloorLabel?: string;
    alightingFloorLabel?: string;
    trackSegments?: Array<{ lineId: MetroLineId; points: [number, number][] }>;
    stopsCount: number;
    estimatedRideMin: number;
    estimatedMetroFareInr: number;
    nextDeparturesEstimated: string[];
    headwayNote: string;
    lastTrainTime: string;
    recommendedExit: {
      label: string;
      side: string;
      coords: LatLng;
      hasLift: boolean;
      reason: string;
    };
    liveExitWarnings: LiveExitAlert[];
    alternateExitSuggestion?: string;
  };
  lastMileWalk?: WalkLegDetail;
  pmpmlOption: {
    available: boolean;
    matches: PmpmlBusMatch[];
    transferMatches?: DirectBusItinerary[];
    noDirectBusNote?: string;
    note: string;
  };
  directBusOption?: {
    available: boolean;
    itineraries: DirectBusItinerary[];
    directItineraries?: DirectBusItinerary[];
    transferItineraries?: DirectBusItinerary[];
    note: string;
  };
  directAutoWalkOption?: {
    walk: WalkLegDetail;
    auto: AutoFareBreakdown;
    preferWalk: boolean;
  };
  autoOption: AutoFareBreakdown;
  modeRecommendation?: TravelModeRecommendation;
  combinedFares?: {
    metroFareInr: number;
    busTotalInr: number;
    autoTotalInr: number;
  };
  journeys?: Journey[];
  planWarnings?: string[];
  goalOptions?: GoalRouteOption[];
  googleTransitTriggered?: boolean;
  googleTransitFallback?: GoogleTransitFallbackInfo;
  scoringSummary?: {
    winnerFamily: string;
    scoringElapsedMs: number;
    detourRatio: number;
  };
}

// ============================================================================
// CONSTANTS & PUNE FALLBACK LANDMARKS
// ============================================================================

const PUNE_BOUNDS = {
  minLat: 18.28,
  maxLat: 18.85,
  minLng: 73.55,
  maxLng: 74.22,
};

type PuneLandmarkMap = Record<string, { name: string; lat: number; lng: number }>;

let cachedLandmarks: PuneLandmarkMap | null = null;
let cachedSortedLandmarkKeys: string[] | null = null;

function loadPuneLandmarks(): { map: PuneLandmarkMap; sortedKeys: string[] } {
  if (cachedLandmarks && cachedSortedLandmarkKeys) {
    return { map: cachedLandmarks, sortedKeys: cachedSortedLandmarkKeys };
  }
  const filePath = resolveDataPath('pune_landmarks.json');
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as PuneLandmarkMap;
      cachedLandmarks = parsed;
      cachedSortedLandmarkKeys = Object.keys(parsed).sort((a, b) => b.length - a.length);
      return { map: cachedLandmarks, sortedKeys: cachedSortedLandmarkKeys };
    } catch {
      // Non-fatal fallback to empty map if JSON cannot be read
    }
  }
  cachedLandmarks = {};
  cachedSortedLandmarkKeys = [];
  return { map: cachedLandmarks, sortedKeys: cachedSortedLandmarkKeys };
}

const dynamicGeocodeCache = new BoundedTtlCache<{ name: string; lat: number; lng: number }>(
  200,
  15 * 60_000
);

// ============================================================================
// RAW JSON SHAPES FOR EXISTING `server/data/pune_metro_network.json`
// ============================================================================

interface RawLineMembership {
  stationId: string;
  code?: string;
  sequence: number;
  status: string;
  redirectStationId?: string | null;
}

interface RawLineObject {
  id: MetroLineId;
  firstTrain?: string;
  lastTrain?: string;
  corridorPath?: Array<[number, number]>;
  membership: RawLineMembership[];
}

interface RawStationRecord {
  id: string;
  name: string | { en: string; mr?: string; hi?: string };
  aliases?: string[];
  lat: number;
  lng: number;
  exits?: (string | StationExit)[];
  lifts?: string[];
  singleStaircaseWarning?: boolean;
  lastTrainTowardsDistrictCourt?: string;
  lastTrainTowardsMaan?: string;
  interchange?: string[];
}

interface RawNetworkFile {
  lines?: RawLineObject[] | Record<MetroLineId, MetroStation[]>;
  stations?: Record<string, RawStationRecord> | MetroStation[];
}

interface RawPmpmlRoutesFile {
  stops?: Record<string, PmpmlStop>;
  routes?: Array<Partial<PmpmlRouteRecord> & Partial<BundledFeederRecord>>;
}

// ============================================================================
// DATA LOADER (LAZY IN-MEMORY SINGLETON FOR FAST CLOUD RUN COLD STARTS)
// ============================================================================

let cachedStations: MetroStation[] | null = null;
let cachedCorridorPaths: Partial<Record<MetroLineId, [number, number][]>> = {};
let cachedPmpmlIndex: PmpmlGtfsIndex | null = null;

function resolveDataPath(filename: string): string {
  const candidates = [
    path.resolve(process.cwd(), 'server', 'data', filename),
    path.resolve(process.cwd(), 'data', filename),
    path.resolve(process.cwd(), filename),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}

function parseExitsFromRaw(
  rawExits: (string | StationExit)[] | undefined,
  rawLifts: string[] | undefined,
  baseLat: number,
  baseLng: number
): StationExit[] {
  const liftSet = new Set((rawLifts ?? []).map((l) => l.toLowerCase()));
  const exitsList = rawExits ?? [];

  if (exitsList.length === 0) {
    return [
      {
        id: 'exit-1',
        label: 'Exit 1',
        side: 'Main Road / PMPML Bus & Auto Side',
        lat: baseLat,
        lng: baseLng,
        hasLift: true,
        hasAutoStand: true,
        hasPmpmlStop: true,
      },
    ];
  }

  // Deterministic ~35m offsets for multi-exit geometry so exit selection favors destination side
  const offsets: Array<[number, number]> = [
    [0.00028, 0.00022],
    [-0.00028, -0.00022],
    [0.00022, -0.00028],
    [-0.00022, 0.00028],
  ];

  return exitsList.map((entry, idx) => {
    if (typeof entry !== 'string') {
      return entry;
    }
    const match = entry.match(/^([^(]+?)(?:\s*\((.+)\))?$/);
    const label = (match?.[1] ?? `Exit ${idx + 1}`).trim();
    const side = (match?.[2] ?? 'Main Road Side').trim();
    const lowerAll = entry.toLowerCase();
    const hasLift =
      liftSet.has(label.toLowerCase()) ||
      [...liftSet].some((l) => label.toLowerCase().includes(l)) ||
      lowerAll.includes('lift');
    const hasPmpmlStop =
      lowerAll.includes('feeder') ||
      lowerAll.includes('bus') ||
      lowerAll.includes('pmpml') ||
      lowerAll.includes('depot') ||
      idx === 0;
    const hasAutoStand =
      lowerAll.includes('auto') ||
      lowerAll.includes('road') ||
      lowerAll.includes('chowk') ||
      idx === 1 ||
      exitsList.length === 1;

    const [dLat, dLng] = offsets[idx % offsets.length];
    return {
      id: `exit-${idx + 1}`,
      label,
      side,
      lat: Math.round((baseLat + dLat) * 100000) / 100000,
      lng: Math.round((baseLng + dLng) * 100000) / 100000,
      hasLift,
      hasAutoStand,
      hasPmpmlStop,
    };
  });
}

export function loadMetroStations(): MetroStation[] {
  if (cachedStations) return cachedStations;

  const filePath = resolveDataPath('pune_metro_network.json');
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing metro dataset at ${filePath}`);
  }

  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as RawNetworkFile | MetroStation[];

  if (Array.isArray(raw)) {
    cachedStations = raw;
    return raw;
  }

  // Case A: Existing verified schema: { lines: RawLineObject[], stations: Record<id, RawStationRecord> }
  if (Array.isArray(raw.lines) && raw.stations && !Array.isArray(raw.stations)) {
    const stationMap = raw.stations;
    const flattened: MetroStation[] = [];

    for (const lineObj of raw.lines) {
      if (Array.isArray(lineObj.corridorPath) && lineObj.corridorPath.length >= 2) {
        cachedCorridorPaths[lineObj.id] = lineObj.corridorPath;
      }
      for (const member of lineObj.membership) {
        const rec = stationMap[member.stationId];
        if (!rec) continue;

        const nameEn = typeof rec.name === 'string' ? rec.name : rec.name.en;
        const statusNormalized =
          member.status.toUpperCase() === 'CLOSED' ? 'closed' : 'open';
        const isInterchange =
          member.stationId === 'district-court' ||
          (Array.isArray(rec.interchange) && rec.interchange.length > 0);

        flattened.push({
          id: member.stationId,
          code: member.code,
          name: nameEn,
          line: lineObj.id,
          sequence: member.sequence,
          lat: Number(rec.lat),
          lng: Number(rec.lng),
          status: statusNormalized,
          redirectStationId: member.redirectStationId ?? undefined,
          firstTrain: lineObj.firstTrain ?? '06:00',
          lastTrainToEnd: rec.lastTrainTowardsDistrictCourt ?? lineObj.lastTrain ?? '23:00',
          lastTrainToStart: rec.lastTrainTowardsMaan ?? lineObj.lastTrain ?? '23:00',
          isInterchange,
          interchangeNote: isInterchange
            ? 'District Court interchange: ~150m footbridge between Line 3 (Pink) and Line 1/2 (Purple/Aqua). Separate tickets required for Pink Line.'
            : undefined,
          singleStaircaseWarning: Boolean(rec.singleStaircaseWarning),
          aliases: rec.aliases,
          exits: parseExitsFromRaw(rec.exits, rec.lifts, Number(rec.lat), Number(rec.lng)),
        });
      }
    }

    cachedStations = flattened;
    return flattened;
  }

  // Case B: Alternative { lines: { pink, purple, aqua } } or { stations: MetroStation[] }
  const lineRecord = raw.lines && !Array.isArray(raw.lines) ? raw.lines : undefined;
  const fallbackList: MetroStation[] = [
    ...(Array.isArray(raw.stations) ? raw.stations : []),
    ...(lineRecord?.pink ?? []),
    ...(lineRecord?.purple ?? []),
    ...(lineRecord?.aqua ?? []),
  ];
  cachedStations = fallbackList;
  return fallbackList;
}

export function loadPmpmlIndex(): PmpmlGtfsIndex {
  if (cachedPmpmlIndex) return cachedPmpmlIndex;

  const stops: Record<string, PmpmlStop> = {};
  const routes: PmpmlRouteRecord[] = [];

  // 1. Primary source: compiled Phase-1 GTFS bus dataset (server/data/gtfs_bus.json)
  const gtfsBus = loadGtfsBusData();
  for (const [sid, stop] of Object.entries(gtfsBus.stops)) {
    stops[sid] = {
      id: stop.id,
      name: stop.name,
      lat: stop.lat,
      lng: stop.lng,
    };
  }
  for (const r of Object.values(gtfsBus.routesById)) {
    if (!r || !r.routeNumber || !Array.isArray(r.stopIds) || r.stopIds.length < 2) continue;
    const freqText =
      Number.isFinite(r.frequencyMin) && Number(r.frequencyMin) > 0
        ? `Timetable ~${Number(r.frequencyMin)} min`
        : undefined;
    const dailyTrips =
      Array.isArray(r.departuresMin) && r.departuresMin.length > 0
        ? r.departuresMin.length
        : Number.isFinite(r.frequencyMin) && Number(r.frequencyMin) > 0
          ? Math.max(6, Math.round(960 / Number(r.frequencyMin)))
          : 20;
    routes.push({
      routeId: r.routeId,
      routeNumber: r.routeNumber,
      routeName: r.longName || r.routeNumber,
      isMetroFeeder: Boolean(r.isMetroFeeder),
      frequencyText: freqText,
      dailyTrips,
      stopIds: r.stopIds,
      shape: Array.isArray(r.shape) && r.shape.length >= 2 ? r.shape : undefined,
    });
  }

  // 2. Merge any verified stop-sequence routes from bundled file that aren't already in GTFS
  const bundledPath = resolveDataPath('pmpml_routes.json');
  if (fs.existsSync(bundledPath)) {
    const bundled = JSON.parse(fs.readFileSync(bundledPath, 'utf-8')) as RawPmpmlRoutesFile;
    if (bundled.stops) {
      for (const [sid, s] of Object.entries(bundled.stops)) {
        if (!stops[sid]) stops[sid] = s;
      }
    }
    if (Array.isArray(bundled.routes)) {
      const existingNums = new Set(routes.map((r) => r.routeNumber.toUpperCase()));
      for (const r of bundled.routes) {
        if (r.routeNumber && Array.isArray(r.stopIds) && r.stopIds.length >= 2) {
          if (!existingNums.has(r.routeNumber.toUpperCase())) {
            routes.push({
              routeNumber: r.routeNumber,
              routeName: r.routeName ?? r.routeNumber,
              isMetroFeeder: r.isMetroFeeder ?? true,
              frequencyText: r.frequencyText ?? r.frequency,
              stopIds: r.stopIds,
            });
          }
        }
      }
    }
  }

  cachedPmpmlIndex = { stops, routes };
  return cachedPmpmlIndex;
}

// ============================================================================
// GEOSPATIAL & ROUTING UTILITIES
// ============================================================================

export function isWithinPuneBounds(coords?: LatLng | null): coords is LatLng {
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
    return false;
  }
  return (
    coords.lat >= PUNE_BOUNDS.minLat &&
    coords.lat <= PUNE_BOUNDS.maxLat &&
    coords.lng >= PUNE_BOUNDS.minLng &&
    coords.lng <= PUNE_BOUNDS.maxLng
  );
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

interface GoogleGeocodeResponse {
  results?: Array<{
    formatted_address?: string;
    geometry?: { location?: { lat?: number; lng?: number } };
  }>;
}

interface NominatimResultItem {
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    district?: string;
    locality?: string;
    city?: string;
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

export async function geocodePunePlace(
  query: string
): Promise<{
  name: string;
  lat: number;
  lng: number;
  source: 'local_cache' | 'google_geocode' | 'photon' | 'nominatim';
} | null> {
  const clean = query.trim().toLowerCase();
  if (!clean) return null;

  // 1. Check verified Metro station names & aliases (exact match first, then longest substring match)
  const stations = loadMetroStations();
  for (const st of stations) {
    const stLower = st.name.toLowerCase();
    if (
      clean === stLower ||
      clean === st.id ||
      (st.aliases ?? []).some((alias) => clean === alias.toLowerCase())
    ) {
      return {
        name: `${st.name} Metro Station`,
        lat: st.lat,
        lng: st.lng,
        source: 'local_cache',
      };
    }
  }
  const stationsByNameLen = [...stations].sort((a, b) => b.name.length - a.name.length);
  for (const st of stationsByNameLen) {
    const stLower = st.name.toLowerCase();
    if (
      clean.includes(stLower) ||
      (st.aliases ?? []).some((alias) => clean.includes(alias.toLowerCase()))
    ) {
      return {
        name: `${st.name} Metro Station`,
        lat: st.lat,
        lng: st.lng,
        source: 'local_cache',
      };
    }
  }

  // 2. Check dynamic in-memory geocode cache
  const cachedHit = dynamicGeocodeCache.get(clean);
  if (cachedHit) {
    return { ...cachedHit, source: 'local_cache' };
  }

  // 2b. Verified Pune landmarks & aliases loaded from data JSON
  const { map: landmarkMap, sortedKeys: sortedLandmarkKeys } = loadPuneLandmarks();
  for (const key of sortedLandmarkKeys) {
    if (clean === key || clean.includes(key)) {
      return { ...landmarkMap[key], source: 'local_cache' };
    }
  }
  const aliasHit = findAlias(query);
  if (aliasHit && isWithinPuneBounds({ lat: aliasHit.lat, lng: aliasHit.lng })) {
    return {
      name: aliasHit.label,
      lat: aliasHit.lat,
      lng: aliasHit.lng,
      source: 'local_cache',
    };
  }

  // 3. Tier 1 (FREE): Photon by Komoot (OSM-backed POI & place search biased to Pune)
  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', /\bpune\b/i.test(query) ? query : `${query}, Pune`);
    url.searchParams.set('lat', '18.5204');
    url.searchParams.set('lon', '73.8567');
    url.searchParams.set('limit', '6');

    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak-PuneMetro-TransitApp/1.0' },
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const data = (await res.json()) as PhotonResponse;
      const features = data.features ?? [];
      for (const feat of features) {
        const pair = feat.geometry?.coordinates;
        if (!pair || pair.length < 2) continue;
        const coords: LatLng = { lat: Number(pair[1]), lng: Number(pair[0]) };
        if (!isWithinPuneBounds(coords)) continue;
        const p = feat.properties ?? {};
        const labelParts = [p.name || p.street, p.district || p.locality].filter(
          (v): v is string => Boolean(v && v.trim())
        );
        const hit = {
          name: labelParts.length > 0 ? labelParts.join(', ') : query,
          ...coords,
        };
        dynamicGeocodeCache.set(clean, hit);
        return { ...hit, source: 'photon' };
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  // 4. Tier 2 (FREE): OpenStreetMap Nominatim strictly bounded to Pune
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', /\bpune\b/i.test(query) ? query : `${query}, Pune`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '4');
    url.searchParams.set(
      'viewbox',
      `${PUNE_BOUNDS.minLng},${PUNE_BOUNDS.maxLat},${PUNE_BOUNDS.maxLng},${PUNE_BOUNDS.minLat}`
    );
    url.searchParams.set('bounded', '1');

    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak-PuneMetro-TransitApp/1.0' },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const results = (await res.json()) as NominatimResultItem[];
      const match = results.find((r) =>
        isWithinPuneBounds({ lat: Number(r.lat), lng: Number(r.lon) })
      );
      if (match) {
        const hit = {
          name:
            match.name ||
            (match.display_name ? match.display_name.split(',').slice(0, 2).join(', ') : query),
          lat: Number(match.lat),
          lng: Number(match.lon),
        };
        dynamicGeocodeCache.set(clean, hit);
        return { ...hit, source: 'nominatim' };
      }
    }
  } catch {
    // Fall through to budget-guarded Google Geocoding Essentials fallback
  }

  // 5. Tier 3 (Budget-Guarded Essentials Fallback): Google Geocoding API ONLY if free OSM geocoders missed
  const googleKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (googleKey && consumeGoogleFreeTierSlot('geocoding_essentials')) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', `${query}, Pune, Maharashtra, India`);
      url.searchParams.set(
        'bounds',
        `${PUNE_BOUNDS.minLat},${PUNE_BOUNDS.minLng}|${PUNE_BOUNDS.maxLat},${PUNE_BOUNDS.maxLng}`
      );
      url.searchParams.set('key', googleKey);

      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (res.status === 429 || res.status === 403) {
        haltGoogleFreeTierBucket('geocoding_essentials');
      } else if (res.ok) {
        const data = (await res.json()) as GoogleGeocodeResponse;
        const top = data.results?.[0];
        if (top?.geometry?.location) {
          const coords: LatLng = {
            lat: Number(top.geometry.location.lat),
            lng: Number(top.geometry.location.lng),
          };
          if (isWithinPuneBounds(coords)) {
            const hit = {
              name: top.formatted_address?.split(',').slice(0, 2).join(', ') || query,
              ...coords,
            };
            dynamicGeocodeCache.set(clean, hit);
            return { ...hit, source: 'google_geocode' };
          }
        }
      }
    } catch {
      // Fall through to offline fallback
    }
  }

  // 6. Offline fallback locality cache (only used if external geocoders fail or return empty)
  const { map: fallbackMap, sortedKeys } = loadPuneLandmarks();
  for (const key of sortedKeys) {
    if (clean === key || clean.includes(key)) {
      return { ...fallbackMap[key], source: 'local_cache' };
    }
  }

  return null;
}

interface GoogleRoutesResponse {
  routes?: Array<{
    distanceMeters?: number;
    duration?: string;
    polyline?: {
      encodedPolyline?: string;
    };
  }>;
}

interface OsrmRouteResponse {
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      coordinates?: [number, number][];
    };
  }>;
}

/**
 * Decodes Google Routes API v2 standard Encoded Polyline Algorithm string into [lat, lng][] pairs.
 */
function decodeGoogleEncodedPolyline(encoded: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

/**
 * Fetches real road driving or footpath walking distance + road-snapped polyline.
 * FREE-FIRST: Uses free OSRM public car/foot servers first, then falls back to
 * budget-guarded Google Routes API v2 Essentials (TRAFFIC_UNAWARE) only when OSRM fails,
 * with deterministic Haversine road-factor fallback so it never crashes offline or incurs charges.
 */
async function getRoutedDistance(
  from: LatLng,
  to: LatLng,
  mode: 'driving' | 'walking'
): Promise<{
  distanceKm: number;
  distanceMeters: number;
  durationMin: number;
  source: 'google_routes' | 'osrm' | 'estimated_haversine';
  geometry?: [number, number][];
}> {
  const straightMeters = Math.round(haversineKm(from, to) * 1000);
  if (straightMeters <= 35) {
    return {
      distanceKm: Math.max(0.05, Math.round((straightMeters / 1000) * 100) / 100),
      distanceMeters: Math.max(30, straightMeters),
      durationMin: 1,
      source: 'estimated_haversine',
      geometry: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
    };
  }

  // 1. FREE-FIRST: OSRM (dedicated OSM.de foot server + project-osrm fallback for walking; project-osrm for driving)
  const osrmServers =
    mode === 'walking'
      ? [
          'https://routing.openstreetmap.de/routed-foot/route/v1/foot',
          'https://router.project-osrm.org/route/v1/foot',
        ]
      : ['https://router.project-osrm.org/route/v1/driving'];

  for (const osrmBase of osrmServers) {
    try {
      const url = `${osrmBase}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const data = (await res.json()) as OsrmRouteResponse;
        const route = data.routes?.[0];
        if (route?.distance != null) {
          const coords: [number, number][] | undefined = route.geometry?.coordinates?.map(
            ([lng, lat]) => [lat, lng]
          );
          const distanceMeters = Math.max(20, Math.round(route.distance));
          return {
            distanceKm: Math.round((distanceMeters / 1000) * 100) / 100,
            distanceMeters,
            durationMin: Math.max(1, Math.round((route.duration || 60) / 60)),
            source: 'osrm',
            geometry: coords && coords.length >= 2 ? coords : undefined,
          };
        }
      }
    } catch {
      // Try next mirror or fall through to budget-guarded Google Routes Essentials
    }
  }

  // 2. Budget-guarded Google Routes API v2 Essentials fallback (strictly TRAFFIC_UNAWARE, daily-capped)
  const googleKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (googleKey && consumeGoogleFreeTierSlot('routes_essentials')) {
    try {
      const bodyPayload: Record<string, unknown> = {
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
        travelMode: mode === 'driving' ? 'DRIVE' : 'WALK',
      };
      if (mode === 'driving') {
        bodyPayload.routingPreference = 'TRAFFIC_UNAWARE';
      }
      const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(4000),
      });
      if (res.status === 429 || res.status === 403 || res.status === 400) {
        haltGoogleFreeTierBucket('routes_essentials');
      } else if (res.ok) {
        const data = (await res.json()) as GoogleRoutesResponse;
        const route = data.routes?.[0];
        if (route?.distanceMeters) {
          const seconds = parseInt(String(route.duration || '0').replace('s', ''), 10) || 0;
          const distanceMeters = Math.max(20, Math.round(route.distanceMeters));
          const distanceKm = Math.round((distanceMeters / 1000) * 100) / 100;
          const durationMin = Math.max(1, Math.round(seconds / 60));
          const encoded = route.polyline?.encodedPolyline;
          const decoded = encoded ? decodeGoogleEncodedPolyline(encoded) : [];
          return {
            distanceKm,
            distanceMeters,
            durationMin,
            source: 'google_routes',
            geometry:
              decoded.length >= 2
                ? decoded
                : [
                    [from.lat, from.lng],
                    [to.lat, to.lng],
                  ],
          };
        }
      }
    } catch {
      // Fall through to offline Haversine estimate
    }
  }

  // 3. Offline Haversine fallback (urban road detour factor)
  const factor = mode === 'driving' ? 1.35 : 1.2;
  const distanceMeters = Math.max(30, Math.round(haversineKm(from, to) * 1000 * factor));
  const distKm = Math.max(0.05, Math.round((distanceMeters / 1000) * 100) / 100);
  const speedKmh = mode === 'driving' ? 22 : 4.8;
  return {
    distanceKm: distKm,
    distanceMeters,
    durationMin: Math.max(1, Math.round((distKm / speedKmh) * 60)),
    source: 'estimated_haversine',
    geometry: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
  };
}

function anchorPolylineEndpoints(
  geometry: [number, number][] | undefined,
  start: LatLng,
  end: LatLng
): [number, number][] | undefined {
  if (!geometry || geometry.length < 2) return geometry;
  const pts: [number, number][] = geometry.map(([lat, lng]) => [lat, lng]);
  const firstPt: LatLng = { lat: pts[0][0], lng: pts[0][1] };
  const startGapKm = haversineKm(start, firstPt);
  if (startGapKm >= 0.004 && startGapKm <= 0.028) {
    pts.unshift([start.lat, start.lng]);
  }
  const lastPt: LatLng = { lat: pts[pts.length - 1][0], lng: pts[pts.length - 1][1] };
  const endGapKm = haversineKm(lastPt, end);
  if (endGapKm >= 0.004 && endGapKm <= 0.028) {
    pts.push([end.lat, end.lng]);
  }
  return pts;
}

/**
 * Computes true pedestrian walking leg through the Phase-2 walkingNetwork service (`walkRoute`).
 * Preserves the adjacent-landmark <=120m walk-only threshold and <=350m walk-only rule,
 * while routing EVERY leg through walkRoute() so road-snapped pedestrian geometry & source are preserved.
 */
async function getPedestrianWalkLeg(
  from: LatLng,
  to: LatLng,
  opts?: {
    stationCenter?: LatLng;
    stationName?: string;
    exitLabel?: string;
    hasLift?: boolean;
  }
): Promise<WalkLegDetail> {
  const directExitMeters = Math.round(haversineKm(from, to) * 1000);
  const hasDistinctStationCenter =
    Boolean(opts?.stationCenter) &&
    haversineKm(opts!.stationCenter!, to) > 0.005 &&
    haversineKm(opts!.stationCenter!, from) < 0.25;
  const stationCenterMeters = hasDistinctStationCenter
    ? Math.round(haversineKm(opts!.stationCenter!, to) * 1000)
    : directExitMeters;
  const minStraightMeters = Math.min(directExitMeters, stationCenterMeters);
  const anchor =
    minStraightMeters <= 120 && stationCenterMeters < directExitMeters && opts?.stationCenter
      ? opts.stationCenter
      : from;

  const routed = await walkRoute(anchor, to);
  const routedMeters = Math.max(10, Math.round(routed.distanceKm * 1000));

  // Immediately adjacent to station (e.g. right downstairs via lift/stairs)
  if (minStraightMeters <= 120) {
    const cleanMeters = Math.max(40, Math.min(routedMeters, Math.round(minStraightMeters * 1.45)));
    const accessHint = opts?.hasLift ? 'lift or stairs' : 'stairs or escalator';
    return {
      distanceKm: Math.round((cleanMeters / 1000) * 100) / 100,
      distanceMeters: cleanMeters,
      durationMin: Math.max(1, Math.round(cleanMeters / 75)),
      walkOnly: true,
      guidanceNote: opts?.stationName
        ? `Right outside ${opts.stationName} Metro (${opts.exitLabel || 'main exit'}) — ~${cleanMeters} m (1–2 min walk down via ${accessHint}). No auto or bus needed.`
        : `Right nearby (~${cleanMeters} m, 1–2 min walk).`,
      routeGeometry: anchorPolylineEndpoints(routed.geometry, anchor, to),
      source: routed.source,
    };
  }

  // Guard against divided-road U-turn artifacts when destination is close on foot
  const maxReasonableWalkMeters = Math.max(220, Math.round(minStraightMeters * 2.1));
  const useDirectFootpath =
    minStraightMeters <= 320 && routedMeters > maxReasonableWalkMeters;

  const finalMeters = useDirectFootpath
    ? Math.max(50, Math.round(minStraightMeters * 1.18))
    : routedMeters;
  const finalKm = Math.round((finalMeters / 1000) * 100) / 100;
  const finalMin = Math.max(1, Math.round((finalMeters / 1000 / 4.8) * 60));
  const walkOnly = finalMeters <= 350;

  return {
    distanceKm: finalKm,
    distanceMeters: finalMeters,
    durationMin: useDirectFootpath ? finalMin : Math.max(1, Math.round(routed.durationMin)),
    walkOnly,
    guidanceNote: walkOnly
      ? opts?.stationName
        ? `Only ~${finalMeters} m (~${finalMin} min walk) from ${opts.stationName} ${opts.exitLabel || 'exit'} — easy walk, no auto or bus needed.`
        : `Easy ~${finalMeters} m (~${finalMin} min) walk.`
      : undefined,
    routeGeometry: anchorPolylineEndpoints(routed.geometry, anchor, to),
    source: routed.source,
  };
}

// ============================================================================
// PUNE RTA AUTO-RICKSHAW FARE CALCULATOR (EFFECTIVE SEPT 2026)
// ============================================================================

export function getISTParts(date = new Date()): { hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const [h, m] = formatter.format(date).split(':').map(Number);
  return { hour: h === 24 ? 0 : h, minute: m };
}

export function calculatePuneAutoFare(
  distanceKm: number,
  options: {
    durationMin?: number;
    currentTimeIST?: Date;
    forceNightWindow?: boolean;
    luggageCount?: number;
    distanceSource?: 'google_routes' | 'osrm' | 'estimated_haversine';
    routeGeometry?: [number, number][];
  } = {}
): AutoFareBreakdown {
  const cleanKm = Math.max(0.1, Math.round(distanceKm * 10) / 10);
  const baseFareInr = 30; // Covers first 1.5 km
  const extraDistanceKm = Math.max(0, Math.round((cleanKm - 1.5) * 10) / 10);
  const extraFareInr = Math.round(extraDistanceKm * 20);
  const dayFareInr = baseFareInr + extraFareInr;

  const { hour } = getISTParts(options.currentTimeIST);
  const isNightWindow =
    options.forceNightWindow !== undefined ? options.forceNightWindow : hour >= 0 && hour < 5;

  const nightSurchargeInr = isNightWindow ? Math.round(dayFareInr * 0.25) : 0;
  const luggageFeeInr = Math.max(0, Math.floor(options.luggageCount ?? 0)) * 3;
  const finalFareInr = dayFareInr + nightSurchargeInr + luggageFeeInr;
  const approxMinInr = Math.max(30, finalFareInr - 20);
  const approxMaxInr = finalFareInr + 20;

  const breakdownParts = [
    `${cleanKm.toFixed(1)} km: ₹${baseFareInr} (first 1.5 km)`,
    ...(extraDistanceKm > 0 ? [`₹${extraFareInr} (${extraDistanceKm} km × ₹20)`] : []),
    ...(nightSurchargeInr > 0 ? [`₹${nightSurchargeInr} (+25% 12–5 AM night)`] : []),
    ...(luggageFeeInr > 0 ? [`₹${luggageFeeInr} (luggage)`] : []),
  ];

  const nightRuleNote = isNightWindow
    ? '25% Pune RTA night surcharge included (applies 12:00 AM – 5:00 AM).'
    : 'Standard daytime meter rate. No night surcharge applies before 12:00 AM.';

  return {
    distanceKm: cleanKm,
    durationMin: options.durationMin ?? Math.max(3, Math.round((cleanKm / 22) * 60)),
    baseFareInr,
    extraDistanceKm,
    extraFareInr,
    dayFareInr,
    isNightWindow,
    nightSurchargeInr,
    luggageFeeInr,
    finalFareInr,
    approxMinInr,
    approxMaxInr,
    breakdownText: `${breakdownParts.join(' + ')} = ₹${finalFareInr} (approx ₹${approxMinInr}–₹${approxMaxInr})`,
    nightRuleNote,
    distanceSource: options.distanceSource ?? 'osrm',
    routeGeometry: options.routeGeometry,
  };
}

// ============================================================================
// METRO SCHEDULING, STATION & EXIT MATCHING
// ============================================================================

function findNearestStations(coords: LatLng, stations: MetroStation[]) {
  const sortedAll = [...stations]
    .map((station) => ({ station, distKm: haversineKm(coords, station) }))
    .sort((a, b) => a.distKm - b.distKm);

  const openCandidates = sortedAll.filter((item) => item.station.status === 'open');
  const nearestAny = sortedAll[0];
  const nearestOpen = openCandidates[0] ?? nearestAny;

  let closedWarning: string | null = null;
  if (nearestAny.station.status === 'closed') {
    const redirect =
      stations.find(
        (s) => s.id === nearestAny.station.redirectStationId && s.status === 'open'
      ) ?? nearestOpen.station;
    closedWarning = `${nearestAny.station.name} is currently CLOSED (scheduled to open by Jan 2027). Use ${redirect.name} instead.`;
    const reordered = [
      { station: redirect, distKm: haversineKm(coords, redirect) },
      ...openCandidates.filter((c) => c.station.id !== redirect.id),
    ];
    return {
      openStation: redirect,
      openDistKm: haversineKm(coords, redirect),
      closedWarning,
      openCandidates: reordered,
    };
  }

  return {
    openStation: nearestOpen.station,
    openDistKm: nearestOpen.distKm,
    closedWarning,
    openCandidates,
  };
}

function estimateSingleLineFare(line: MetroLineId, km: number): number {
  if (line === 'pink') {
    if (km <= 2) return 12;
    if (km <= 4) return 25;
    if (km <= 8) return 37;
    if (km <= 12) return 43;
    if (km <= 18) return 49;
    return 62;
  }
  if (km <= 2) return 10;
  if (km <= 4) return 20;
  if (km <= 8) return 25;
  if (km <= 12) return 30;
  return 35;
}

function estimateMetroLeg(
  boardingRaw: MetroStation,
  alightingRaw: MetroStation,
  stations: MetroStation[],
  nowIST: Date
) {
  // If boarding and alighting share ANY common line (e.g. Shivajinagar or District Court appears on multiple lines),
  // align both stations to that shared line so we never generate a phantom line switch or wrong track highlight!
  let boarding = boardingRaw;
  let alighting = alightingRaw;
  if (boarding.line !== alighting.line) {
    const boardingOnAlightingLine = stations.find(
      (s) => s.id === boarding.id && s.line === alighting.line && s.status === 'open'
    );
    const alightingOnBoardingLine = stations.find(
      (s) => s.id === alighting.id && s.line === boarding.line && s.status === 'open'
    );
    if (boardingOnAlightingLine) {
      boarding = boardingOnAlightingLine;
    } else if (alightingOnBoardingLine) {
      alighting = alightingOnBoardingLine;
    }
  }

  const requiresInterchange = boarding.line !== alighting.line;
  const linesUsed: MetroLineId[] = requiresInterchange
    ? [boarding.line, alighting.line]
    : [boarding.line];

  let stopsCount = 0;
  let fareInr = 0;
  const trackSegments: Array<{ lineId: MetroLineId; points: [number, number][] }> = [];

  const sliceLinePoints = (lineId: MetroLineId, seqA: number, seqB: number): [number, number][] => {
    const lineStations = stations
      .filter((s) => s.line === lineId)
      .sort((a, b) => a.sequence - b.sequence);
    const minSeq = Math.min(seqA, seqB);
    const maxSeq = Math.max(seqA, seqB);
    const slice = lineStations.filter((s) => s.sequence >= minSeq && s.sequence <= maxSeq);
    if (seqA > seqB) slice.reverse();
    if (slice.length < 2) return slice.map((s) => [s.lat, s.lng] as [number, number]);

    const corridor = cachedCorridorPaths[lineId];
    if (corridor && corridor.length >= 2) {
      // Map every station on this line monotonically along the corridorPath so bends/overlaps never mismatch!
      const corridorIdxBySeq = new Map<number, number>();
      let searchFrom = 0;
      for (const st of lineStations) {
        let bestIdx = searchFrom;
        let bestDist = Number.POSITIVE_INFINITY;
        for (let i = searchFrom; i < corridor.length; i += 1) {
          const d = (corridor[i][0] - st.lat) ** 2 + (corridor[i][1] - st.lng) ** 2;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        corridorIdxBySeq.set(st.sequence, bestIdx);
        searchFrom = bestIdx;
      }

      const firstSt = slice[0];
      const lastSt = slice[slice.length - 1];
      const idxA = corridorIdxBySeq.get(firstSt.sequence);
      const idxB = corridorIdxBySeq.get(lastSt.sequence);
      if (idxA !== undefined && idxB !== undefined) {
        const curved: [number, number][] = [];
        if (idxA <= idxB) {
          for (let i = idxA; i <= idxB; i += 1) curved.push(corridor[i]);
        } else {
          for (let i = idxA; i >= idxB; i -= 1) curved.push(corridor[i]);
        }
        if (curved.length >= 2) {
          curved[0] = [firstSt.lat, firstSt.lng];
          curved[curved.length - 1] = [lastSt.lat, lastSt.lng];
          return curved;
        }
      }
    }

    return slice.map((s) => [s.lat, s.lng] as [number, number]);
  };

  let boardingPlatform: PlatformDirectionSpec;
  let interchangeTransfer: InterchangeTransferGuide | undefined;

  if (!requiresInterchange) {
    stopsCount = Math.abs(alighting.sequence - boarding.sequence);
    const estKm = haversineKm(boarding, alighting) * 1.15;
    fareInr = estimateSingleLineFare(boarding.line, estKm);
    const pts = sliceLinePoints(boarding.line, boarding.sequence, alighting.sequence);
    if (pts.length >= 2) {
      trackSegments.push({ lineId: boarding.line, points: pts });
    }
    boardingPlatform = resolvePlatformForLeg({
      stationId: boarding.id,
      lineId: boarding.line,
      boardingSeq: boarding.sequence,
      alightingSeq: alighting.sequence,
    });
  } else {
    // Explicitly locate District Court hub on both corridors (never confuse with Shivajinagar interchange tag!)
    const dcStart =
      stations.find((s) => s.line === boarding.line && s.id === 'district-court') ??
      stations.find((s) => s.line === boarding.line && s.isInterchange);
    const dcEnd =
      stations.find((s) => s.line === alighting.line && s.id === 'district-court') ??
      stations.find((s) => s.line === alighting.line && s.isInterchange);
    const leg1TargetSeq = dcStart?.sequence ?? (boarding.line === 'pink' ? 23 : 9);
    const leg2StartSeq = dcEnd?.sequence ?? (alighting.line === 'pink' ? 23 : 9);
    const leg1Stops = dcStart ? Math.abs(dcStart.sequence - boarding.sequence) : 6;
    const leg2Stops = dcEnd ? Math.abs(alighting.sequence - dcEnd.sequence) : 4;
    stopsCount = leg1Stops + leg2Stops;
    fareInr =
      estimateSingleLineFare(boarding.line, leg1Stops * 1.05) +
      estimateSingleLineFare(alighting.line, leg2Stops * 1.05);

    const pts1 = sliceLinePoints(boarding.line, boarding.sequence, leg1TargetSeq);
    if (pts1.length >= 2) trackSegments.push({ lineId: boarding.line, points: pts1 });
    const pts2 = sliceLinePoints(alighting.line, leg2StartSeq, alighting.sequence);
    if (pts2.length >= 2) trackSegments.push({ lineId: alighting.line, points: pts2 });

    boardingPlatform = resolvePlatformForLeg({
      stationId: boarding.id,
      lineId: boarding.line,
      boardingSeq: boarding.sequence,
      alightingSeq: leg1TargetSeq,
    });
    interchangeTransfer = buildDistrictCourtInterchangeGuide({
      fromLine: boarding.line,
      toLine: alighting.line,
      toLineHubSeq: leg2StartSeq,
      alightingSeq: alighting.sequence,
    });
  }

  const boardingArch = getStationArchitecture(boarding.id, boarding.name, boarding.line);
  const alightingArch = getStationArchitecture(alighting.id, alighting.name, alighting.line);
  const boardingFloorLabel =
    boardingPlatform.floorLabel ||
    boardingArch.floors[boardingArch.floors.length - 1]?.label ||
    'Top Floor (Elevated Platform)';
  const alightingFloorLabel =
    alightingArch.structureType === 'underground'
      ? 'Underground Platform · Take lift or escalator UP to Street'
      : alightingArch.structureType === 'multi-level-interchange'
        ? alighting.line === 'aqua'
          ? 'Top Floor (Blue Line) · Go DOWN to Middle Floor to exit'
          : alighting.line === 'purple'
            ? 'Underground (Purple Line) · Go UP to Middle Floor to exit'
            : 'Middle Floor (Pink Line) · Follow exit signs to Street'
        : 'Top Floor (Elevated Platform) · Take lift or escalator DOWN to Street';

  // Upgrade fares & next departures from compiled Maha Metro GTFS when stations are linked
  const gtfsMetro = loadGtfsMetroData();
  const stationLinks = loadGtfsStationLinks();
  const findGtfsStopId = (stationId: string, line: MetroLineId): string | null => {
    const link = stationLinks.links.find(
      (l) => l.appStationId === stationId && l.line === line && Boolean(l.gtfsStopId)
    );
    return link?.gtfsStopId ?? null;
  };
  const boardGtfsId = findGtfsStopId(boarding.id, boarding.line);
  const alightGtfsId = findGtfsStopId(alighting.id, alighting.line);

  if (boardGtfsId && alightGtfsId && !linesUsed.includes('pink')) {
    const gtfsOdFare = gtfsMetro.fares[boarding.line]?.[`${boardGtfsId}|${alightGtfsId}`];
    if (typeof gtfsOdFare === 'number' && gtfsOdFare > 0) {
      fareInr = gtfsOdFare;
    }
  } else if (requiresInterchange && linesUsed.includes('pink')) {
    const mahaLine: MetroLineId = boarding.line === 'pink' ? alighting.line : boarding.line;
    const dcPurpleOrAqua = findGtfsStopId('district-court', mahaLine);
    const otherGtfs = boarding.line === 'pink' ? alightGtfsId : boardGtfsId;
    if (dcPurpleOrAqua && otherGtfs) {
      const mahaKey = boarding.line === 'pink' ? `${dcPurpleOrAqua}|${otherGtfs}` : `${otherGtfs}|${dcPurpleOrAqua}`;
      const mahaFare = gtfsMetro.fares[mahaLine]?.[mahaKey];
      if (typeof mahaFare === 'number' && mahaFare > 0) {
        const pinkStation = boarding.line === 'pink' ? boarding : alighting;
        const dcPink = stations.find((s) => s.line === 'pink' && s.id === 'district-court');
        const pinkStops = dcPink ? Math.abs(dcPink.sequence - pinkStation.sequence) : 6;
        fareInr = estimateSingleLineFare('pink', pinkStops * 1.05) + mahaFare;
      }
    }
  }

  const { hour, minute } = getISTParts(nowIST);
  const totalMins = hour * 60 + minute;
  const nowSec = totalMins * 60;
  const isPeak =
    (totalMins >= 7 * 60 + 30 && totalMins <= 10 * 60 + 30) ||
    (totalMins >= 17 * 60 && totalMins <= 20 * 60);
  const headwayMin = isPeak ? 6 : 9;

  const formatHhMm = (sec: number): string => {
    const mins = Math.floor(sec / 60) % (24 * 60);
    const dh = Math.floor(mins / 60);
    const dm = mins % 60;
    return `${String(dh).padStart(2, '0')}:${String(dm).padStart(2, '0')}`;
  };

  let nextDeparturesEstimated: string[] = [];
  let gtfsHeadwayNote: string | null = null;
  let gtfsLastTrainTime: string | null = null;

  if (boardGtfsId) {
    const targetGtfsId = requiresInterchange
      ? findGtfsStopId('district-court', boarding.line)
      : alightGtfsId;
    const matchingRoute = gtfsMetro.routes.find((r) => {
      if (r.lineId !== boarding.line) return false;
      const bIdx = r.stopIds.indexOf(boardGtfsId);
      if (bIdx < 0) return false;
      if (!targetGtfsId) return true;
      const aIdx = r.stopIds.indexOf(targetGtfsId);
      return aIdx > bIdx;
    });
    if (matchingRoute) {
      const bIdx = matchingRoute.stopIds.indexOf(boardGtfsId);
      const offsetSec = matchingRoute.offsetsSec[bIdx] ?? 0;
      const upcomingSecs: number[] = [];
      let maxDepSec = -1;
      for (const trip of matchingRoute.trips) {
        const depSec = trip.startSec + offsetSec;
        if (depSec > maxDepSec) maxDepSec = depSec;
        if (depSec >= nowSec + 60) upcomingSecs.push(depSec);
      }
      upcomingSecs.sort((a, b) => a - b);
      if (upcomingSecs.length > 0) {
        nextDeparturesEstimated = upcomingSecs.slice(0, 3).map(formatHhMm);
        if (upcomingSecs.length >= 2) {
          const gapMin = Math.max(3, Math.round((upcomingSecs[1] - upcomingSecs[0]) / 60));
          gtfsHeadwayNote = `Scheduled every ~${gapMin} min (Pune Metro GTFS)`;
        }
      }
      if (maxDepSec > 0) {
        gtfsLastTrainTime = formatHhMm(maxDepSec);
      }
    }
  }

  if (nextDeparturesEstimated.length === 0 && hour >= 6 && hour < 23) {
    for (let i = 1; i <= 3; i += 1) {
      const depTotal = totalMins + i * headwayMin;
      const dh = Math.floor(depTotal / 60) % 24;
      const dm = depTotal % 60;
      nextDeparturesEstimated.push(
        `${String(dh).padStart(2, '0')}:${String(dm).padStart(2, '0')}`
      );
    }
  }

  const goingForward = alighting.sequence >= boarding.sequence;
  const lastTrainTime =
    gtfsLastTrainTime ??
    (goingForward
      ? boarding.lastTrainToEnd ?? (boarding.line === 'pink' ? '22:30' : '23:00')
      : boarding.lastTrainToStart ?? (boarding.line === 'pink' ? '23:40' : '23:00'));

  const involvesPink = linesUsed.includes('pink');
  const interchangeNote = requiresInterchange
    ? interchangeTransfer
      ? `${interchangeTransfer.headline}. ${interchangeTransfer.escalatorLiftNote}`
      : involvesPink
        ? 'Change at District Court (Civil Court) via the ~150m footbridge. Separate tickets are required between Pink Line (Line 3) and Purple/Aqua Lines.'
        : 'Interchange at District Court (Civil Court) between Purple and Aqua Lines on a single Maha Metro ticket.'
    : undefined;

  return {
    linesUsed,
    requiresInterchange,
    interchangeNote,
    interchangeTransfer,
    boardingPlatform,
    boardingFloorLabel,
    alightingFloorLabel,
    trackSegments,
    stopsCount,
    estimatedRideMin: Math.max(3, Math.round(stopsCount * 1.9) + (requiresInterchange ? 7 : 0)),
    estimatedMetroFareInr: fareInr,
    nextDeparturesEstimated,
    headwayNote:
      gtfsHeadwayNote ??
      (isPeak
        ? 'About every 5.5–6 min (peak estimate)'
        : 'About every 8–10 min (off-peak estimate)'),
    lastTrainTime,
  };
}

function selectBestExit(
  station: MetroStation,
  destinationCoords: LatLng,
  activeAlerts: LiveExitAlert[]
) {
  const seenAlerts = new Set<string>();
  const stationAlerts = activeAlerts
    .map((a) => ({
      ...a,
      station: a.station || a.stationName || '',
      type: a.type || a.problemType || '',
      text: a.text || a.summary || a.problemType || '',
    }))
    .filter((a) => {
      const idMatch = a.stationId?.toLowerCase() === station.id.toLowerCase();
      const exactNameMatch =
        a.station.trim().toLowerCase() === station.name.trim().toLowerCase();
      if (!idMatch && !exactNameMatch) return false;
      const dedupKey = `${(a.exit ?? '').toLowerCase()}|${a.text.trim().toLowerCase()}`;
      if (seenAlerts.has(dedupKey)) return false;
      seenAlerts.add(dedupKey);
      return true;
    });

  const exits: StationExit[] =
    station.exits && station.exits.length > 0
      ? station.exits
      : [
          {
            id: 'exit-1',
            label: 'Exit 1',
            side: 'Main Road / PMPML Bus & Auto Side',
            lat: station.lat,
            lng: station.lng,
            hasLift: true,
            hasAutoStand: true,
            hasPmpmlStop: true,
          },
        ];

  const scored = exits
    .map((exit) => {
      const distKm = haversineKm(exit, destinationCoords);
      const exitAlerts = stationAlerts.filter(
        (a) => a.exit && exit.label.toLowerCase().includes(a.exit.toLowerCase())
      );
      let score = distKm * 10;
      if (!exit.hasLift) score += 12;
      if (exitAlerts.some((a) => a.type === 'NO_AUTOS' || a.type === 'DARK_EXIT')) score += 25;
      if (exitAlerts.some((a) => a.type === 'LIFT_BROKEN')) score += 45;
      return { exit, exitAlerts, score };
    })
    .sort((a, b) => a.score - b.score);

  const best = scored[0];
  const reasons: string[] = [];
  if (best.exit.hasLift) reasons.push('Lift available');
  if (best.exit.hasPmpmlStop && best.exit.hasAutoStand) {
    reasons.push('Direct access to both PMPML bus stop & auto stand');
  } else if (best.exit.hasPmpmlStop) {
    reasons.push('Nearest side for PMPML connecting buses');
  } else if (best.exit.hasAutoStand) {
    reasons.push('Nearest side for auto stand');
  } else {
    reasons.push('Faces your destination side');
  }

  let alternateExitSuggestion: string | undefined;
  if (stationAlerts.length > 0 && scored.length > 1) {
    const flagged = scored.find((s) => s.exitAlerts.length > 0);
    if (flagged && flagged.exit.id !== best.exit.id) {
      alternateExitSuggestion = `Live alert at ${flagged.exit.label} (${flagged.exitAlerts[0].text}). Redirected to ${best.exit.label} (${best.exit.side}).`;
    }
  }

  return {
    recommendedExit: {
      label: best.exit.label,
      side: best.exit.side,
      coords: { lat: best.exit.lat, lng: best.exit.lng },
      hasLift: best.exit.hasLift,
      reason: reasons.join(' · '),
    },
    liveExitWarnings: stationAlerts,
    alternateExitSuggestion,
  };
}

// ============================================================================
// UNIVERSAL SPATIAL PMPML BUS MATCHER (GTFS + BUNDLED METRO SHUTTLES)
// ============================================================================

interface RawBusCandidate {
  route: PmpmlRouteRecord;
  originIdx: number;
  destIdx: number;
  originStop: PmpmlStop;
  originWalkMeters: number;
  dropStop: PmpmlStop;
  dropStraightKm: number;
  stopsCount: number;
}

function extractBusLegGeometry(
  route: PmpmlRouteRecord,
  originIdx: number,
  destIdx: number,
  index: PmpmlGtfsIndex
): [number, number][] {
  const stopPts: [number, number][] = [];
  const start = Math.max(0, Math.min(originIdx, destIdx));
  const end = Math.min(route.stopIds.length - 1, Math.max(originIdx, destIdx));
  for (let i = start; i <= end; i += 1) {
    const st = index.stops[route.stopIds[i]];
    if (st && Number.isFinite(st.lat) && Number.isFinite(st.lng)) {
      stopPts.push([st.lat, st.lng]);
    }
  }

  // Prefer official road-snapped GTFS route shape sliced strictly between originStop and dropStop
  const shape = route.shape;
  const originStop = index.stops[route.stopIds[originIdx]];
  const dropStop = index.stops[route.stopIds[destIdx]];
  if (shape && shape.length >= 2 && originIdx < destIdx && originStop && dropStop) {
    const maxStopIdx = Math.max(1, route.stopIds.length - 1);
    const originFrac = originIdx / maxStopIdx;
    const destFrac = destIdx / maxStopIdx;
    const maxShapeIdx = Math.max(1, shape.length - 1);

    let bestStartIdx = -1;
    let bestStartScore = Infinity;
    let bestStartDist = Infinity;
    for (let i = 0; i < shape.length; i += 1) {
      const d = haversineKm({ lat: shape[i][0], lng: shape[i][1] }, originStop);
      const fracPenalty = Math.abs(i / maxShapeIdx - originFrac) * 0.08;
      const score = d + fracPenalty;
      if (score < bestStartScore) {
        bestStartScore = score;
        bestStartDist = d;
        bestStartIdx = i;
      }
    }

    if (bestStartIdx !== -1 && bestStartDist <= 0.45) {
      let bestEndIdx = -1;
      let bestEndScore = Infinity;
      let bestEndDist = Infinity;
      for (let i = bestStartIdx; i < shape.length; i += 1) {
        const d = haversineKm({ lat: shape[i][0], lng: shape[i][1] }, dropStop);
        const fracPenalty = Math.abs(i / maxShapeIdx - destFrac) * 0.08;
        const score = d + fracPenalty;
        if (score < bestEndScore) {
          bestEndScore = score;
          bestEndDist = d;
          bestEndIdx = i;
        }
      }

      if (bestEndIdx > bestStartIdx && bestEndDist <= 0.45) {
        const sliced: [number, number][] = shape
          .slice(bestStartIdx, bestEndIdx + 1)
          .map(([lat, lng]) => [lat, lng]);
        const anchored = anchorPolylineEndpoints(sliced, originStop, dropStop) ?? sliced;
        const stopPolyKm = computePolylineKm(stopPts);
        const slicedKm = computePolylineKm(anchored);
        if (
          anchored.length >= 2 &&
          (stopPolyKm <= 0.05 || slicedKm <= Math.max(stopPolyKm * 1.9 + 0.6, 1.5))
        ) {
          return anchored;
        }
      }
    }
  }

  return stopPts;
}

function computePolylineKm(points: [number, number][]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineKm(
      { lat: points[i - 1][0], lng: points[i - 1][1] },
      { lat: points[i][0], lng: points[i][1] }
    );
  }
  return total;
}

function isRatraniNightRoute(routeNumber: string): boolean {
  return /RATRANI/i.test(routeNumber);
}

function isShuttleOrFeederRoute(routeNumber: string, isMetroFeeder?: boolean): boolean {
  return Boolean(isMetroFeeder) || /^(METRO|MS-|M\d|SHUTTLE)/i.test(routeNumber.trim());
}

function sortPmpmlRouteNumbers(nums: string[]): string[] {
  const unique = Array.from(new Set(nums.map((n) => n.trim()).filter(Boolean)));
  return unique.sort((a, b) => {
    const aShuttle = isShuttleOrFeederRoute(a);
    const bShuttle = isShuttleOrFeederRoute(b);
    if (aShuttle !== bShuttle) return aShuttle ? 1 : -1;
    const aNight = isRatraniNightRoute(a);
    const bNight = isRatraniNightRoute(b);
    if (aNight !== bNight) return aNight ? 1 : -1;
    const aMatch = /^(\d+)([A-Za-z]*)$/.exec(a);
    const bMatch = /^(\d+)([A-Za-z]*)$/.exec(b);
    if (aMatch && bMatch) {
      const diff = Number(aMatch[1]) - Number(bMatch[1]);
      if (diff !== 0) return diff;
      return aMatch[2].localeCompare(bMatch[2]);
    }
    if (aMatch) return -1;
    if (bMatch) return 1;
    return a.localeCompare(b);
  });
}

function searchDirectGtfsRoutes(
  boardingPoint: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  originRadiusKm: number,
  destRadiusKm: number
): RawBusCandidate[] {
  const allStops = Object.values(index.stops);
  if (allStops.length === 0 || index.routes.length === 0) return [];

  const originStopDist = new Map<string, number>();
  const destStopDist = new Map<string, number>();

  for (const stop of allStops) {
    const oKm = haversineKm(boardingPoint, stop);
    if (oKm <= originRadiusKm) {
      originStopDist.set(stop.id, Math.round(oKm * 1000));
    }
    const dKm = haversineKm(destinationCoords, stop);
    if (dKm <= destRadiusKm) {
      destStopDist.set(stop.id, dKm);
    }
  }

  if (originStopDist.size === 0 || destStopDist.size === 0) return [];

  const bestPerRoute = new Map<string, RawBusCandidate>();
  for (const route of index.routes) {
    let bestOriginIdx = -1;
    let bestOriginMeters = Infinity;
    for (let i = 0; i < route.stopIds.length; i += 1) {
      const m = originStopDist.get(route.stopIds[i]);
      if (m !== undefined && m < bestOriginMeters) {
        bestOriginMeters = m;
        bestOriginIdx = i;
      }
    }
    if (bestOriginIdx === -1) continue;

    let bestDestIdx = -1;
    let bestDropKm = Infinity;
    for (let j = bestOriginIdx + 1; j < route.stopIds.length; j += 1) {
      const d = destStopDist.get(route.stopIds[j]);
      if (d !== undefined && d < bestDropKm) {
        bestDropKm = d;
        bestDestIdx = j;
      }
    }
    if (bestDestIdx === -1) continue;

    const originStop = index.stops[route.stopIds[bestOriginIdx]];
    const dropStop = index.stops[route.stopIds[bestDestIdx]];
    if (!originStop || !dropStop) continue;

    const key = route.routeNumber.toUpperCase();
    const existing = bestPerRoute.get(key);
    const score = bestOriginMeters / 1000 + bestDropKm;
    const existingScore = existing ? existing.originWalkMeters / 1000 + existing.dropStraightKm : Infinity;
    if (!existing || score < existingScore) {
      bestPerRoute.set(key, {
        route,
        originIdx: bestOriginIdx,
        destIdx: bestDestIdx,
        originStop,
        originWalkMeters: bestOriginMeters,
        dropStop,
        dropStraightKm: bestDropKm,
        stopsCount: bestDestIdx - bestOriginIdx,
      });
    }
  }

  return [...bestPerRoute.values()].sort((a, b) => {
    const scoreA = a.originWalkMeters / 1000 + a.dropStraightKm;
    const scoreB = b.originWalkMeters / 1000 + b.dropStraightKm;
    if (Math.abs(scoreA - scoreB) > 0.15) return scoreA - scoreB;
    return (b.route.isMetroFeeder ? 1 : 0) - (a.route.isMetroFeeder ? 1 : 0);
  });
}

type DirectBusTier = 'exact' | 'nearby' | 'outer_corridor';

function filterDaytimeCandidates(
  candidates: RawBusCandidate[],
  isDaytime: boolean
): RawBusCandidate[] {
  if (!isDaytime) return candidates;
  return candidates.filter((c) => !isRatraniNightRoute(c.route.routeNumber));
}

/**
 * Adaptive tiered Pune-wide direct PMPML search:
 * - Tier 1 ('exact'): <= 450 m origin walk & <= 450 m drop walk. Stops immediately if matched!
 * - Tier 2 ('nearby'): <= 750 m origin & drop — ONLY when Tier 1 returns 0 direct buses.
 * - Tier 3 ('outer_corridor'): <= 1.2 km origin & <= 1.5 km drop — ONLY when Tiers 1 & 2 are empty,
 *   allowOuterCorridor is true, and straight-line trip distance >= 2.5 km.
 * Never mixes farther-tier buses when closer direct buses exist.
 */
function searchTieredDirectGtfsRoutes(
  boardingPoint: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  options: { allowOuterCorridor: boolean; isDaytime: boolean }
): { tier: DirectBusTier; candidates: RawBusCandidate[] } {
  const tier1Raw = searchDirectGtfsRoutes(boardingPoint, destinationCoords, index, 0.45, 0.45);
  const tier1Day = filterDaytimeCandidates(tier1Raw, options.isDaytime);
  if (tier1Day.length > 0) {
    return { tier: 'exact', candidates: tier1Day };
  }

  const tier2Raw = searchDirectGtfsRoutes(boardingPoint, destinationCoords, index, 0.75, 0.75);
  const tier2Day = filterDaytimeCandidates(tier2Raw, options.isDaytime);
  if (tier2Day.length > 0) {
    return { tier: 'nearby', candidates: tier2Day };
  }

  const straightKm = haversineKm(boardingPoint, destinationCoords);
  if (options.allowOuterCorridor && straightKm >= 2.5) {
    const tier3Raw = searchDirectGtfsRoutes(boardingPoint, destinationCoords, index, 1.2, 1.5);
    const tier3Day = filterDaytimeCandidates(tier3Raw, options.isDaytime);
    if (tier3Day.length > 0) {
      return { tier: 'outer_corridor', candidates: tier3Day };
    }
    if (tier3Raw.length > 0) {
      return { tier: 'outer_corridor', candidates: tier3Raw };
    }
  }

  if (tier1Raw.length > 0) return { tier: 'exact', candidates: tier1Raw };
  if (tier2Raw.length > 0) return { tier: 'nearby', candidates: tier2Raw };
  return { tier: 'exact', candidates: [] };
}

async function enrichBusCandidates(
  candidates: RawBusCandidate[],
  boardingPoint: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  routedLimit = 3
): Promise<PmpmlBusMatch[]> {
  return Promise.all(
    candidates.map(async (c, idx): Promise<PmpmlBusMatch> => {
      const busRouteGeometry = extractBusLegGeometry(c.route, c.originIdx, c.destIdx, index);
      const hasRoadShape = Boolean(c.route.shape && c.route.shape.length >= 2 && busRouteGeometry.length >= 4);
      const polyKm = computePolylineKm(busRouteGeometry);
      const busDistanceKm = Math.max(
        0.6,
        Math.round(
          (polyKm > 0.2
            ? hasRoadShape
              ? polyKm
              : polyKm * 1.08
            : haversineKm(c.originStop, c.dropStop) * 1.28) * 10
        ) / 10
      );
      const estimatedRideMin = Math.max(4, Math.round((busDistanceKm / 18) * 60 + c.stopsCount * 0.45));

      if (idx < routedLimit) {
        const [walkToDest, walkToBoard, busDriveRoad] = await Promise.all([
          getRoutedDistance(c.dropStop, destinationCoords, 'walking'),
          c.originWalkMeters > 20
            ? getRoutedDistance(boardingPoint, c.originStop, 'walking')
            : Promise.resolve(null),
          !hasRoadShape && haversineKm(c.originStop, c.dropStop) >= 0.25
            ? getRoutedDistance(c.originStop, c.dropStop, 'driving')
            : Promise.resolve(null),
        ]);
        const finalBusGeom = hasRoadShape
          ? busRouteGeometry
          : busDriveRoad?.geometry && busDriveRoad.geometry.length >= 2
            ? anchorPolylineEndpoints(busDriveRoad.geometry, c.originStop, c.dropStop)
            : busRouteGeometry.length >= 2
              ? busRouteGeometry
              : undefined;
        return {
          routeNumber: c.route.routeNumber,
          routeName: c.route.routeName,
          isMetroFeeder: Boolean(c.route.isMetroFeeder),
          boardingStopName: c.originStop.name,
          boardingStopCoords: { lat: c.originStop.lat, lng: c.originStop.lng },
          boardingWalkMeters: walkToBoard?.distanceMeters ?? c.originWalkMeters,
          boardingWalkGeometry: anchorPolylineEndpoints(
            walkToBoard?.geometry,
            boardingPoint,
            c.originStop
          ),
          dropStopName: c.dropStop.name,
          dropStopCoords: { lat: c.dropStop.lat, lng: c.dropStop.lng },
          stopsCount: c.stopsCount,
          busDistanceKm,
          estimatedRideMin,
          estimatedFareInr: calculatePmpmlStageFare(busDistanceKm, false),
          busRouteGeometry: finalBusGeom,
          walkToDestinationKm: walkToDest.distanceKm,
          walkToDestinationMin: walkToDest.durationMin,
          walkGeometry: anchorPolylineEndpoints(
            walkToDest.geometry,
            c.dropStop,
            destinationCoords
          ),
          frequencyText: c.route.frequencyText?.trim() || '',
        };
      }
      const walkKm = Math.max(
        0.1,
        Math.round(haversineKm(c.dropStop, destinationCoords) * 1.2 * 10) / 10
      );
      return {
        routeNumber: c.route.routeNumber,
        routeName: c.route.routeName,
        isMetroFeeder: Boolean(c.route.isMetroFeeder),
        boardingStopName: c.originStop.name,
        boardingStopCoords: { lat: c.originStop.lat, lng: c.originStop.lng },
        boardingWalkMeters: c.originWalkMeters,
        dropStopName: c.dropStop.name,
        dropStopCoords: { lat: c.dropStop.lat, lng: c.dropStop.lng },
        stopsCount: c.stopsCount,
        busDistanceKm,
        estimatedRideMin,
        estimatedFareInr: calculatePmpmlStageFare(busDistanceKm, false),
        busRouteGeometry: busRouteGeometry.length >= 2 ? busRouteGeometry : undefined,
        walkToDestinationKm: walkKm,
        walkToDestinationMin: Math.max(1, Math.round((walkKm / 4.8) * 60)),
        frequencyText: c.route.frequencyText?.trim() || '',
      };
    })
  );
}

export const GOOGLE_TRANSIT_FINAL_WALK_TRIGGER_KM = 1.2;
export const HARD_TRIP_LOCAL_WALK_THRESHOLD_KM = 1.5;
export const VIABLE_LOCAL_TRANSIT_DROP_WALK_KM = 1.2;

export interface HardTripEvaluation {
  isHardTrip: boolean;
  reason: 'excessive_local_walk' | 'no_viable_local_transit' | 'easy_local_route';
  localBestTotalWalkKm: number;
  hasViableLocalTransitWithin1_2Km: boolean;
}

/**
 * Evaluates whether GharTak's local Metro + PMPML GTFS engine already produced an easy route,
 * or whether the trip is genuinely HARD enough to justify calling Google Transit API:
 *  - Total local walking across all legs exceeds 1.5 km, OR
 *  - Local Metro + PMPML GTFS finds 0 viable transit matches within 1.2 km of destination.
 */
export function evaluateHardTripForGoogleTransit(params: {
  skipMetro: boolean;
  directWalkKm: number;
  metroTotalWalkKm?: number | null;
  metroDropWalkKm?: number | null;
  busItineraries: Array<{ walkToFirstStopKm: number; walkFromLastStopKm: number }>;
}): HardTripEvaluation {
  const walkCandidates: number[] = [];
  let hasViableWithin1_2Km = false;

  if (
    !params.skipMetro &&
    typeof params.metroTotalWalkKm === 'number' &&
    Number.isFinite(params.metroTotalWalkKm)
  ) {
    walkCandidates.push(params.metroTotalWalkKm);
    if (
      typeof params.metroDropWalkKm === 'number' &&
      params.metroDropWalkKm <= VIABLE_LOCAL_TRANSIT_DROP_WALK_KM
    ) {
      hasViableWithin1_2Km = true;
    }
  }

  for (const it of params.busItineraries) {
    const totalWalk = Math.round((it.walkToFirstStopKm + it.walkFromLastStopKm) * 100) / 100;
    walkCandidates.push(totalWalk);
    if (it.walkFromLastStopKm <= VIABLE_LOCAL_TRANSIT_DROP_WALK_KM) {
      hasViableWithin1_2Km = true;
    }
  }

  const localBestTotalWalkKm =
    walkCandidates.length > 0
      ? Math.round(Math.min(...walkCandidates) * 100) / 100
      : Math.round(params.directWalkKm * 100) / 100;

  if (!hasViableWithin1_2Km) {
    return {
      isHardTrip: true,
      reason: 'no_viable_local_transit',
      localBestTotalWalkKm,
      hasViableLocalTransitWithin1_2Km: false,
    };
  }

  if (localBestTotalWalkKm > HARD_TRIP_LOCAL_WALK_THRESHOLD_KM) {
    return {
      isHardTrip: true,
      reason: 'excessive_local_walk',
      localBestTotalWalkKm,
      hasViableLocalTransitWithin1_2Km: true,
    };
  }

  return {
    isHardTrip: false,
    reason: 'easy_local_route',
    localBestTotalWalkKm,
    hasViableLocalTransitWithin1_2Km: true,
  };
}

/**
 * Strict "Must Beat Local" Comparison:
 * Only accept & display a Google Transit-badged leg when it reduces total walking by >= 0.3 km
 * OR cuts total travel time by >= 15% compared to GharTak's winning local plan.
 */
export function shouldAcceptGoogleTransitItinerary(params: {
  googleTotalWalkKm: number;
  localBestTotalWalkKm: number;
  googleDurationMin?: number;
  localBestDurationMin?: number;
}): boolean {
  return shouldAcceptGoogleTransitVsLocal(params);
}

/**
 * Legacy helper retained for targeted unit checks.
 */
export function shouldTriggerGoogleTransit(params: {
  directCount: number;
  bestFinalWalkKm: number | null;
}): boolean {
  if (params.directCount <= 0) {
    return true;
  }
  return params.bestFinalWalkKm !== null && params.bestFinalWalkKm > GOOGLE_TRANSIT_FINAL_WALK_TRIGGER_KM;
}

interface GoogleTransitStep {
  distanceMeters?: number;
  transitDetails?: {
    stopDetails?: {
      departureStop?: { name?: string; location?: { latLng?: { latitude?: number; longitude?: number } } };
      arrivalStop?: { name?: string; location?: { latLng?: { latitude?: number; longitude?: number } } };
      departureTime?: string;
      arrivalTime?: string;
    };
    transitLine?: {
      name?: string;
      nameShort?: string;
      vehicle?: { type?: string };
    };
    stopCount?: number;
  };
}

interface GoogleTransitRoutesResponse {
  routes?: Array<{
    distanceMeters?: number;
    duration?: string;
    legs?: Array<{
      steps?: GoogleTransitStep[];
    }>;
  }>;
}

export interface FetchGoogleTransitOptions {
  apiKey?: string;
  nowMs?: number;
  clientKey?: string;
  fetchImpl?: typeof fetch;
}

export interface GoogleTransitFetchMetaResult {
  itinerary: DirectBusItinerary | null;
  quotaDeniedReason?: 'daily_cap_reached' | 'circuit_open' | 'client_cooldown' | 'client_hourly_cap';
  missingApiKey?: boolean;
}

function parseStepRideMinutes(step: GoogleTransitStep, distKm: number): number {
  const depIso = step.transitDetails?.stopDetails?.departureTime;
  const arrIso = step.transitDetails?.stopDetails?.arrivalTime;
  if (depIso && arrIso) {
    const depMs = Date.parse(depIso);
    const arrMs = Date.parse(arrIso);
    if (Number.isFinite(depMs) && Number.isFinite(arrMs) && arrMs > depMs) {
      return Math.max(3, Math.round((arrMs - depMs) / 60000));
    }
  }
  return Math.max(4, Math.round((distKm / 18) * 60));
}

function convertDirectGoogleItineraryToPmpmlMatch(
  itinerary: DirectBusItinerary,
  originCoords: LatLng,
  destCoords: LatLng
): PmpmlBusMatch | null {
  const leg = itinerary.legs[0];
  if (!leg) return null;
  const boardingWalkMeters = Math.max(
    40,
    Math.round(
      itinerary.walkToFirstStopKm > 0
        ? itinerary.walkToFirstStopKm * 1000
        : haversineKm(originCoords, leg.boardingStopCoords) * 1000
    )
  );
  const walkToDestKm =
    itinerary.walkFromLastStopKm > 0
      ? itinerary.walkFromLastStopKm
      : Math.round(haversineKm(leg.dropStopCoords, destCoords) * 100) / 100;

  return {
    routeNumber: leg.routeNumber,
    routeName: leg.routeName,
    isAc: leg.isAc,
    isMetroFeeder: leg.isMetroFeeder,
    boardingStopName: leg.boardingStopName,
    boardingStopCoords: leg.boardingStopCoords,
    boardingWalkMeters,
    dropStopName: leg.dropStopName,
    dropStopCoords: leg.dropStopCoords,
    stopsCount: leg.stopsCount,
    busDistanceKm: leg.busDistanceKm,
    estimatedRideMin: leg.estimatedRideMin,
    estimatedFareInr: leg.estimatedFareInr,
    walkToDestinationKm: walkToDestKm,
    walkToDestinationMin: Math.max(1, Math.round((walkToDestKm / 4.8) * 60)),
    frequencyText: leg.frequencyText,
    source: 'google_transit',
  };
}

/**
 * Fetches a verified transit bus route from Google Routes API v2 locked strictly
 * to the Essentials SKU (10,000 free calls/month) and guarded by the 4-layer
 * zero-caching budget guard (in-flight dedup, per-client 45s/5hr limits,
 * 275/day America/Los_Angeles cap, circuit breaker).
 */
export async function fetchGoogleTransitBusItineraryWithMeta(
  origin: LatLng,
  destination: LatLng,
  options: FetchGoogleTransitOptions = {}
): Promise<GoogleTransitFetchMetaResult> {
  const googleKey =
    options.apiKey !== undefined
      ? options.apiKey.trim()
      : (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (!googleKey) {
    return { itinerary: null, missingApiKey: true };
  }

  const nowMs = options.nowMs ?? Date.now();
  const fetchFn = options.fetchImpl ?? fetch;
  const coalesceKey = buildGoogleTransitCoalesceKey(origin, destination, nowMs);

  return coalesceInFlightGoogleTransit(coalesceKey, async () => {
    const quota = consumeGoogleRoutesTransitQuota(nowMs, {
      clientKey: options.clientKey,
      pairKey: coalesceKey,
    });
    if (!quota.allowed) {
      return { itinerary: null, quotaDeniedReason: quota.reason };
    }

    try {
      const res = await fetchFn('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': GOOGLE_ROUTES_ESSENTIALS_FIELD_MASK,
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
          destination: {
            location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
          },
          travelMode: 'TRANSIT',
          transitPreferences: {
            allowedTravelModes: ['BUS'],
          },
          computeAlternativeRoutes: false,
        }),
        signal: AbortSignal.timeout(4500),
      });

      if (res.status === 429 || res.status === 403 || res.status === 400) {
        tripGoogleRoutesCircuitBreaker(undefined, nowMs);
        return { itinerary: null, quotaDeniedReason: 'circuit_open' };
      }
      if (!res.ok) return { itinerary: null };

      const data = (await res.json()) as GoogleTransitRoutesResponse;
      const route = data.routes?.[0];
      const steps = route?.legs?.[0]?.steps ?? [];
      const transitStepIndices: number[] = [];
      for (let i = 0; i < steps.length; i += 1) {
        if (steps[i]?.transitDetails) {
          transitStepIndices.push(i);
        }
      }
      if (transitStepIndices.length === 0 || transitStepIndices.length > 2) return { itinerary: null };

      const legs: DirectBusLeg[] = [];
      for (const idx of transitStepIndices) {
        const step = steps[idx];
        const td = step.transitDetails;
        const dep = td?.stopDetails?.departureStop;
        const arr = td?.stopDetails?.arrivalStop;
        const depLat = dep?.location?.latLng?.latitude;
        const depLng = dep?.location?.latLng?.longitude;
        const arrLat = arr?.location?.latLng?.latitude;
        const arrLng = arr?.location?.latLng?.longitude;
        if (
          typeof depLat !== 'number' ||
          typeof depLng !== 'number' ||
          typeof arrLat !== 'number' ||
          typeof arrLng !== 'number'
        ) {
          continue;
        }
        const distKm = Math.max(0.6, Math.round(((step.distanceMeters ?? 2000) / 1000) * 10) / 10);
        const routeNum = (td?.transitLine?.nameShort || td?.transitLine?.name || 'PMPML').trim();
        legs.push({
          routeNumber: routeNum,
          routeName: td?.transitLine?.name || `PMPML ${routeNum}`,
          isMetroFeeder: /^MS-|^M\d/i.test(routeNum),
          boardingStopName: dep?.name || 'Boarding Stop',
          boardingStopCoords: { lat: depLat, lng: depLng },
          dropStopName: arr?.name || 'Drop Stop',
          dropStopCoords: { lat: arrLat, lng: arrLng },
          stopsCount: Math.max(1, td?.stopCount ?? 4),
          busDistanceKm: distKm,
          estimatedRideMin: parseStepRideMinutes(step, distKm),
          estimatedFareInr: calculatePmpmlStageFare(distKm, false),
          frequencyText: 'Google Transit schedule',
          timingRole: legs.length === 0 ? 'immediate' : 'downstream',
        });
      }

      if (legs.length === 0) return { itinerary: null };

      const firstTransitIdx = transitStepIndices[0];
      const lastTransitIdx = transitStepIndices[transitStepIndices.length - 1];
      let walkToMeters = 0;
      for (let i = 0; i < firstTransitIdx; i += 1) {
        walkToMeters += steps[i]?.distanceMeters ?? 0;
      }
      let walkFromMeters = 0;
      for (let i = lastTransitIdx + 1; i < steps.length; i += 1) {
        walkFromMeters += steps[i]?.distanceMeters ?? 0;
      }

      const walkToKm =
        walkToMeters > 0
          ? Math.round((walkToMeters / 1000) * 100) / 100
          : Math.round(haversineKm(origin, legs[0].boardingStopCoords) * 100) / 100;
      const walkFromKm =
        walkFromMeters > 0
          ? Math.round((walkFromMeters / 1000) * 100) / 100
          : Math.round(haversineKm(legs[legs.length - 1].dropStopCoords, destination) * 100) / 100;

      const totalSec = parseInt(String(route?.duration || '1200').replace('s', ''), 10) || 1200;
      const totalFareInr = legs.reduce((acc, l) => acc + l.estimatedFareInr, 0);
      const kind = legs.length === 1 ? 'direct' : 'one_transfer';

      let realTransferWaitMin: number | undefined;
      if (kind === 'one_transfer' && transitStepIndices.length >= 2) {
        const leg1Arr = steps[transitStepIndices[0]]?.transitDetails?.stopDetails?.arrivalTime;
        const leg2Dep = steps[transitStepIndices[1]]?.transitDetails?.stopDetails?.departureTime;
        if (leg1Arr && leg2Dep) {
          const arrMs = Date.parse(leg1Arr);
          const depMs = Date.parse(leg2Dep);
          if (Number.isFinite(arrMs) && Number.isFinite(depMs) && depMs >= arrMs) {
            realTransferWaitMin = Math.max(1, Math.round((depMs - arrMs) / 60000));
          }
        }
      }

      return {
        itinerary: {
          kind,
          headline:
            kind === 'direct'
              ? `Direct PMPML ${legs[0].routeNumber} · ₹${totalFareInr}`
              : `PMPML ${legs[0].routeNumber} → ${legs[1].routeNumber} · ₹${totalFareInr}`,
          legs,
          transferStopName: kind === 'one_transfer' ? legs[0].dropStopName : undefined,
          transferStopCoords: kind === 'one_transfer' ? legs[0].dropStopCoords : undefined,
          transferWaitMin: realTransferWaitMin,
          walkToFirstStopKm: walkToKm,
          walkToFirstStopMin: Math.max(1, Math.round((walkToKm / 4.8) * 60)),
          walkFromLastStopKm: walkFromKm,
          walkFromLastStopMin: Math.max(1, Math.round((walkFromKm / 4.8) * 60)),
          totalFareInr,
          totalDurationMin: Math.max(6, Math.round(totalSec / 60)),
          totalDistanceKm: Math.round(((route?.distanceMeters ?? 3000) / 1000) * 10) / 10,
          source: 'google_transit',
        },
      };
    } catch {
      return { itinerary: null };
    }
  });
}

export async function fetchGoogleTransitBusItinerary(
  origin: LatLng,
  destination: LatLng,
  options: FetchGoogleTransitOptions = {}
): Promise<DirectBusItinerary | null> {
  const res = await fetchGoogleTransitBusItineraryWithMeta(origin, destination, options);
  return res.itinerary;
}

/**
 * Standalone 1-Transfer (Switch Bus) GTFS itinerary matcher.
 * Finds verified Bus 1 -> Transfer Stop -> Bus 2 routes with official road-snapped GTFS shapes for both legs.
 * Used both for the dedicated "Switch Bus" sub-tab under Direct Bus AND for Metro Step 1 / Step 3 fallback
 * whenever no direct PMPML bus reaches the station or destination.
 */
async function findOneTransferPmpmlItineraries(
  originCoords: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  options: {
    excludeRouteNumbers?: Set<string>;
    originRadiusKm?: number;
    destRadiusKm?: number;
    maxResults?: number;
    isDaytime?: boolean;
    nowMs?: number;
  } = {}
): Promise<DirectBusItinerary[]> {
  const straightKm = haversineKm(originCoords, destinationCoords);
  if (straightKm < 0.7 || index.routes.length === 0) return [];

  const maxResults = options.maxResults ?? 3;
  const isDaytime = options.isDaytime ?? true;
  const nowMs = options.nowMs ?? Date.now();
  const exclude = options.excludeRouteNumbers ?? new Set<string>();

  const runPass = (oRadKm: number, dRadKm: number) => {
    const originStopDist = new Map<string, number>();
    const destStopDist = new Map<string, number>();
    for (const stop of Object.values(index.stops)) {
      const oKm = haversineKm(originCoords, stop);
      if (oKm <= oRadKm) originStopDist.set(stop.id, oKm);
      const dKm = haversineKm(destinationCoords, stop);
      if (dKm <= dRadKm) destStopDist.set(stop.id, dKm);
    }
    if (originStopDist.size === 0 || destStopDist.size === 0) return [];

    const originRoutes: Array<{ route: PmpmlRouteRecord; oIdx: number; oWalkKm: number }> = [];
    const destRoutesByStop = new Map<
      string,
      Array<{ route: PmpmlRouteRecord; tIdx: number; dIdx: number; dWalkKm: number }>
    >();

    for (const route of index.routes) {
      if (!route.routeId || route.stopIds.length < 2) continue;
      if (isDaytime && isRatraniNightRoute(route.routeNumber)) continue;
      if (exclude.has(route.routeNumber.trim().toUpperCase())) continue;

      let bestOIdx = -1;
      let bestOWalk = Infinity;
      let bestDIdx = -1;
      let bestDWalk = Infinity;

      for (let i = 0; i < route.stopIds.length; i += 1) {
        const sid = route.stopIds[i];
        const ow = originStopDist.get(sid);
        if (ow !== undefined && ow < bestOWalk) {
          bestOWalk = ow;
          bestOIdx = i;
        }
        const dw = destStopDist.get(sid);
        if (dw !== undefined && dw < bestDWalk) {
          bestDWalk = dw;
          bestDIdx = i;
        }
      }

      if (bestOIdx !== -1 && bestOIdx < route.stopIds.length - 1) {
        originRoutes.push({ route, oIdx: bestOIdx, oWalkKm: bestOWalk });
      }
      if (bestDIdx > 0) {
        for (let t = 0; t < bestDIdx; t += 1) {
          const sid = route.stopIds[t];
          let arr = destRoutesByStop.get(sid);
          if (!arr) {
            arr = [];
            destRoutesByStop.set(sid, arr);
          }
          if (arr.length < 18) {
            arr.push({ route, tIdx: t, dIdx: bestDIdx, dWalkKm: bestDWalk });
          }
        }
      }
    }

    originRoutes.sort((a, b) => a.oWalkKm - b.oWalkKm);

    interface TransferCandidate {
      r1: PmpmlRouteRecord;
      oIdx: number;
      t1Idx: number;
      oWalkKm: number;
      r2: PmpmlRouteRecord;
      t2Idx: number;
      dIdx: number;
      dWalkKm: number;
      transferStop: PmpmlStop;
      totalBusKm: number;
      score: number;
    }

    const bestTransferByPair = new Map<string, TransferCandidate>();
    const maxAllowedBusKm = Math.max(4.5, straightKm * 2.1 + 1.5);

    for (const orItem of originRoutes.slice(0, 80)) {
      for (let t1 = orItem.oIdx + 1; t1 < orItem.route.stopIds.length; t1 += 1) {
        const transferStopId = orItem.route.stopIds[t1];
        const secondLegs = destRoutesByStop.get(transferStopId);
        if (!secondLegs) continue;
        const transferStop = index.stops[transferStopId];
        const originStop = index.stops[orItem.route.stopIds[orItem.oIdx]];
        if (!transferStop || !originStop || originStop.id === transferStop.id) continue;

        for (const sl of secondLegs) {
          if (sl.route.routeNumber.trim().toUpperCase() === orItem.route.routeNumber.trim().toUpperCase()) {
            continue;
          }
          const dropStop = index.stops[sl.route.stopIds[sl.dIdx]];
          if (!dropStop || dropStop.id === transferStop.id || dropStop.id === originStop.id) continue;

          const leg1Km = haversineKm(originStop, transferStop) * 1.25;
          const leg2Km = haversineKm(transferStop, dropStop) * 1.25;
          if (leg1Km < 0.45 || leg2Km < 0.45) continue;
          const totalBusKm = leg1Km + leg2Km;
          if (totalBusKm > maxAllowedBusKm) continue;

          const score = totalBusKm + (orItem.oWalkKm + sl.dWalkKm) * 4.5;
          const pairKey = `${orItem.route.routeNumber.toUpperCase()}->${sl.route.routeNumber.toUpperCase()}`;
          const existing = bestTransferByPair.get(pairKey);
          if (!existing || score < existing.score) {
            bestTransferByPair.set(pairKey, {
              r1: orItem.route,
              oIdx: orItem.oIdx,
              t1Idx: t1,
              oWalkKm: orItem.oWalkKm,
              r2: sl.route,
              t2Idx: sl.tIdx,
              dIdx: sl.dIdx,
              dWalkKm: sl.dWalkKm,
              transferStop,
              totalBusKm,
              score,
            });
          }
        }
      }
    }

    return [...bestTransferByPair.values()]
      .sort((a, b) => a.score - b.score)
      .slice(0, maxResults);
  };

  let topTransfers = runPass(options.originRadiusKm ?? 0.5, options.destRadiusKm ?? 0.5);
  if (topTransfers.length === 0) {
    topTransfers = runPass(0.75, 0.75);
  }

  if (topTransfers.length > 0) {
    await ensureFreshLiveFeedForPlanner(nowMs);
  }

  const results: DirectBusItinerary[] = [];
  for (const tr of topTransfers) {
    const oStop = index.stops[tr.r1.stopIds[tr.oIdx]];
    const dStop = index.stops[tr.r2.stopIds[tr.dIdx]];
    if (!oStop || !dStop || !tr.r1.routeId || !tr.r2.routeId) continue;

    const leg1Geom = extractBusLegGeometry(tr.r1, tr.oIdx, tr.t1Idx, index);
    const leg2Geom = extractBusLegGeometry(tr.r2, tr.t2Idx, tr.dIdx, index);
    const leg1PolyKm = computePolylineKm(leg1Geom);
    const leg2PolyKm = computePolylineKm(leg2Geom);
    const leg1Km = Math.max(
      0.6,
      Math.round((leg1PolyKm > 0.25 ? leg1PolyKm : haversineKm(oStop, tr.transferStop) * 1.25) * 10) / 10
    );
    const leg2Km = Math.max(
      0.6,
      Math.round((leg2PolyKm > 0.25 ? leg2PolyKm : haversineKm(tr.transferStop, dStop) * 1.25) * 10) / 10
    );
    const leg1Stops = Math.max(1, tr.t1Idx - tr.oIdx);
    const leg2Stops = Math.max(1, tr.dIdx - tr.t2Idx);
    const leg1Min = Math.max(4, Math.round((leg1Km / 18) * 60 + leg1Stops * 0.4));
    const leg2Min = Math.max(4, Math.round((leg2Km / 18) * 60 + leg2Stops * 0.4));
    const leg1Fare = calculatePmpmlStageFare(leg1Km, false);
    const leg2Fare = calculatePmpmlStageFare(leg2Km, false);
    const totalFareInr = leg1Fare + leg2Fare;

    const leg1HasRoadShape = Boolean(tr.r1.shape && tr.r1.shape.length >= 2 && leg1Geom.length >= 4);
    const leg2HasRoadShape = Boolean(tr.r2.shape && tr.r2.shape.length >= 2 && leg2Geom.length >= 4);

    const [walkStart, walkEnd, leg1Road, leg2Road] = await Promise.all([
      getRoutedDistance(originCoords, oStop, 'walking'),
      getRoutedDistance(dStop, destinationCoords, 'walking'),
      !leg1HasRoadShape && haversineKm(oStop, tr.transferStop) >= 0.25
        ? getRoutedDistance(oStop, tr.transferStop, 'driving')
        : Promise.resolve(null),
      !leg2HasRoadShape && haversineKm(tr.transferStop, dStop) >= 0.25
        ? getRoutedDistance(tr.transferStop, dStop, 'driving')
        : Promise.resolve(null),
    ]);
    const finalLeg1Geom = leg1HasRoadShape
      ? leg1Geom
      : leg1Road?.geometry && leg1Road.geometry.length >= 2
        ? anchorPolylineEndpoints(leg1Road.geometry, oStop, tr.transferStop)
        : leg1Geom;
    const finalLeg2Geom = leg2HasRoadShape
      ? leg2Geom
      : leg2Road?.geometry && leg2Road.geometry.length >= 2
        ? anchorPolylineEndpoints(leg2Road.geometry, tr.transferStop, dStop)
        : leg2Geom;

    // Check genuine live GPS availability on both legs — never invent fake waits
    const leg1Live = getLiveBusScheduleForCandidates({
      candidates: [
        {
          routeId: tr.r1.routeId,
          routeNumber: tr.r1.routeNumber,
          boardingStopId: oStop.id,
          dropStopId: tr.transferStop.id,
        },
      ],
      allVerifiedRouteNumbers: [tr.r1.routeNumber],
      nowMs,
    });

    const leg2LiveAll = getLiveBusScheduleForCandidates({
      candidates: [
        {
          routeId: tr.r2.routeId,
          routeNumber: tr.r2.routeNumber,
          boardingStopId: tr.transferStop.id,
          dropStopId: dStop.id,
        },
      ],
      allVerifiedRouteNumbers: [tr.r2.routeNumber],
      nowMs,
    });

    let liveTransferWaitMin: number | undefined;
    if (leg1Live.nextBus) {
      const arrivalAtTransferSec = leg1Live.nextBus.etaSec + leg1Min * 60;
      const connectingLeg2 = leg2LiveAll.liveArrivals.find(
        (b) => b.etaSec >= arrivalAtTransferSec + 60
      );
      if (connectingLeg2) {
        liveTransferWaitMin = Math.max(
          1,
          Math.round((connectingLeg2.etaSec - arrivalAtTransferSec) / 60)
        );
      }
    }

    const totalDurationMin =
      walkStart.durationMin +
      (leg1Live.nextBus?.etaMin ?? 0) +
      leg1Min +
      (liveTransferWaitMin ?? 0) +
      leg2Min +
      walkEnd.durationMin;

    results.push({
      kind: 'one_transfer',
      headline: `Bus ${tr.r1.routeNumber} → ${tr.r2.routeNumber} via ${tr.transferStop.name} · ₹${totalFareInr}`,
      legs: [
        {
          routeNumber: tr.r1.routeNumber,
          routeName: tr.r1.routeName,
          isMetroFeeder: Boolean(tr.r1.isMetroFeeder),
          boardingStopName: oStop.name,
          boardingStopCoords: { lat: oStop.lat, lng: oStop.lng },
          dropStopName: tr.transferStop.name,
          dropStopCoords: { lat: tr.transferStop.lat, lng: tr.transferStop.lng },
          stopsCount: leg1Stops,
          busDistanceKm: leg1Km,
          estimatedRideMin: leg1Min,
          estimatedFareInr: leg1Fare,
          frequencyText: leg1Live.nextBus
            ? `Next Bus ${leg1Live.nextBus.routeNumber} in ${leg1Live.nextBus.etaMin} min`
            : 'Live GPS unavailable',
          routeGeometry: finalLeg1Geom,
          liveSchedule: leg1Live,
        },
        {
          routeNumber: tr.r2.routeNumber,
          routeName: tr.r2.routeName,
          isMetroFeeder: Boolean(tr.r2.isMetroFeeder),
          boardingStopName: tr.transferStop.name,
          boardingStopCoords: { lat: tr.transferStop.lat, lng: tr.transferStop.lng },
          dropStopName: dStop.name,
          dropStopCoords: { lat: dStop.lat, lng: dStop.lng },
          stopsCount: leg2Stops,
          busDistanceKm: leg2Km,
          estimatedRideMin: leg2Min,
          estimatedFareInr: leg2Fare,
          frequencyText: leg2LiveAll.nextBus
            ? `Next Bus ${leg2LiveAll.nextBus.routeNumber} in ${leg2LiveAll.nextBus.etaMin} min`
            : 'Live GPS unavailable',
          routeGeometry: finalLeg2Geom,
          liveSchedule: leg2LiveAll,
        },
      ],
      transferStopName: tr.transferStop.name,
      transferStopCoords: { lat: tr.transferStop.lat, lng: tr.transferStop.lng },
      transferWaitMin: liveTransferWaitMin,
      walkToFirstStopKm: walkStart.distanceKm,
      walkToFirstStopMin: walkStart.durationMin,
      walkToFirstStopGeometry: anchorPolylineEndpoints(walkStart.geometry, originCoords, oStop),
      walkFromLastStopKm: walkEnd.distanceKm,
      walkFromLastStopMin: walkEnd.durationMin,
      walkFromLastStopGeometry: anchorPolylineEndpoints(walkEnd.geometry, dStop, destinationCoords),
      totalFareInr,
      totalDurationMin,
      totalDistanceKm: Math.round((walkStart.distanceKm + leg1Km + leg2Km + walkEnd.distanceKm) * 10) / 10,
      liveSchedule: leg1Live,
      source: 'pmpml_gtfs',
    });
  }

  return results;
}

/**
 * Finds BOTH Direct (single-bus, strictly tiered) AND 1-Transfer (Switch Bus) PMPML bus itineraries
 * cleanly separated for the two dedicated sub-tabs ("Direct Buses" and "Switch Bus").
 */
async function findDirectAndTransferPmpmlBuses(
  originCoords: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  nowIST: Date = new Date()
): Promise<{
  itineraries: DirectBusItinerary[];
  directItineraries: DirectBusItinerary[];
  transferItineraries: DirectBusItinerary[];
}> {
  const directItineraries: DirectBusItinerary[] = [];
  const { hour } = getISTParts(nowIST);
  const isDaytime = hour >= 6 && hour < 22;
  const nowMs = nowIST.getTime();

  // Sync genuine live GPS feed in parallel with initial spatial scan
  await ensureFreshLiveFeedForPlanner(nowMs);

  // 1. Adaptive tiered direct single-bus GTFS spatial match (never mixes farther stops when closer buses exist)
  const tieredDirect = searchTieredDirectGtfsRoutes(originCoords, destinationCoords, index, {
    allowOuterCorridor: true,
    isDaytime,
  });
  const activeDirect = tieredDirect.candidates;

  if (activeDirect.length > 0) {
    interface StopPairGroup {
      representative: RawBusCandidate;
      candidates: RawBusCandidate[];
      boardingNameKey: string;
      dropNameKey: string;
    }

    const groups: StopPairGroup[] = [];
    for (const cand of activeDirect) {
      const bKey = cand.originStop.name.trim().toLowerCase();
      const dKey = cand.dropStop.name.trim().toLowerCase();
      const existing = groups.find(
        (g) =>
          (g.boardingNameKey === bKey ||
            haversineKm(g.representative.originStop, cand.originStop) <= 0.18) &&
          (g.dropNameKey === dKey ||
            haversineKm(g.representative.dropStop, cand.dropStop) <= 0.18)
      );
      if (existing) {
        existing.candidates.push(cand);
        const repIsShuttle = isShuttleOrFeederRoute(
          existing.representative.route.routeNumber,
          existing.representative.route.isMetroFeeder
        );
        const candIsShuttle = isShuttleOrFeederRoute(
          cand.route.routeNumber,
          cand.route.isMetroFeeder
        );
        if (repIsShuttle && !candIsShuttle) {
          existing.representative = cand;
        }
      } else {
        groups.push({
          representative: cand,
          candidates: [cand],
          boardingNameKey: bKey,
          dropNameKey: dKey,
        });
      }
    }

    groups.sort((a, b) => {
      const aWalk = a.representative.originWalkMeters / 1000 + a.representative.dropStraightKm;
      const bWalk = b.representative.originWalkMeters / 1000 + b.representative.dropStraightKm;
      if (Math.abs(aWalk - bWalk) > 0.25) return aWalk - bWalk;
      const aOnlyShuttle = a.candidates.every((c) =>
        isShuttleOrFeederRoute(c.route.routeNumber, c.route.isMetroFeeder)
      );
      const bOnlyShuttle = b.candidates.every((c) =>
        isShuttleOrFeederRoute(c.route.routeNumber, c.route.isMetroFeeder)
      );
      if (aOnlyShuttle !== bOnlyShuttle) return aOnlyShuttle ? 1 : -1;
      return b.candidates.length - a.candidates.length;
    });

    const topGroups = groups.slice(0, 4);
    const enrichedReps = await enrichBusCandidates(
      topGroups.map((g) => g.representative),
      originCoords,
      destinationCoords,
      index,
      3
    );

    for (let i = 0; i < topGroups.length; i += 1) {
      const g = topGroups[i];
      const m = enrichedReps[i];
      const fallbackSortedNumbers = sortPmpmlRouteNumbers(
        g.candidates.map((c) => c.route.routeNumber)
      );

      const liveQueries: LiveBusCandidateQuery[] = g.candidates
        .filter((c) => Boolean(c.route.routeId))
        .map((c) => ({
          routeId: c.route.routeId!,
          routeNumber: c.route.routeNumber,
          boardingStopId: c.originStop.id,
          dropStopId: c.dropStop.id,
        }));

      const liveSchedule = getLiveBusScheduleForCandidates({
        candidates: liveQueries,
        allVerifiedRouteNumbers: fallbackSortedNumbers,
        nowMs,
      });

      // Live approaching buses ALWAYS lead in chronological arrival sequence; remaining verified routes follow as Live GPS unavailable
      const orderedRouteNumbers =
        liveSchedule.liveRouteNumbers.length > 0
          ? [...liveSchedule.liveRouteNumbers, ...liveSchedule.routesWithoutLiveGps]
          : fallbackSortedNumbers;

      const primaryRouteNumber =
        liveSchedule.nextBus?.routeNumber ?? orderedRouteNumbers[0] ?? m.routeNumber;
      const busDistKm = m.busDistanceKm;
      const busFareInr = calculatePmpmlStageFare(busDistKm, false);
      const walkToKm = Math.round((m.boardingWalkMeters / 1000) * 100) / 100;
      const walkToMin = Math.max(1, Math.round((walkToKm / 4.8) * 60));
      const rideMin = m.estimatedRideMin ?? Math.max(5, Math.round((busDistKm / 18) * 60));
      const realWaitMin = liveSchedule.nextBus?.etaMin ?? 0;
      const totalMin = walkToMin + realWaitMin + rideMin + m.walkToDestinationMin;
      const totalKm = Math.round((walkToKm + busDistKm + m.walkToDestinationKm) * 10) / 10;

      const headline =
        orderedRouteNumbers.length > 1
          ? `Direct PMPML ${orderedRouteNumbers.slice(0, 3).join(', ')}${orderedRouteNumbers.length > 3 ? ` +${orderedRouteNumbers.length - 3} more` : ''} · ₹${busFareInr}`
          : `Direct PMPML ${primaryRouteNumber} · ₹${busFareInr}`;

      directItineraries.push({
        kind: 'direct',
        directTier: tieredDirect.tier,
        headline,
        allRouteNumbers: orderedRouteNumbers,
        busCount: orderedRouteNumbers.length,
        legs: [
          {
            routeNumber: primaryRouteNumber,
            allRouteNumbers: orderedRouteNumbers,
            routeName: m.routeName,
            isAc: liveSchedule.nextBus ? m.isAc : m.isAc,
            isMetroFeeder: isShuttleOrFeederRoute(primaryRouteNumber, m.isMetroFeeder),
            boardingStopName: m.boardingStopName,
            boardingStopCoords: m.boardingStopCoords ?? originCoords,
            dropStopName: m.dropStopName,
            dropStopCoords: m.dropStopCoords,
            stopsCount: m.stopsCount,
            busDistanceKm: busDistKm,
            estimatedRideMin: rideMin,
            estimatedFareInr: busFareInr,
            frequencyText: liveSchedule.nextBus
              ? `Next Bus ${liveSchedule.nextBus.routeNumber} in ${liveSchedule.nextBus.etaMin} min`
              : m.frequencyText || 'Live GPS unavailable',
            routeGeometry: m.busRouteGeometry,
            liveSchedule,
          },
        ],
        walkToFirstStopKm: walkToKm,
        walkToFirstStopMin: walkToMin,
        walkToFirstStopGeometry: m.boardingWalkGeometry,
        walkFromLastStopKm: m.walkToDestinationKm,
        walkFromLastStopMin: m.walkToDestinationMin,
        walkFromLastStopGeometry: m.walkGeometry,
        totalFareInr: busFareInr,
        totalDurationMin: totalMin,
        totalDistanceKm: totalKm,
        liveSchedule,
        source: 'pmpml_gtfs',
      });
    }
  }

  // Collect direct route numbers so Switch Bus sub-tab shows distinct 2-bus alternatives
  const uniqueDirectRouteNumbers = new Set<string>();
  for (const it of directItineraries) {
    const nums =
      it.allRouteNumbers && it.allRouteNumbers.length > 0
        ? it.allRouteNumbers
        : [it.legs[0]?.routeNumber].filter(Boolean);
    for (const n of nums) {
      if (n) uniqueDirectRouteNumbers.add(n.trim().toUpperCase());
    }
  }

  // 2. Always compute verified 1-transfer itineraries for the dedicated "Switch Bus" sub-tab
  const transferItineraries = await findOneTransferPmpmlItineraries(
    originCoords,
    destinationCoords,
    index,
    {
      excludeRouteNumbers: uniqueDirectRouteNumbers,
      maxResults: 3,
      isDaytime,
      nowMs,
    }
  );

  // Order Direct Bus itineraries so routes with approaching live GPS buses come first, then fastest total time
  directItineraries.sort((a, b) => {
    const aLive = a.liveSchedule?.nextBus ? 0 : 1;
    const bLive = b.liveSchedule?.nextBus ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;
    return a.totalDurationMin - b.totalDurationMin;
  });
  transferItineraries.sort((a, b) => {
    const aLive = a.liveSchedule?.nextBus ? 0 : 1;
    const bLive = b.liveSchedule?.nextBus ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;
    return a.totalDurationMin - b.totalDurationMin;
  });

  const trimmedDirect = directItineraries.slice(0, 4);
  const trimmedTransfer = transferItineraries.slice(0, 3);

  return {
    directItineraries: trimmedDirect,
    transferItineraries: trimmedTransfer,
    itineraries: [...trimmedDirect, ...trimmedTransfer],
  };
}

/**
 * Strictly finds ONLY genuine direct single-bus PMPML routes connecting a starting point to a Metro station
 * (or a Metro station exit to a destination).
 * Enriches each match with genuine approaching live GPS arrival timing (no synthetic buses).
 */
async function findConnectingPmpmlBuses(
  boardingPoint: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  nowIST: Date = new Date()
): Promise<PmpmlBusMatch[]> {
  const { hour } = getISTParts(nowIST);
  const isDaytime = hour >= 6 && hour < 22;
  const nowMs = nowIST.getTime();

  const tiered = searchTieredDirectGtfsRoutes(boardingPoint, destinationCoords, index, {
    allowOuterCorridor: false,
    isDaytime,
  });

  if (tiered.candidates.length === 0) {
    return [];
  }

  await ensureFreshLiveFeedForPlanner(nowMs);
  const enriched = await enrichBusCandidates(
    tiered.candidates,
    boardingPoint,
    destinationCoords,
    index,
    3
  );

  const withLive = enriched.map((match, idx) => {
    const cand = tiered.candidates[idx];
    if (!cand?.route.routeId) return match;
    const liveSchedule = getLiveBusScheduleForCandidates({
      candidates: [
        {
          routeId: cand.route.routeId,
          routeNumber: cand.route.routeNumber,
          boardingStopId: cand.originStop.id,
          dropStopId: cand.dropStop.id,
        },
      ],
      allVerifiedRouteNumbers: [cand.route.routeNumber],
      nowMs,
    });
    return {
      ...match,
      liveSchedule,
      frequencyText: liveSchedule.nextBus
        ? `Next Bus ${liveSchedule.nextBus.routeNumber} in ${liveSchedule.nextBus.etaMin} min`
        : match.frequencyText || 'Live GPS unavailable',
    };
  });

  return withLive.sort((a, b) => {
    const aLive = a.liveSchedule?.nextBus?.etaSec ?? Infinity;
    const bLive = b.liveSchedule?.nextBus?.etaSec ?? Infinity;
    if ((aLive < Infinity) !== (bLive < Infinity)) {
      return aLive < Infinity ? -1 : 1;
    }
    if (aLive < Infinity && bLive < Infinity && Math.abs(aLive - bLive) > 120) {
      return aLive - bLive;
    }
    return a.walkToDestinationKm - b.walkToDestinationKm;
  });
}

function buildRecommendationFromJourneys(params: {
  journeys: Journey[];
  distanceKm: number;
  walkMin: number;
  buses: PmpmlBusMatch[];
  autoOption: AutoFareBreakdown;
  liveExitWarnings: LiveExitAlert[];
  isNightWindow: boolean;
  lastMileWalkOnly?: boolean;
  lastMileGuidanceNote?: string;
  destName?: string;
  stationName?: string;
  exitLabel?: string;
}): TravelModeRecommendation {
  const {
    journeys,
    distanceKm,
    walkMin,
    buses,
    autoOption,
    liveExitWarnings,
    isNightWindow,
    lastMileWalkOnly,
    lastMileGuidanceNote,
    destName,
    stationName,
    exitLabel,
  } = params;
  const noAutosAlert = liveExitWarnings.some((a) => a.type === 'NO_AUTOS');
  const topBus = buses[0] ?? null;
  const allBusNums = buses.map((b) => b.routeNumber).join(', ');
  const walkKm = Math.round(distanceKm * 10) / 10;
  const topJourney = journeys[0] ?? null;

  const walkSummary =
    distanceKm <= 0.35
      ? `${Math.round(distanceKm * 1000)} m (~${walkMin} min · Free)`
      : `${walkKm.toFixed(1)} km (~${walkMin} min · Free)`;
  const busSummary = topBus
    ? `PMPML ${allBusNums} · ₹${topBus.estimatedFareInr} (${topBus.walkToDestinationKm} km drop walk)`
    : 'No direct PMPML bus matched on this leg';
  const autoSummary = `₹${autoOption.finalFareInr} RTA meter (${autoOption.distanceKm} km, ~${autoOption.durationMin} min)${
    noAutosAlert ? ' · ⚠️ No autos reported now' : ''
  }`;
  const metroJourney = journeys.find((j) => j.legs.some((l) => l.mode === 'metro'));
  const metroSummary = metroJourney
    ? `~${metroJourney.totalMinutes} min · ₹${metroJourney.fareInr} · ${metroJourney.transfers} transfer${metroJourney.transfers === 1 ? '' : 's'}`
    : undefined;

  if (lastMileWalkOnly) {
    const meters = Math.round(distanceKm * 1000);
    return {
      recommendedMode: 'walk',
      headline: `Just walk ${meters} m (~${walkMin} min)`,
      reason:
        lastMileGuidanceNote ||
        `${destName ?? 'Destination'} is right outside ${stationName ?? 'the station'} (${exitLabel ?? 'exit'}) — just take the lift or stairs down and walk ${meters} m.`,
      walkSummary,
      busSummary: 'No bus needed — right outside station',
      autoSummary: 'No auto needed — right outside station',
      metroSummary,
    };
  }

  if (distanceKm <= 0.35 && !isNightWindow) {
    return {
      recommendedMode: 'walk',
      headline: `Walk (${Math.round(distanceKm * 1000)} m · ~${walkMin} min)`,
      reason: `Walking ${Math.round(distanceKm * 1000)} m takes ~${walkMin} min and saves the ₹${autoOption.finalFareInr} minimum auto fare.`,
      walkSummary,
      busSummary,
      autoSummary,
      metroSummary,
    };
  }

  if (noAutosAlert && topBus) {
    return {
      recommendedMode: 'bus',
      headline: `Take PMPML Bus ${allBusNums} (₹${topBus.estimatedFareInr})`,
      reason: `Riders reported no autos right now at this exit. Take PMPML ${allBusNums} (₹${topBus.estimatedFareInr}) to ${topBus.dropStopName} and walk ${topBus.walkToDestinationKm} km instead of waiting for an auto.`,
      walkSummary,
      busSummary,
      autoSummary,
      metroSummary,
    };
  }

  if (topJourney) {
    const hasMetro = topJourney.legs.some((l) => l.mode === 'metro');
    const busLegs = topJourney.legs.filter((l) => l.mode === 'bus');
    const isWalkOnly = topJourney.legs.every((l) => l.mode === 'walk');

    if (isWalkOnly && topJourney.walkMeters <= 1200 && !isNightWindow) {
      return {
        recommendedMode: 'walk',
        headline: `Walk (${topJourney.walkMeters} m · ~${topJourney.totalMinutes} min)`,
        reason: `Walking ${topJourney.walkMeters} m is the fastest door-to-door option (~${topJourney.totalMinutes} min, Free).`,
        walkSummary,
        busSummary,
        autoSummary,
        metroSummary,
      };
    }

    if (hasMetro) {
      const lineSummary = topJourney.legs
        .filter((l) => l.mode === 'metro' || l.mode === 'bus')
        .map((l) => (l.mode === 'metro' ? `${(l.lineId ?? 'metro').toUpperCase()} Metro` : `Bus ${l.routeNumber ?? ''}`))
        .join(' → ');
      return {
        recommendedMode: 'metro',
        headline: `Fastest transit: ${lineSummary} (~${topJourney.totalMinutes} min · ₹${topJourney.fareInr})`,
        reason: `Multimodal RAPTOR plan via ${lineSummary} takes ~${topJourney.totalMinutes} min (₹${topJourney.fareInr}, ${topJourney.transfers} transfer${topJourney.transfers === 1 ? '' : 's'}, ${topJourney.walkMeters} m walk).`,
        walkSummary,
        busSummary,
        autoSummary,
        metroSummary,
      };
    }

    if (busLegs.length > 0) {
      const nums = busLegs.map((l) => l.routeNumber).filter(Boolean).join(' → ');
      return {
        recommendedMode: 'bus',
        headline: `Best transit: PMPML ${nums} (~${topJourney.totalMinutes} min · ₹${topJourney.fareInr})`,
        reason: `PMPML ${nums} reaches near your destination in ~${topJourney.totalMinutes} min for ₹${topJourney.fareInr} (${topJourney.walkMeters} m total walk).`,
        walkSummary,
        busSummary,
        autoSummary,
        metroSummary,
      };
    }
  }

  return {
    recommendedMode: 'auto',
    headline: `Fastest door-to-door: Fair Auto ₹${autoOption.finalFareInr}`,
    reason: topBus
      ? `Paying ₹${autoOption.finalFareInr} for an auto gets you directly in ~${autoOption.durationMin} min without waiting (${topBus.frequencyText}); if you prefer saving ₹${Math.max(0, autoOption.finalFareInr - topBus.estimatedFareInr)}, catch PMPML ${allBusNums} (₹${topBus.estimatedFareInr}).`
      : `Direct auto at ₹${autoOption.finalFareInr} RTA meter (${autoOption.distanceKm} km, ~${autoOption.durationMin} min) avoids multi-leg transfers.`,
    walkSummary,
    busSummary,
    autoSummary,
    metroSummary,
  };
}

// ============================================================================
// MAIN ORCHESTRATOR — UNIVERSAL START-TO-END DOOR-TO-DOOR PLANNER
// ============================================================================

export async function planDoorToDoorTrip(
  input: DoorToDoorInput
): Promise<DoorToDoorPlan> {
  const nowIST = input.currentTimeIST ?? new Date();
  const stations = loadMetroStations();
  const pmpmlIndex = loadPmpmlIndex();

  // 1. Resolve Origin (explicit originText overrides live GPS; otherwise require Pune GPS)
  let originCoords: LatLng | null = null;
  let originLabel = 'Your Current Location';
  let originSource: 'live_gps' | 'origin_text' = 'live_gps';

  if (input.originText?.trim()) {
    const geoOrigin = await geocodePunePlace(input.originText);
    if (geoOrigin) {
      originCoords = { lat: geoOrigin.lat, lng: geoOrigin.lng };
      originLabel = geoOrigin.name;
      originSource = 'origin_text';
    }
  }
  if (!originCoords && isWithinPuneBounds(input.userCoords)) {
    originCoords = input.userCoords;
    originSource = 'live_gps';
  }

  // 2. Geocode ANY Pune Destination (prefer exact coordinates passed from typed autocomplete selection)
  const cleanDestQuery = input.destinationQuery?.trim() ?? '';
  if (!isWithinPuneBounds(input.destinationCoords) && cleanDestQuery.length < 3) {
    return {
      status: 'needs_clarification',
      errorMessage: 'Please say or type the Pune area, mall, college, or landmark you want to reach.',
      origin: {
        label: originLabel,
        coords: originCoords ?? { lat: 18.5204, lng: 73.8567 },
        source: originSource,
      },
      destination: {
        name: cleanDestQuery || 'Unclear destination',
        coords: { lat: 18.5204, lng: 73.8567 },
        source: 'local_cache',
      },
      skipMetro: true,
      pmpmlOption: { available: false, matches: [], note: '' },
      autoOption: calculatePuneAutoFare(1.5, { currentTimeIST: nowIST }),
    };
  }

  const destGeo = isWithinPuneBounds(input.destinationCoords)
    ? {
        name: cleanDestQuery || 'Selected Pune Destination',
        lat: input.destinationCoords.lat,
        lng: input.destinationCoords.lng,
        source: 'local_cache' as const,
      }
    : await geocodePunePlace(cleanDestQuery);

  if (!destGeo) {
    return {
      status: 'destination_not_found',
      errorMessage: `Could not locate "${input.destinationQuery}" inside Pune. Please add a nearby area or landmark name (e.g., Wakad, Baner, Shivajinagar).`,
      origin: {
        label: originLabel,
        coords: originCoords ?? { lat: 18.5204, lng: 73.8567 },
        source: originSource,
      },
      destination: {
        name: input.destinationQuery,
        coords: { lat: 18.5204, lng: 73.8567 },
        source: 'nominatim',
      },
      skipMetro: true,
      pmpmlOption: { available: false, matches: [], note: '' },
      autoOption: calculatePuneAutoFare(1.5, { currentTimeIST: nowIST }),
    };
  }

  if (!originCoords) {
    return {
      status: 'needs_origin',
      errorMessage:
        'Live GPS is off or outside Pune. Please tap a starting area in Pune (e.g., Hinjawadi Phase 1, Wakad, Baner) or mention where you are starting from.',
      origin: {
        label: 'Not set',
        coords: { lat: 18.5204, lng: 73.8567 },
        source: 'live_gps',
      },
      destination: {
        name: destGeo.name,
        coords: { lat: destGeo.lat, lng: destGeo.lng },
        source: destGeo.source,
      },
      skipMetro: true,
      pmpmlOption: { available: false, matches: [], note: '' },
      autoOption: calculatePuneAutoFare(1.5, { currentTimeIST: nowIST }),
    };
  }

  const destCoords: LatLng = { lat: destGeo.lat, lng: destGeo.lng };

  // 3. Universal Startup-Indexed End-to-End Multimodal Scoring (< 15ms before OSRM)
  const originMetro = findNearestStations(originCoords, stations);
  const destMetro = findNearestStations(destCoords, stations);
  const directStraightKm = haversineKm(originCoords, destCoords);
  const isNightHour = getISTParts(nowIST).hour < 5;
  const extraHelp = Boolean(input.extraHelp);
  const googleMapsDeepLink = buildGoogleMapsTransitDeepLink(originCoords, destCoords);

  const universalScoring: UniversalScoringResult = scoreUniversalMultimodalCandidates({
    origin: originCoords,
    destination: destCoords,
    stations,
    pmpmlIndex,
    activeAlerts: input.activeAlerts ?? [],
    extraHelp,
    isNightWindow: isNightHour,
  });

  const [directWalk, directDrive, directBusResult, raptorResult] = await Promise.all([
    getPedestrianWalkLeg(originCoords, destCoords),
    getRoutedDistance(originCoords, destCoords, 'driving'),
    findDirectAndTransferPmpmlBuses(originCoords, destCoords, pmpmlIndex, nowIST),
    planJourneys(originCoords, destCoords, nowIST, {
      preference: input.preference,
    }),
  ]);

  const tagItineraryTimingRoles = (
    it: DirectBusItinerary,
    firstLegRole: 'immediate' | 'downstream'
  ): DirectBusItinerary => ({
    ...it,
    legs: it.legs.map((leg, idx) => ({
      ...leg,
      timingRole: idx === 0 ? firstLegRole : 'downstream',
    })),
  });

  const directOnlyItineraries = directBusResult.directItineraries.map((it) =>
    tagItineraryTimingRoles(it, 'immediate')
  );
  const transferOnlyItineraries = directBusResult.transferItineraries.map((it) =>
    tagItineraryTimingRoles(it, 'immediate')
  );

  const buildDirectBusOption = () => {
    const combinedItineraries = [...directOnlyItineraries, ...transferOnlyItineraries];
    return {
      available: combinedItineraries.length > 0,
      itineraries: combinedItineraries,
      directItineraries: directOnlyItineraries,
      transferItineraries: transferOnlyItineraries,
      note:
        directOnlyItineraries.length > 0
          ? `Direct PMPML bus ${directOnlyItineraries[0].legs[0].routeNumber} (~₹${directOnlyItineraries[0].totalFareInr}, ~${directOnlyItineraries[0].totalDurationMin} min) goes straight to your destination without Metro.`
          : transferOnlyItineraries.length > 0
            ? `No single direct bus matched; 1-transfer PMPML bus (${transferOnlyItineraries[0].legs.map((l) => l.routeNumber).join(' → ')}, ~₹${transferOnlyItineraries[0].totalFareInr}) connects via ${transferOnlyItineraries[0].transferStopName}.`
            : 'No direct or 1-transfer PMPML bus matched your exact stops in the local GTFS index.',
    };
  };

  const buildGoogleFallbackCard = (it: DirectBusItinerary): GoogleTransitFallbackInfo['card'] => ({
    kind: it.kind,
    totalDurationMin: it.totalDurationMin,
    walkToFirstStopKm: it.walkToFirstStopKm,
    walkFromLastStopKm: it.walkFromLastStopKm,
    steps: it.legs.map((l) => ({
      routeNumber: l.routeNumber,
      routeName: l.routeName,
      boardingStopName: l.boardingStopName,
      dropStopName: l.dropStopName,
      stopsCount: l.stopsCount,
      estimatedRideMin: l.estimatedRideMin,
    })),
  });

  const buildGoalRouteOptions = (params: {
    skipMetro: boolean;
    recommendedTopMode: TopRouteMode;
    metroMeta?: {
      linesUsed: MetroLineId[];
      usesBus: boolean;
      usesWalk: boolean;
      usesAuto: boolean;
      totalDurationMin: number;
      totalFareInr: number;
      totalWalkKm: number;
      transfers: number;
    } | null;
    directBusMeta?: {
      subTab: 'direct' | 'switch';
      totalDurationMin: number;
      totalFareInr: number;
      totalWalkKm: number;
      transfers: number;
    } | null;
    autoWalkMeta: {
      preferWalk: boolean;
      totalDurationMin: number;
      totalFareInr: number;
      totalWalkKm: number;
    };
  }): GoalRouteOption[] => {
    const raw: GoalRouteOption[] = [];

    if (!params.skipMetro && params.metroMeta) {
      raw.push({
        id: 'metro',
        tag: params.recommendedTopMode === 'metro' ? 'best_overall' : 'fastest_metro',
        mode: 'metro',
        metroLines: params.metroMeta.linesUsed,
        usesBus: params.metroMeta.usesBus,
        usesWalk: params.metroMeta.usesWalk,
        usesAuto: params.metroMeta.usesAuto,
        totalDurationMin: params.metroMeta.totalDurationMin,
        totalFareInr: params.metroMeta.totalFareInr,
        totalWalkKm: Math.round(params.metroMeta.totalWalkKm * 100) / 100,
        transfers: params.metroMeta.transfers,
        isWinner: params.recommendedTopMode === 'metro',
      });
    }

    if (params.directBusMeta) {
      raw.push({
        id: 'direct_bus',
        tag: params.recommendedTopMode === 'direct_bus' ? 'best_overall' : 'zero_transfers',
        mode: 'direct_bus',
        subTab: params.directBusMeta.subTab,
        usesBus: true,
        usesWalk: params.directBusMeta.totalWalkKm > 0.05,
        usesAuto: false,
        totalDurationMin: params.directBusMeta.totalDurationMin,
        totalFareInr: params.directBusMeta.totalFareInr,
        totalWalkKm: Math.round(params.directBusMeta.totalWalkKm * 100) / 100,
        transfers: params.directBusMeta.transfers,
        isWinner: params.recommendedTopMode === 'direct_bus',
      });
    }

    raw.push({
      id: 'auto_walk',
      tag: params.recommendedTopMode === 'auto_walk' ? 'best_overall' : 'direct_auto',
      mode: 'auto_walk',
      usesBus: false,
      usesWalk: params.autoWalkMeta.preferWalk,
      usesAuto: !params.autoWalkMeta.preferWalk,
      totalDurationMin: params.autoWalkMeta.totalDurationMin,
      totalFareInr: params.autoWalkMeta.totalFareInr,
      totalWalkKm: Math.round(params.autoWalkMeta.totalWalkKm * 100) / 100,
      transfers: 0,
      isWinner: params.recommendedTopMode === 'auto_walk',
    });

    // Sort winning option first, keep remaining in logical order
    raw.sort((a, b) => Number(b.isWinner) - Number(a.isWinner));

    // Tag the lowest-walking transit option for Extra Help 2-pill mode
    const transitOpts = raw.filter((o) => o.mode !== 'auto_walk');
    if (transitOpts.length > 0) {
      const leastWalkOpt = [...transitOpts].sort((a, b) => a.totalWalkKm - b.totalWalkKm)[0];
      leastWalkOpt.isLeastWalking = true;
    }

    return raw.slice(0, 3);
  };

  const directAutoOption = calculatePuneAutoFare(directDrive.distanceKm, {
    durationMin: directDrive.durationMin,
    currentTimeIST: nowIST,
    luggageCount: input.luggageCount,
    distanceSource: directDrive.source,
    routeGeometry: directDrive.geometry,
  });

  const directAutoWalkOption = {
    walk: directWalk,
    auto: directAutoOption,
    preferWalk: directWalk.distanceMeters <= 350 && !directAutoOption.isNightWindow,
  };

  // 4. Short-Trip Guard: skip Metro under 1.5 km OR same nearest station (unless universal scorer found a better Metro pair)
  const sameNearestStation =
    originMetro.openStation.id === destMetro.openStation.id && !universalScoring.bestMetroPair;
  if (directStraightKm <= 1.5 || directWalk.distanceKm <= 1.5 || sameNearestStation) {
    const directBuses = (
      await findConnectingPmpmlBuses(originCoords, destCoords, pmpmlIndex, nowIST)
    ).map((m) => ({ ...m, timingRole: 'immediate' as const }));

    let googleTransitFallback: GoogleTransitFallbackInfo = {
      triggered: false,
      accepted: false,
      skipReason: 'easy_local_route',
      googleMapsDeepLink,
    };

    if (!directAutoWalkOption.preferWalk) {
      const shortGate = evaluateUniversalRouteQualityGate({
        scoring: universalScoring,
        extraHelp,
        directWalkKm: directWalk.distanceKm,
        actualHasViableTransitWithin1_2Km:
          directOnlyItineraries.some((it) => it.walkFromLastStopKm <= 1.2) ||
          transferOnlyItineraries.some((it) => it.walkFromLastStopKm <= 1.2) ||
          directBuses.some((b) => b.walkToDestinationKm <= 1.2),
      });

      if (shortGate.shouldTriggerGoogleTransit) {
        const fetched = await fetchGoogleTransitBusItineraryWithMeta(originCoords, destCoords, {
          nowMs: nowIST.getTime(),
          clientKey: input.clientKey,
          ...input.googleTransitOptions,
        });
        googleTransitFallback = {
          triggered: !fetched.missingApiKey && !fetched.quotaDeniedReason,
          accepted: false,
          throttled: Boolean(fetched.quotaDeniedReason),
          throttleReason: fetched.quotaDeniedReason,
          skipReason: fetched.missingApiKey ? 'missing_api_key' : fetched.quotaDeniedReason,
          qualityGateReasons: shortGate.reasons,
          googleMapsDeepLink,
        };
        if (fetched.itinerary) {
          const googleWalkKm =
            fetched.itinerary.walkToFirstStopKm + fetched.itinerary.walkFromLastStopKm;
          if (
            shouldAcceptGoogleTransitItinerary({
              googleTotalWalkKm: googleWalkKm,
              googleDurationMin: fetched.itinerary.totalDurationMin,
              localBestTotalWalkKm: shortGate.localBestTotalWalkKm,
              localBestDurationMin: shortGate.localBestDurationMin,
            })
          ) {
            googleTransitFallback.accepted = true;
            googleTransitFallback.card = buildGoogleFallbackCard(fetched.itinerary);
            if (fetched.itinerary.kind === 'direct') {
              directOnlyItineraries.unshift(fetched.itinerary);
              const asMatch = convertDirectGoogleItineraryToPmpmlMatch(
                fetched.itinerary,
                originCoords,
                destCoords
              );
              if (asMatch) {
                directBuses.unshift({ ...asMatch, timingRole: 'immediate' });
              }
            } else {
              transferOnlyItineraries.unshift(fetched.itinerary);
            }
          } else {
            googleTransitFallback.skipReason = 'did_not_beat_local';
          }
        }
      }
    }

    const directBusOption = buildDirectBusOption();

    const directModeRec = buildRecommendationFromJourneys({
      journeys: raptorResult.journeys,
      distanceKm: directWalk.distanceKm,
      walkMin: directWalk.durationMin,
      buses: directBuses,
      autoOption: directAutoOption,
      liveExitWarnings: input.activeAlerts ?? [],
      isNightWindow: directAutoOption.isNightWindow,
    });

    const topDirectBus = directOnlyItineraries[0] ?? transferOnlyItineraries[0] ?? null;
    const recommendedTopMode: TopRouteMode = directAutoWalkOption.preferWalk
      ? 'auto_walk'
      : topDirectBus &&
          topDirectBus.kind === 'direct' &&
          topDirectBus.walkToFirstStopKm + topDirectBus.walkFromLastStopKm <= 1.0
        ? 'direct_bus'
        : 'auto_walk';

    const goalOptions = buildGoalRouteOptions({
      skipMetro: true,
      recommendedTopMode,
      directBusMeta: topDirectBus
        ? {
            subTab: topDirectBus.kind === 'one_transfer' ? 'switch' : 'direct',
            totalDurationMin: topDirectBus.totalDurationMin,
            totalFareInr: topDirectBus.totalFareInr,
            totalWalkKm: topDirectBus.walkToFirstStopKm + topDirectBus.walkFromLastStopKm,
            transfers: topDirectBus.kind === 'one_transfer' ? 1 : 0,
          }
        : null,
      autoWalkMeta: {
        preferWalk: directAutoWalkOption.preferWalk,
        totalDurationMin: directAutoWalkOption.preferWalk
          ? directWalk.durationMin
          : directAutoOption.durationMin,
        totalFareInr: directAutoWalkOption.preferWalk ? 0 : directAutoOption.finalFareInr,
        totalWalkKm: directAutoWalkOption.preferWalk ? directWalk.distanceKm : 0,
      },
    });

    return {
      status: 'ok',
      origin: { label: originLabel, coords: originCoords, source: originSource },
      destination: { name: destGeo.name, coords: destCoords, source: destGeo.source },
      skipMetro: true,
      skipMetroReason:
        directWalk.distanceKm <= 1.5 || directStraightKm <= 1.5
          ? `Only ~${directWalk.distanceMeters < 1000 ? `${directWalk.distanceMeters} m` : `${directWalk.distanceKm} km`} away — walking or a direct bus/auto is much faster than taking the Metro.`
          : `Both your start point and destination share the same nearest Metro station (${originMetro.openStation.name}), so a direct PMPML bus, walk, or auto is best.`,
      recommendedTopMode,
      lastMileWalk: directWalk,
      pmpmlOption: {
        available: directBuses.length > 0,
        matches: directBuses,
        transferMatches: directBuses.length === 0 ? transferOnlyItineraries : undefined,
        noDirectBusNote:
          directBuses.length === 0
            ? 'No single direct PMPML route matched near your exact coordinates.'
            : undefined,
        note:
          directBuses.length > 0
            ? `Found ${directBuses.length} direct PMPML bus route(s): ${directBuses.map((b) => b.routeNumber).join(', ')}.`
            : 'No single direct PMPML route matched near your exact coordinates; walking or auto-rickshaw is best.',
      },
      directBusOption,
      directAutoWalkOption,
      autoOption: directAutoOption,
      modeRecommendation: directModeRec,
      journeys: raptorResult.journeys,
      planWarnings: raptorResult.warnings,
      goalOptions,
      googleTransitTriggered: googleTransitFallback.triggered,
      googleTransitFallback,
      scoringSummary: {
        winnerFamily: universalScoring.winner.family,
        scoringElapsedMs: universalScoring.scoringElapsedMs,
        detourRatio: universalScoring.bestLocalTransit?.detourRatio ?? 1,
      },
    };
  }

  // 5. Full Multimodal Trip: Choose optimal non-backtracking Metro Pair from Universal Scorer
  //    (eliminates Greedy Nearest-Station Trap while preserving closed-station redirect warnings)
  const bestMetroPair = universalScoring.bestMetroPair;
  const chosenOriginStation = bestMetroPair?.boardingStation ?? originMetro.openStation;
  let chosenDestStation = bestMetroPair?.alightingStation ?? destMetro.openStation;
  let exitDecision = selectBestExit(chosenDestStation, destCoords, input.activeAlerts ?? []);

  // Preserve fallback 2nd-nearest station check only if universal scorer had no Metro pair
  const nearFirstDestStation = haversineKm(chosenDestStation, destCoords) <= 0.35;
  if (!bestMetroPair && !nearFirstDestStation) {
    const primaryDirectCheck = searchDirectGtfsRoutes(
      exitDecision.recommendedExit.coords,
      destCoords,
      pmpmlIndex,
      0.45,
      0.55
    );
    if (primaryDirectCheck.length === 0 && destMetro.openCandidates.length > 1) {
      const altCandidate = destMetro.openCandidates[1];
      if (
        altCandidate.station.id !== chosenOriginStation.id &&
        altCandidate.distKm - destMetro.openDistKm <= 2.5
      ) {
        const altExitDecision = selectBestExit(
          altCandidate.station,
          destCoords,
          input.activeAlerts ?? []
        );
        const altDirectCheck = searchDirectGtfsRoutes(
          altExitDecision.recommendedExit.coords,
          destCoords,
          pmpmlIndex,
          0.45,
          0.55
        );
        if (altDirectCheck.length > 0) {
          chosenDestStation = altCandidate.station;
          exitDecision = altExitDecision;
        }
      }
    }
  }

  const closedStationWarnings = [
    originMetro.closedWarning,
    destMetro.closedWarning,
  ].filter((w): w is string => Boolean(w));

  const metroDetails = estimateMetroLeg(
    chosenOriginStation,
    chosenDestStation,
    stations,
    nowIST
  );

  // Compute true pedestrian walking legs concurrently for the winning Metro pair
  const [firstMileWalk, lastMileWalk] = await Promise.all([
    getPedestrianWalkLeg(originCoords, chosenOriginStation, {
      stationName: chosenOriginStation.name,
    }),
    getPedestrianWalkLeg(exitDecision.recommendedExit.coords, destCoords, {
      stationCenter: chosenDestStation,
      stationName: chosenDestStation.name,
      exitLabel: exitDecision.recommendedExit.label,
      hasLift: exitDecision.recommendedExit.hasLift,
    }),
  ]);

  // Fetch driving/feeder-bus legs concurrently ONLY for the winning plan legs
  const [firstMileDrive, rawFirstMileBuses, lastMileDrive, rawPmpmlMatches] = await Promise.all([
    firstMileWalk.walkOnly
      ? Promise.resolve({
          distanceKm: firstMileWalk.distanceKm,
          distanceMeters: firstMileWalk.distanceMeters,
          durationMin: firstMileWalk.durationMin,
          source: 'estimated_haversine' as const,
          geometry: firstMileWalk.routeGeometry,
        })
      : getRoutedDistance(originCoords, chosenOriginStation, 'driving'),
    firstMileWalk.walkOnly
      ? Promise.resolve([] as PmpmlBusMatch[])
      : findConnectingPmpmlBuses(originCoords, chosenOriginStation, pmpmlIndex, nowIST),
    lastMileWalk.walkOnly
      ? Promise.resolve({
          distanceKm: lastMileWalk.distanceKm,
          distanceMeters: lastMileWalk.distanceMeters,
          durationMin: lastMileWalk.durationMin,
          source: 'estimated_haversine' as const,
          geometry: lastMileWalk.routeGeometry,
        })
      : getRoutedDistance(exitDecision.recommendedExit.coords, destCoords, 'driving'),
    lastMileWalk.walkOnly
      ? Promise.resolve([] as PmpmlBusMatch[])
      : findConnectingPmpmlBuses(exitDecision.recommendedExit.coords, destCoords, pmpmlIndex, nowIST),
  ]);

  // Tag context-aware live GPS roles: first-mile bus = immediate, post-metro bus = downstream
  const firstMileBuses: PmpmlBusMatch[] = rawFirstMileBuses.map((b) => ({
    ...b,
    timingRole: 'immediate',
  }));
  const pmpmlMatches: PmpmlBusMatch[] = rawPmpmlMatches.map((b) => ({
    ...b,
    timingRole: 'downstream',
  }));

  // 1-Transfer Switch Bus fallback when 0 direct buses serve first or last mile
  const { hour: nowHour } = getISTParts(nowIST);
  const isDaytimeNow = nowHour >= 6 && nowHour < 22;
  const [rawFirstMileTransferBuses, rawLastMileTransferBuses] = await Promise.all([
    !firstMileWalk.walkOnly && firstMileBuses.length === 0
      ? findOneTransferPmpmlItineraries(originCoords, chosenOriginStation, pmpmlIndex, {
          maxResults: 2,
          isDaytime: isDaytimeNow,
        })
      : Promise.resolve([] as DirectBusItinerary[]),
    !lastMileWalk.walkOnly && pmpmlMatches.length === 0
      ? findOneTransferPmpmlItineraries(exitDecision.recommendedExit.coords, destCoords, pmpmlIndex, {
          maxResults: 2,
          isDaytime: isDaytimeNow,
        })
      : Promise.resolve([] as DirectBusItinerary[]),
  ]);

  const firstMileTransferBuses = rawFirstMileTransferBuses.map((it) =>
    tagItineraryTimingRoles(it, 'immediate')
  );
  const lastMileTransferBuses = rawLastMileTransferBuses.map((it) =>
    tagItineraryTimingRoles(it, 'downstream')
  );

  // 6. 4-Condition Deterministic Route Quality Gate + Strict "Must Beat Local" Google Transit Check
  const metroFirstMileWalkKm = firstMileWalk.walkOnly
    ? firstMileWalk.distanceKm
    : firstMileBuses[0]
      ? firstMileBuses[0].boardingWalkMeters / 1000
      : firstMileTransferBuses[0]
        ? firstMileTransferBuses[0].walkToFirstStopKm
        : firstMileWalk.distanceKm;
  const metroLastMileDropWalkKm = lastMileWalk.walkOnly
    ? lastMileWalk.distanceKm
    : pmpmlMatches[0]
      ? pmpmlMatches[0].walkToDestinationKm
      : lastMileTransferBuses[0]
        ? lastMileTransferBuses[0].walkFromLastStopKm
        : lastMileWalk.distanceKm;
  const metroLastMileTotalWalkKm = lastMileWalk.walkOnly
    ? lastMileWalk.distanceKm
    : pmpmlMatches[0]
      ? pmpmlMatches[0].boardingWalkMeters / 1000 + pmpmlMatches[0].walkToDestinationKm
      : lastMileTransferBuses[0]
        ? lastMileTransferBuses[0].walkToFirstStopKm + lastMileTransferBuses[0].walkFromLastStopKm
        : lastMileWalk.distanceKm;
  const metroTotalWalkKm = Math.round((metroFirstMileWalkKm + metroLastMileTotalWalkKm) * 100) / 100;

  const localDirectBusWalks = [...directOnlyItineraries, ...transferOnlyItineraries].map(
    (it) => Math.round((it.walkToFirstStopKm + it.walkFromLastStopKm) * 100) / 100
  );
  const actualBestLocalWalkKm = Math.min(
    metroTotalWalkKm,
    ...(localDirectBusWalks.length > 0 ? localDirectBusWalks : [Infinity])
  );
  const actualHasViableTransitWithin1_2Km =
    metroLastMileDropWalkKm <= VIABLE_LOCAL_TRANSIT_DROP_WALK_KM ||
    directOnlyItineraries.some((it) => it.walkFromLastStopKm <= VIABLE_LOCAL_TRANSIT_DROP_WALK_KM) ||
    transferOnlyItineraries.some((it) => it.walkFromLastStopKm <= VIABLE_LOCAL_TRANSIT_DROP_WALK_KM);

  const actualUnservedFirstMileGap =
    !firstMileWalk.walkOnly &&
    firstMileBuses.length === 0 &&
    firstMileTransferBuses.length === 0 &&
    firstMileWalk.distanceKm > 1.2;
  const actualUnservedLastMileGap =
    !lastMileWalk.walkOnly &&
    pmpmlMatches.length === 0 &&
    lastMileTransferBuses.length === 0 &&
    lastMileWalk.distanceKm > 1.2;

  const firstMileAutoPreview = calculatePuneAutoFare(firstMileDrive.distanceKm, {
    currentTimeIST: nowIST,
  });
  const lastMileAutoPreview = calculatePuneAutoFare(lastMileDrive.distanceKm, {
    durationMin: lastMileDrive.durationMin,
    currentTimeIST: nowIST,
    luggageCount: input.luggageCount,
    distanceSource: lastMileDrive.source,
    routeGeometry: lastMileDrive.geometry,
  });

  const metroEstimatedTotalMin =
    (firstMileWalk.walkOnly
      ? firstMileWalk.durationMin
      : firstMileBuses[0]?.estimatedRideMin ?? firstMileAutoPreview.durationMin) +
    metroDetails.estimatedRideMin +
    (lastMileWalk.walkOnly
      ? lastMileWalk.durationMin
      : pmpmlMatches[0]?.estimatedRideMin ?? lastMileAutoPreview.durationMin);

  const localBestDurationCandidates = [
    metroEstimatedTotalMin,
    ...directOnlyItineraries.map((it) => it.totalDurationMin),
    ...transferOnlyItineraries.map((it) => it.totalDurationMin),
  ];
  const actualBestLocalDurationMin = Math.min(...localBestDurationCandidates);

  const qualityGate = evaluateUniversalRouteQualityGate({
    scoring: universalScoring,
    extraHelp,
    directWalkKm: directWalk.distanceKm,
    actualBestLocalWalkKm,
    actualBestLocalDurationMin,
    actualHasViableTransitWithin1_2Km,
    actualUnservedFirstMileGap,
    actualUnservedLastMileGap,
  });

  let googleTransitFallback: GoogleTransitFallbackInfo = {
    triggered: false,
    accepted: false,
    skipReason: 'quality_gate_passed_locally',
    qualityGateReasons: qualityGate.reasons,
    googleMapsDeepLink,
  };

  if (qualityGate.shouldTriggerGoogleTransit) {
    const queryLastMileFromExit =
      !lastMileWalk.walkOnly &&
      metroFirstMileWalkKm <= 0.8 &&
      metroLastMileDropWalkKm > VIABLE_LOCAL_TRANSIT_DROP_WALK_KM;

    const targetOrigin = queryLastMileFromExit ? exitDecision.recommendedExit.coords : originCoords;
    const fetched = await fetchGoogleTransitBusItineraryWithMeta(targetOrigin, destCoords, {
      nowMs: nowIST.getTime(),
      clientKey: input.clientKey,
      ...input.googleTransitOptions,
    });

    googleTransitFallback = {
      triggered: !fetched.missingApiKey && !fetched.quotaDeniedReason,
      accepted: false,
      throttled: Boolean(fetched.quotaDeniedReason),
      throttleReason: fetched.quotaDeniedReason,
      skipReason: fetched.missingApiKey ? 'missing_api_key' : fetched.quotaDeniedReason,
      qualityGateReasons: qualityGate.reasons,
      googleMapsDeepLink,
    };

    if (fetched.itinerary) {
      const googleWalkKm = queryLastMileFromExit
        ? metroFirstMileWalkKm +
          fetched.itinerary.walkToFirstStopKm +
          fetched.itinerary.walkFromLastStopKm
        : fetched.itinerary.walkToFirstStopKm + fetched.itinerary.walkFromLastStopKm;
      const googleDurationMin = queryLastMileFromExit
        ? (firstMileWalk.walkOnly ? firstMileWalk.durationMin : firstMileAutoPreview.durationMin) +
          metroDetails.estimatedRideMin +
          fetched.itinerary.totalDurationMin
        : fetched.itinerary.totalDurationMin;

      if (
        shouldAcceptGoogleTransitItinerary({
          googleTotalWalkKm: googleWalkKm,
          googleDurationMin,
          localBestTotalWalkKm: qualityGate.localBestTotalWalkKm,
          localBestDurationMin: qualityGate.localBestDurationMin,
        })
      ) {
        googleTransitFallback.accepted = true;
        googleTransitFallback.card = buildGoogleFallbackCard(fetched.itinerary);

        if (queryLastMileFromExit) {
          if (fetched.itinerary.kind === 'direct') {
            const googleMatch = convertDirectGoogleItineraryToPmpmlMatch(
              fetched.itinerary,
              exitDecision.recommendedExit.coords,
              destCoords
            );
            if (googleMatch) {
              pmpmlMatches.unshift({ ...googleMatch, timingRole: 'downstream' });
            }
          } else {
            lastMileTransferBuses.unshift(tagItineraryTimingRoles(fetched.itinerary, 'downstream'));
          }
        } else if (fetched.itinerary.kind === 'direct') {
          directOnlyItineraries.unshift(tagItineraryTimingRoles(fetched.itinerary, 'immediate'));
        } else {
          transferOnlyItineraries.unshift(tagItineraryTimingRoles(fetched.itinerary, 'immediate'));
        }
      } else {
        googleTransitFallback.skipReason = 'did_not_beat_local';
      }
    }
  }

  const directBusOption = buildDirectBusOption();

  const firstMileNoDirectNote =
    !firstMileWalk.walkOnly && firstMileBuses.length === 0
      ? `No direct PMPML bus reaches ${chosenOriginStation.name} Metro from your starting point.`
      : undefined;

  const lastMileNoDirectNote =
    !lastMileWalk.walkOnly && pmpmlMatches.length === 0
      ? `No direct PMPML bus from ${chosenDestStation.name} Metro reaches ${destGeo.name}.`
      : undefined;

  const firstMileAuto = firstMileAutoPreview;
  const lastMileAuto = lastMileAutoPreview;

  const leg1BusFare = firstMileWalk.walkOnly
    ? 0
    : firstMileBuses[0]?.estimatedFareInr ?? firstMileTransferBuses[0]?.totalFareInr ?? 10;
  const leg3BusFare = lastMileWalk.walkOnly
    ? 0
    : pmpmlMatches[0]?.estimatedFareInr ?? lastMileTransferBuses[0]?.totalFareInr ?? 10;
  const leg1AutoFare = firstMileWalk.walkOnly ? 0 : firstMileAuto.finalFareInr;
  const leg3AutoFare = lastMileWalk.walkOnly ? 0 : lastMileAuto.finalFareInr;

  const modeRecommendation: TravelModeRecommendation = buildRecommendationFromJourneys({
    journeys: raptorResult.journeys,
    distanceKm: lastMileWalk.distanceKm,
    walkMin: lastMileWalk.durationMin,
    buses: pmpmlMatches,
    autoOption: lastMileAuto,
    liveExitWarnings: exitDecision.liveExitWarnings,
    isNightWindow: lastMileAuto.isNightWindow,
    lastMileWalkOnly: lastMileWalk.walkOnly,
    lastMileGuidanceNote: lastMileWalk.guidanceNote,
    destName: destGeo.name,
    stationName: chosenDestStation.name,
    exitLabel: exitDecision.recommendedExit.label,
  });

  // Determine winning top mode from Universal Generalized-Cost Scorer
  const metroAccessMin = firstMileWalk.walkOnly
    ? firstMileWalk.durationMin
    : firstMileBuses[0]?.estimatedRideMin ?? firstMileAuto.durationMin;
  const metroEgressMin = lastMileWalk.walkOnly
    ? lastMileWalk.durationMin
    : pmpmlMatches[0]?.estimatedRideMin ?? lastMileAuto.durationMin;
  const metroTotalMin = metroAccessMin + metroDetails.estimatedRideMin + metroEgressMin;
  const metroBaseTotalFare = metroDetails.estimatedMetroFareInr + leg1BusFare + leg3BusFare;
  const topDirectBus = directOnlyItineraries[0] ?? transferOnlyItineraries[0] ?? null;

  let recommendedTopMode: TopRouteMode = 'metro';
  if (
    universalScoring.winner.family === 'direct_bus' &&
    directOnlyItineraries.length > 0
  ) {
    recommendedTopMode = 'direct_bus';
  } else if (
    universalScoring.winner.family === 'two_bus_transfer' &&
    transferOnlyItineraries.length > 0 &&
    !universalScoring.bestMetroPair
  ) {
    recommendedTopMode = 'direct_bus';
  } else if (
    topDirectBus &&
    topDirectBus.kind === 'direct' &&
    topDirectBus.walkToFirstStopKm + topDirectBus.walkFromLastStopKm <= 1.1 &&
    ((firstMileWalk.distanceKm >= 1.0 && topDirectBus.totalFareInr <= metroBaseTotalFare) ||
      (topDirectBus.totalDurationMin <= metroTotalMin + 6 &&
        topDirectBus.totalFareInr < metroBaseTotalFare))
  ) {
    recommendedTopMode = 'direct_bus';
  }

  const metroTransfersCount =
    (firstMileWalk.walkOnly ? 0 : firstMileBuses.length > 0 ? 1 : 0) +
    (lastMileWalk.walkOnly ? 0 : pmpmlMatches.length > 0 ? 1 : 0) +
    (metroDetails.requiresInterchange ? 1 : 0);

  const goalOptions = buildGoalRouteOptions({
    skipMetro: false,
    recommendedTopMode,
    metroMeta: {
      linesUsed: metroDetails.linesUsed,
      usesBus:
        (!firstMileWalk.walkOnly && (firstMileBuses.length > 0 || firstMileTransferBuses.length > 0)) ||
        (!lastMileWalk.walkOnly && (pmpmlMatches.length > 0 || lastMileTransferBuses.length > 0)),
      usesWalk: firstMileWalk.walkOnly || lastMileWalk.walkOnly || metroTotalWalkKm > 0.05,
      usesAuto:
        (!firstMileWalk.walkOnly && firstMileBuses.length === 0) ||
        (!lastMileWalk.walkOnly && pmpmlMatches.length === 0),
      totalDurationMin: metroTotalMin,
      totalFareInr: metroBaseTotalFare,
      totalWalkKm: metroTotalWalkKm,
      transfers: metroTransfersCount,
    },
    directBusMeta: topDirectBus
      ? {
          subTab: topDirectBus.kind === 'one_transfer' ? 'switch' : 'direct',
          totalDurationMin: topDirectBus.totalDurationMin,
          totalFareInr: topDirectBus.totalFareInr,
          totalWalkKm: topDirectBus.walkToFirstStopKm + topDirectBus.walkFromLastStopKm,
          transfers: topDirectBus.kind === 'one_transfer' ? 1 : 0,
        }
      : null,
    autoWalkMeta: {
      preferWalk: directAutoWalkOption.preferWalk,
      totalDurationMin: directAutoWalkOption.preferWalk
        ? directWalk.durationMin
        : directAutoOption.durationMin,
      totalFareInr: directAutoWalkOption.preferWalk ? 0 : directAutoOption.finalFareInr,
      totalWalkKm: directAutoWalkOption.preferWalk ? directWalk.distanceKm : 0,
    },
  });

  const anchoredFirstMileRoad = firstMileWalk.walkOnly
    ? firstMileWalk.routeGeometry
    : anchorPolylineEndpoints(firstMileDrive.geometry, originCoords, chosenOriginStation);
  const anchoredLastMileRoad = lastMileWalk.walkOnly
    ? lastMileWalk.routeGeometry
    : anchorPolylineEndpoints(lastMileDrive.geometry, exitDecision.recommendedExit.coords, destCoords);
  const anchoredDirectRoad = anchorPolylineEndpoints(
    directDrive.geometry,
    originCoords,
    destCoords
  );
  if (directAutoWalkOption?.auto) {
    directAutoWalkOption.auto.routeGeometry = anchoredDirectRoad;
  }

  return {
    status: 'ok',
    origin: { label: originLabel, coords: originCoords, source: originSource },
    destination: { name: destGeo.name, coords: destCoords, source: destGeo.source },
    skipMetro: false,
    recommendedTopMode,
    firstMile: {
      distanceKm: firstMileWalk.walkOnly ? firstMileWalk.distanceKm : firstMileDrive.distanceKm,
      distanceMeters: firstMileWalk.distanceMeters,
      walkMin: firstMileWalk.durationMin,
      walkOnly: firstMileWalk.walkOnly,
      estimatedAutoInr: firstMileWalk.walkOnly ? 0 : firstMileAuto.finalFareInr,
      estimatedAutoApproxMinInr: firstMileWalk.walkOnly ? 0 : firstMileAuto.approxMinInr,
      estimatedAutoApproxMaxInr: firstMileWalk.walkOnly ? 0 : firstMileAuto.approxMaxInr,
      buses: firstMileBuses,
      transferBuses: firstMileTransferBuses.length > 0 ? firstMileTransferBuses : undefined,
      noDirectBusNote: firstMileNoDirectNote,
      routeGeometry: anchoredFirstMileRoad,
      walkGeometry: firstMileWalk.routeGeometry,
    },
    metroLeg: {
      boardingStation: chosenOriginStation,
      alightingStation: chosenDestStation,
      closedStationWarnings,
      ...metroDetails,
      recommendedExit: exitDecision.recommendedExit,
      liveExitWarnings: exitDecision.liveExitWarnings,
      alternateExitSuggestion: exitDecision.alternateExitSuggestion,
    },
    lastMileWalk,
    pmpmlOption: {
      available: !lastMileWalk.walkOnly && pmpmlMatches.length > 0,
      matches: lastMileWalk.walkOnly ? [] : pmpmlMatches,
      transferMatches:
        !lastMileWalk.walkOnly && lastMileTransferBuses.length > 0
          ? lastMileTransferBuses
          : undefined,
      noDirectBusNote: lastMileNoDirectNote,
      note: lastMileWalk.walkOnly
        ? lastMileWalk.guidanceNote || `Only ${lastMileWalk.distanceMeters} m from exit — walk directly.`
        : pmpmlMatches.length > 0
          ? `Found ${pmpmlMatches.length} connecting PMPML bus route(s) (${pmpmlMatches.map((b) => b.routeNumber).join(', ')}) outside ${chosenDestStation.name} (${exitDecision.recommendedExit.label}).`
          : lastMileNoDirectNote || `No direct PMPML bus matched from ${chosenDestStation.name} to ${destGeo.name}.`,
    },
    directBusOption,
    directAutoWalkOption,
    autoOption: {
      ...lastMileAuto,
      routeGeometry: anchoredLastMileRoad,
    },
    modeRecommendation,
    combinedFares: {
      metroFareInr: metroDetails.estimatedMetroFareInr,
      busTotalInr: leg1BusFare + metroDetails.estimatedMetroFareInr + leg3BusFare,
      autoTotalInr: leg1AutoFare + metroDetails.estimatedMetroFareInr + leg3AutoFare,
    },
    journeys: raptorResult.journeys,
    planWarnings: raptorResult.warnings,
    goalOptions,
    googleTransitTriggered: googleTransitFallback.triggered,
    googleTransitFallback,
    scoringSummary: {
      winnerFamily: universalScoring.winner.family,
      scoringElapsedMs: universalScoring.scoringElapsedMs,
      detourRatio: universalScoring.bestLocalTransit?.detourRatio ?? 1,
    },
  };
}
