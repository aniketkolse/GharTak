import fs from 'node:fs';
import path from 'node:path';
import { calculatePmpmlStageFare } from './pmpmlLive';
import { findAlias } from './geo';
import {
  buildDistrictCourtInterchangeGuide,
  getStationArchitecture,
  resolvePlatformForLeg,
  type InterchangeTransferGuide,
  type PlatformDirectionSpec,
} from '../data/stationArchitecture';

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
  routeNumber: string;
  routeName: string;
  isMetroFeeder?: boolean;
  frequencyText?: string;
  stopIds: string[];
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
}

export interface PmpmlBusMatch {
  routeNumber: string;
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
}

export interface DirectBusItinerary {
  kind: 'direct' | 'one_transfer';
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
  source: 'pmpml_gtfs' | 'google_transit';
}

export interface DoorToDoorInput {
  destinationQuery: string;
  destinationCoords?: LatLng | null;
  originText?: string;
  userCoords?: LatLng | null;
  luggageCount?: number;
  currentTimeIST?: Date;
  activeAlerts?: LiveExitAlert[];
}

export interface TravelModeRecommendation {
  recommendedMode: 'walk' | 'bus' | 'auto';
  headline: string;
  reason: string;
  walkSummary: string;
  busSummary: string;
  autoSummary: string;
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
    note: string;
  };
  directBusOption?: {
    available: boolean;
    itineraries: DirectBusItinerary[];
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

const PUNE_LANDMARK_CACHE: Record<string, { name: string; lat: number; lng: number }> = {
  'savitribai phule udyan': {
    name: 'Dnyanjyoti Savitribai Phule Udyan, Pimple Saudagar',
    lat: 18.5948,
    lng: 73.7924,
  },
  'dnyanjyoti savitribai phule udyan': {
    name: 'Dnyanjyoti Savitribai Phule Udyan, Pimple Saudagar',
    lat: 18.5948,
    lng: 73.7924,
  },
  'pimple saudagar': {
    name: 'Pimple Saudagar, Pune',
    lat: 18.5987,
    lng: 73.7978,
  },
  'wipro phase 2': {
    name: 'Wipro Campus, Hinjawadi Phase 2',
    lat: 18.5877,
    lng: 73.7072,
  },
  'infosys phase 2': {
    name: 'Infosys Campus, Hinjawadi Phase 2',
    lat: 18.5936,
    lng: 73.7026,
  },
  'balewadi high street': {
    name: 'Balewadi High Street, Baner-Balewadi',
    lat: 18.5768,
    lng: 73.7764,
  },
  'mall of millennium': {
    name: 'Phoenix Mall of the Millennium, Wakad',
    lat: 18.6004,
    lng: 73.7587,
  },
  'phoenix mall of millennium': {
    name: 'Phoenix Mall of the Millennium, Wakad',
    lat: 18.6004,
    lng: 73.7587,
  },
  'phoenix mall of the millennium': {
    name: 'Phoenix Mall of the Millennium, Wakad',
    lat: 18.6004,
    lng: 73.7587,
  },
  'millennium mall': {
    name: 'Phoenix Mall of the Millennium, Wakad',
    lat: 18.6004,
    lng: 73.7587,
  },
  'phoenix mall wakad': {
    name: 'Phoenix Mall of the Millennium, Wakad',
    lat: 18.6004,
    lng: 73.7587,
  },
  'karve nagar': {
    name: 'Karve Nagar, Pune',
    lat: 18.4904,
    lng: 73.8168,
  },
  'hingne khurd': {
    name: 'Hingne Khurd, Pune',
    lat: 18.4818,
    lng: 73.8245,
  },
  'paud phata': {
    name: 'Paud Phata, Kothrud',
    lat: 18.5086,
    lng: 73.8241,
  },
  'sndt college': {
    name: 'SNDT College, Karve Road',
    lat: 18.5079,
    lng: 73.8264,
  },
  'garware college': {
    name: 'Abasaheb Garware College, Karve Road',
    lat: 18.5122,
    lng: 73.8376,
  },
  'abasaheb garware college': {
    name: 'Abasaheb Garware College, Karve Road',
    lat: 18.5122,
    lng: 73.8376,
  },
  'phoenix marketcity': {
    name: 'Phoenix Marketcity, Viman Nagar',
    lat: 18.5621,
    lng: 73.9167,
  },
  'viman nagar': {
    name: 'Viman Nagar, Pune',
    lat: 18.5679,
    lng: 73.9143,
  },
  dagdusheth: {
    name: 'Shreemant Dagdusheth Halwai Ganpati Temple',
    lat: 18.5164,
    lng: 73.8561,
  },
  'shaniwar wada': {
    name: 'Shaniwar Wada, Pune',
    lat: 18.5195,
    lng: 73.8553,
  },
  'pune railway station': {
    name: 'Pune Junction Railway Station',
    lat: 18.5289,
    lng: 73.8744,
  },
  'pune station': {
    name: 'Pune Junction Railway Station',
    lat: 18.5289,
    lng: 73.8744,
  },
  'hinjawadi phase 1': {
    name: 'Hinjawadi Phase 1, Pune',
    lat: 18.5913,
    lng: 73.7389,
  },
  'hinjawadi phase i': {
    name: 'Hinjawadi Phase 1, Pune',
    lat: 18.5913,
    lng: 73.7389,
  },
  'wakad chowk': {
    name: 'Wakad Chowk, Pune',
    lat: 18.5967,
    lng: 73.7604,
  },
  wakad: {
    name: 'Wakad, Pune',
    lat: 18.5988,
    lng: 73.7625,
  },
  baner: {
    name: 'Baner Road, Pune',
    lat: 18.559,
    lng: 73.7868,
  },
  kothrud: {
    name: 'Kothrud, Pune',
    lat: 18.5074,
    lng: 73.8077,
  },
  shivajinagar: {
    name: 'Shivajinagar, Pune',
    lat: 18.5308,
    lng: 73.8475,
  },
  aundh: {
    name: 'Aundh, Pune',
    lat: 18.558,
    lng: 73.8075,
  },
  'pune university': {
    name: 'Savitribai Phule Pune University',
    lat: 18.5529,
    lng: 73.8246,
  },
  'fc road': {
    name: 'Fergusson College Road, Pune',
    lat: 18.5229,
    lng: 73.8414,
  },
  'koregaon park': {
    name: 'Koregaon Park, Pune',
    lat: 18.5362,
    lng: 73.894,
  },
  swargate: {
    name: 'Swargate, Pune',
    lat: 18.5018,
    lng: 73.8636,
  },
  'xion mall': {
    name: 'Xion Mall, Hinjawadi Phase 1',
    lat: 18.5915,
    lng: 73.7419,
  },
  'westend mall': {
    name: 'Westend Mall, Aundh',
    lat: 18.5621,
    lng: 73.8072,
  },
  'amanora mall': {
    name: 'Amanora Mall, Hadapsar',
    lat: 18.5186,
    lng: 73.9349,
  },
  'seasons mall': {
    name: 'Seasons Mall, Magarpatta',
    lat: 18.5197,
    lng: 73.9317,
  },
  'pavillion mall': {
    name: 'The Pavillion Mall, Senapati Bapat Road',
    lat: 18.5345,
    lng: 73.8301,
  },
  chakan: {
    name: 'Chakan, Pune',
    lat: 18.7606,
    lng: 73.8636,
  },
  talegaon: {
    name: 'Talegaon Dabhade, Pune',
    lat: 18.7376,
    lng: 73.6756,
  },
  alandi: {
    name: 'Alandi, Pune',
    lat: 18.6774,
    lng: 73.8981,
  },
  wagholi: {
    name: 'Wagholi, Pune',
    lat: 18.5793,
    lng: 73.9787,
  },
  pirangut: {
    name: 'Pirangut, Pune',
    lat: 18.5091,
    lng: 73.6815,
  },
  saswad: {
    name: 'Saswad, Pune',
    lat: 18.3472,
    lng: 74.0315,
  },
  'uruli kanchan': {
    name: 'Uruli Kanchan, Pune',
    lat: 18.4932,
    lng: 74.1328,
  },
  'loni kalbhor': {
    name: 'Loni Kalbhor, Pune',
    lat: 18.4812,
    lng: 74.0205,
  },
  'dehu road': {
    name: 'Dehu Road, Pune',
    lat: 18.6772,
    lng: 73.7379,
  },
  moshi: {
    name: 'Moshi, Pimpri-Chinchwad',
    lat: 18.6775,
    lng: 73.8479,
  },
  katraj: {
    name: 'Katraj, Pune',
    lat: 18.4488,
    lng: 73.8582,
  },
  hadapsar: {
    name: 'Hadapsar, Pune',
    lat: 18.508,
    lng: 73.926,
  },
  kharadi: {
    name: 'Kharadi IT Park, Pune',
    lat: 18.551,
    lng: 73.941,
  },
  kondhwa: {
    name: 'Kondhwa, Pune',
    lat: 18.464,
    lng: 73.892,
  },
  undri: {
    name: 'Undri, Pune',
    lat: 18.454,
    lng: 73.916,
  },
  warje: {
    name: 'Warje Malwadi, Pune',
    lat: 18.4852,
    lng: 73.8021,
  },
  'sinhagad road': {
    name: 'Sinhagad Road, Pune',
    lat: 18.4728,
    lng: 73.8185,
  },
  bhosari: {
    name: 'Bhosari MIDC, Pimpri-Chinchwad',
    lat: 18.6245,
    lng: 73.8482,
  },
  pimpri: {
    name: 'Pimpri, Pimpri-Chinchwad',
    lat: 18.625,
    lng: 73.8,
  },
  chinchwad: {
    name: 'Chinchwad, Pimpri-Chinchwad',
    lat: 18.627,
    lng: 73.799,
  },
  'pune airport': {
    name: 'Pune International Airport, Lohegaon',
    lat: 18.5821,
    lng: 73.9197,
  },
  'jm road': {
    name: 'Jangli Maharaj Road (JM Road), Pune',
    lat: 18.5222,
    lng: 73.8474,
  },
  'mg road': {
    name: 'MG Road, Camp, Pune',
    lat: 18.5152,
    lng: 73.8789,
  },
  camp: {
    name: 'Camp, Pune',
    lat: 18.5126,
    lng: 73.8819,
  },
  yerawada: {
    name: 'Yerawada, Pune',
    lat: 18.5542,
    lng: 73.8891,
  },
  'kalyani nagar': {
    name: 'Kalyani Nagar, Pune',
    lat: 18.5463,
    lng: 73.9033,
  },
};

const dynamicGeocodeCache = new Map<string, { name: string; lat: number; lng: number }>();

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
let cachedBundledFeeders: BundledFeederRecord[] | null = null;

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
  const bundledFeeders: BundledFeederRecord[] = [];

  // 1. Load full GTFS index generated via `npm run sync-transit`
  const gtfsPath = resolveDataPath('pmpml_gtfs_index.json');
  if (fs.existsSync(gtfsPath)) {
    const gtfs = JSON.parse(fs.readFileSync(gtfsPath, 'utf-8')) as Partial<PmpmlGtfsIndex>;
    if (gtfs.stops && !Array.isArray(gtfs.stops)) {
      Object.assign(stops, gtfs.stops);
    }
    if (Array.isArray(gtfs.routes)) {
      for (const r of gtfs.routes) {
        if (r && r.routeNumber && Array.isArray(r.stopIds) && r.stopIds.length >= 2) {
          routes.push(r);
        }
      }
    }
  }

  // 2. Always load bundled Line 3 Metro Shuttles (MS-31..MS-56, H1-F1, W1-F1, 113-F, etc.)
  const bundledPath = resolveDataPath('pmpml_routes.json');
  if (fs.existsSync(bundledPath)) {
    const bundled = JSON.parse(fs.readFileSync(bundledPath, 'utf-8')) as RawPmpmlRoutesFile;
    if (bundled.stops) Object.assign(stops, bundled.stops);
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
        } else if (r.routeNumber && Array.isArray(r.connectedStationIds)) {
          bundledFeeders.push({
            routeNumber: r.routeNumber,
            origin: r.origin ?? '',
            destination: r.destination ?? '',
            connectedStationIds: r.connectedStationIds,
            boardingPoint: r.boardingPoint ?? 'Metro Feeder Bay',
            frequency: r.frequency ?? 'Every 10–15 min',
          });
        }
      }
    }
  }

  cachedBundledFeeders = bundledFeeders;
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

  // 1. Check verified Metro station names & aliases (exact dataset match)
  const stations = loadMetroStations();
  for (const st of stations) {
    const stLower = st.name.toLowerCase();
    if (
      clean === stLower ||
      clean === st.id ||
      clean.includes(stLower) ||
      (st.aliases ?? []).some((alias) => clean === alias.toLowerCase() || clean.includes(alias.toLowerCase()))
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

  // 2b. Verified Pune landmarks & aliases (ensures voice commands match typed search accuracy)
  const sortedLandmarkKeys = Object.keys(PUNE_LANDMARK_CACHE).sort((a, b) => b.length - a.length);
  for (const key of sortedLandmarkKeys) {
    if (clean === key || clean.includes(key)) {
      return { ...PUNE_LANDMARK_CACHE[key], source: 'local_cache' };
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

  // 3. Tier 1: Google Places (New) Text Search + Geocoding API if configured
  const googleKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (googleKey) {
    try {
      const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
        },
        body: JSON.stringify({
          textQuery: /\bpune\b/i.test(query) ? query : `${query}, Pune, Maharashtra`,
          languageCode: 'en',
          regionCode: 'IN',
          maxResultCount: 3,
          locationBias: {
            circle: {
              center: { latitude: 18.528, longitude: 73.856 },
              radius: 45000,
            },
          },
        }),
        signal: AbortSignal.timeout(3200),
      });
      if (placesRes.ok) {
        const pData = (await placesRes.json()) as {
          places?: Array<{
            displayName?: { text?: string };
            formattedAddress?: string;
            location?: { latitude?: number; longitude?: number };
          }>;
        };
        const topPlace = pData.places?.[0];
        const plat = Number(topPlace?.location?.latitude);
        const plng = Number(topPlace?.location?.longitude);
        if (isWithinPuneBounds({ lat: plat, lng: plng })) {
          const hit = {
            name:
              topPlace?.displayName?.text ||
              topPlace?.formattedAddress?.split(',').slice(0, 2).join(', ') ||
              query,
            lat: plat,
            lng: plng,
          };
          dynamicGeocodeCache.set(clean, hit);
          return { ...hit, source: 'google_geocode' };
        }
      }
    } catch {
      // Fall through to Google Geocoding API
    }

    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', `${query}, Pune, Maharashtra, India`);
      url.searchParams.set(
        'bounds',
        `${PUNE_BOUNDS.minLat},${PUNE_BOUNDS.minLng}|${PUNE_BOUNDS.maxLat},${PUNE_BOUNDS.maxLng}`
      );
      url.searchParams.set('key', googleKey);

      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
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
      // Fall through to Photon
    }
  }

  // 4. Tier 2: Free Photon by Komoot (OSM-backed POI & place search biased to Pune)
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

  // 5. Tier 3: Free OpenStreetMap Nominatim strictly bounded to Pune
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
    // Fall through to offline fallback
  }

  // 6. Offline fallback locality cache (only used if external geocoders fail or return empty)
  const sortedKeys = Object.keys(PUNE_LANDMARK_CACHE).sort((a, b) => b.length - a.length);
  for (const key of sortedKeys) {
    if (clean === key || clean.includes(key)) {
      return { ...PUNE_LANDMARK_CACHE[key], source: 'local_cache' };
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

// Circuit-breaker for Google Routes API v2 HTTP 429/403/400 (never auto-retry rate-limited/denied calls)
let googleRoutesHaltedUntilMs = 0;

/**
 * Fetches real road driving or footpath walking distance + road-snapped polyline.
 * Uses Google Routes API v2 (with encodedPolyline) if key is set, otherwise OSRM public car/foot servers,
 * with deterministic Haversine road-factor fallback so it never crashes offline.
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

  const googleKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  let googleFallbackMetrics: { distanceKm: number; distanceMeters: number; durationMin: number } | null = null;

  // 1. Google Routes API v2 (preferred when server key is configured and not circuit-broken)
  if (googleKey && Date.now() >= googleRoutesHaltedUntilMs) {
    try {
      const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: mode === 'driving' ? 'DRIVE' : 'WALK',
          polylineQuality: 'HIGH_QUALITY',
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (res.status === 429 || res.status === 403 || res.status === 400) {
        googleRoutesHaltedUntilMs = Date.now() + 5 * 60_000;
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
          if (decoded.length >= 2) {
            return {
              distanceKm,
              distanceMeters,
              durationMin,
              source: 'google_routes',
              geometry: decoded,
            };
          }
          googleFallbackMetrics = { distanceKm, distanceMeters, durationMin };
        }
      }
    } catch {
      // Fall through to OSRM
    }
  }

  // 2. Free OSRM (dedicated OSM.de foot server for walking, project-osrm for driving)
  const osrmBase =
    mode === 'walking'
      ? 'https://routing.openstreetmap.de/routed-foot/route/v1/foot'
      : 'https://router.project-osrm.org/route/v1/driving';

  try {
    const url = `${osrmBase}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = (await res.json()) as OsrmRouteResponse;
      const route = data.routes?.[0];
      if (route?.distance != null) {
        const coords: [number, number][] | undefined = route.geometry?.coordinates?.map(
          ([lng, lat]) => [lat, lng]
        );
        const distanceMeters =
          googleFallbackMetrics?.distanceMeters ?? Math.max(20, Math.round(route.distance));
        return {
          distanceKm:
            googleFallbackMetrics?.distanceKm ?? Math.round((distanceMeters / 1000) * 100) / 100,
          distanceMeters,
          durationMin:
            googleFallbackMetrics?.durationMin ?? Math.max(1, Math.round((route.duration || 60) / 60)),
          source: googleFallbackMetrics ? 'google_routes' : 'osrm',
          geometry: coords && coords.length >= 2 ? coords : undefined,
        };
      }
    }
  } catch {
    // Fall through to offline Haversine estimate
  }

  if (googleFallbackMetrics) {
    return {
      ...googleFallbackMetrics,
      source: 'google_routes',
      geometry: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
    };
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

/**
 * Computes true pedestrian walking leg with:
 * 1. Adjacent-landmark stairs/lift sanity guard (e.g. Garware College right below station <= 120 m)
 *    so road-network loops never turn a 50 m downstairs walk into a 700 m detour.
 * 2. Confirmed <= 350 m walk-only threshold for station exits and short legs.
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

  // Immediately adjacent to station (e.g. right downstairs via lift/stairs)
  if (minStraightMeters <= 120) {
    const cleanMeters = Math.max(40, Math.round(minStraightMeters * 1.15));
    const anchor = stationCenterMeters < directExitMeters && opts?.stationCenter ? opts.stationCenter : from;
    const accessHint = opts?.hasLift ? 'lift or stairs' : 'stairs or escalator';
    return {
      distanceKm: Math.round((cleanMeters / 1000) * 100) / 100,
      distanceMeters: cleanMeters,
      durationMin: Math.max(1, Math.round(cleanMeters / 75)),
      walkOnly: true,
      guidanceNote: opts?.stationName
        ? `Right outside ${opts.stationName} Metro (${opts.exitLabel || 'main exit'}) — ~${cleanMeters} m (1–2 min walk down via ${accessHint}). No auto or bus needed.`
        : `Right nearby (~${cleanMeters} m, 1–2 min walk).`,
      routeGeometry: [
        [anchor.lat, anchor.lng],
        [to.lat, to.lng],
      ],
    };
  }

  const routed = await getRoutedDistance(from, to, 'walking');
  // Guard against divided-road U-turn artifacts when destination is close on foot
  const maxReasonableWalkMeters = Math.max(220, Math.round(minStraightMeters * 2.1));
  const useDirectFootpath =
    minStraightMeters <= 320 && routed.distanceMeters > maxReasonableWalkMeters;

  const finalMeters = useDirectFootpath
    ? Math.max(50, Math.round(minStraightMeters * 1.18))
    : routed.distanceMeters;
  const finalKm = Math.round((finalMeters / 1000) * 100) / 100;
  const finalMin = Math.max(1, Math.round((finalMeters / 1000 / 4.8) * 60));
  const walkOnly = finalMeters <= 350;

  return {
    distanceKm: finalKm,
    distanceMeters: finalMeters,
    durationMin: useDirectFootpath ? finalMin : Math.max(1, routed.durationMin),
    walkOnly,
    guidanceNote: walkOnly
      ? opts?.stationName
        ? `Only ~${finalMeters} m (~${finalMin} min walk) from ${opts.stationName} ${opts.exitLabel || 'exit'} — easy walk, no auto or bus needed.`
        : `Easy ~${finalMeters} m (~${finalMin} min) walk.`
      : undefined,
    routeGeometry: useDirectFootpath
      ? [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ]
      : routed.geometry,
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

  const { hour, minute } = getISTParts(nowIST);
  const totalMins = hour * 60 + minute;
  const isPeak =
    (totalMins >= 7 * 60 + 30 && totalMins <= 10 * 60 + 30) ||
    (totalMins >= 17 * 60 && totalMins <= 20 * 60);
  const headwayMin = isPeak ? 6 : 9;

  const nextDeparturesEstimated: string[] = [];
  if (hour >= 6 && hour < 23) {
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
  const lastTrainTime = goingForward
    ? boarding.lastTrainToEnd ?? (boarding.line === 'pink' ? '22:30' : '23:00')
    : boarding.lastTrainToStart ?? (boarding.line === 'pink' ? '23:40' : '23:00');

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
    headwayNote: isPeak
      ? 'About every 5.5–6 min (peak estimate)'
      : 'About every 8–10 min (off-peak estimate)',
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
  const pts: [number, number][] = [];
  const start = Math.max(0, Math.min(originIdx, destIdx));
  const end = Math.min(route.stopIds.length - 1, Math.max(originIdx, destIdx));
  for (let i = start; i <= end; i += 1) {
    const st = index.stops[route.stopIds[i]];
    if (st && Number.isFinite(st.lat) && Number.isFinite(st.lng)) {
      pts.push([st.lat, st.lng]);
    }
  }
  return pts;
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

function searchNearestCorridorRoutes(
  boardingPoint: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  originRadiusKm = 0.8
): RawBusCandidate[] {
  const allStops = Object.values(index.stops);
  if (allStops.length === 0 || index.routes.length === 0) return [];

  const originStopDist = new Map<string, number>();
  for (const stop of allStops) {
    const oKm = haversineKm(boardingPoint, stop);
    if (oKm <= originRadiusKm) {
      originStopDist.set(stop.id, Math.round(oKm * 1000));
    }
  }
  if (originStopDist.size === 0) return [];

  const boardingToDestKm = haversineKm(boardingPoint, destinationCoords);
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
      const stop = index.stops[route.stopIds[j]];
      if (!stop) continue;
      const dKm = haversineKm(stop, destinationCoords);
      if (dKm < bestDropKm) {
        bestDropKm = dKm;
        bestDestIdx = j;
      }
    }
    if (bestDestIdx === -1) continue;
    // Only recommend corridor buses that genuinely bring the rider closer to the destination
    if (bestDropKm >= boardingToDestKm * 0.95 && boardingToDestKm > 0.4) continue;

    const originStop = index.stops[route.stopIds[bestOriginIdx]];
    const dropStop = index.stops[route.stopIds[bestDestIdx]];
    if (!originStop || !dropStop) continue;

    const key = route.routeNumber.toUpperCase();
    const existing = bestPerRoute.get(key);
    if (!existing || bestDropKm < existing.dropStraightKm) {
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

  return [...bestPerRoute.values()].sort((a, b) => a.dropStraightKm - b.dropStraightKm);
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
      const polyKm = computePolylineKm(busRouteGeometry);
      const busDistanceKm = Math.max(
        0.6,
        Math.round(
          (polyKm > 0.2 ? polyKm * 1.08 : haversineKm(c.originStop, c.dropStop) * 1.28) * 10
        ) / 10
      );
      const estimatedRideMin = Math.max(4, Math.round((busDistanceKm / 18) * 60 + c.stopsCount * 0.45));

      if (idx < routedLimit) {
        const [walkToDest, walkToBoard] = await Promise.all([
          getRoutedDistance(c.dropStop, destinationCoords, 'walking'),
          c.originWalkMeters > 60
            ? getRoutedDistance(boardingPoint, c.originStop, 'walking')
            : Promise.resolve(null),
        ]);
        return {
          routeNumber: c.route.routeNumber,
          routeName: c.route.routeName,
          isMetroFeeder: Boolean(c.route.isMetroFeeder),
          boardingStopName: c.originStop.name,
          boardingStopCoords: { lat: c.originStop.lat, lng: c.originStop.lng },
          boardingWalkMeters: walkToBoard?.distanceMeters ?? c.originWalkMeters,
          boardingWalkGeometry: walkToBoard?.geometry,
          dropStopName: c.dropStop.name,
          dropStopCoords: { lat: c.dropStop.lat, lng: c.dropStop.lng },
          stopsCount: c.stopsCount,
          busDistanceKm,
          estimatedRideMin,
          estimatedFareInr: calculatePmpmlStageFare(busDistanceKm, false),
          busRouteGeometry: busRouteGeometry.length >= 2 ? busRouteGeometry : undefined,
          walkToDestinationKm: walkToDest.distanceKm,
          walkToDestinationMin: walkToDest.durationMin,
          walkGeometry: walkToDest.geometry,
          frequencyText: c.route.frequencyText ?? 'Every 15–25 min (PMPML schedule)',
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
        frequencyText: c.route.frequencyText ?? 'Every 15–25 min (PMPML schedule)',
      };
    })
  );
}

interface GoogleTransitStep {
  travelMode?: string;
  distanceMeters?: number;
  staticDuration?: string;
  polyline?: { encodedPolyline?: string };
  startLocation?: { latLng?: { latitude?: number; longitude?: number } };
  endLocation?: { latLng?: { latitude?: number; longitude?: number } };
  transitDetails?: {
    stopDetails?: {
      departureStop?: { name?: string; location?: { latLng?: { latitude?: number; longitude?: number } } };
      arrivalStop?: { name?: string; location?: { latLng?: { latitude?: number; longitude?: number } } };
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

async function fetchGoogleTransitBusItinerary(
  origin: LatLng,
  destination: LatLng
): Promise<DirectBusItinerary | null> {
  const googleKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!googleKey || Date.now() < googleRoutesHaltedUntilMs) return null;

  try {
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': googleKey,
        'X-Goog-FieldMask':
          'routes.distanceMeters,routes.duration,routes.legs.steps.travelMode,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.transitDetails',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        travelMode: 'TRANSIT',
        transitPreferences: {
          allowedTravelModes: ['BUS'],
          routingPreference: 'FEWER_TRANSFERS',
        },
        computeAlternativeRoutes: false,
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (res.status === 429 || res.status === 403 || res.status === 400) {
      googleRoutesHaltedUntilMs = Date.now() + 5 * 60_000;
      return null;
    }
    if (!res.ok) return null;

    const data = (await res.json()) as GoogleTransitRoutesResponse;
    const route = data.routes?.[0];
    const steps = route?.legs?.[0]?.steps ?? [];
    const transitSteps = steps.filter((s) => s.travelMode === 'TRANSIT' && s.transitDetails);
    if (transitSteps.length === 0 || transitSteps.length > 2) return null;

    const legs: DirectBusLeg[] = [];
    for (const step of transitSteps) {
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
      const sec = parseInt(String(step.staticDuration || '600').replace('s', ''), 10) || 600;
      const routeNum = (td?.transitLine?.nameShort || td?.transitLine?.name || 'PMPML').trim();
      const decoded = step.polyline?.encodedPolyline
        ? decodeGoogleEncodedPolyline(step.polyline.encodedPolyline)
        : undefined;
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
        estimatedRideMin: Math.max(4, Math.round(sec / 60)),
        estimatedFareInr: calculatePmpmlStageFare(distKm, false),
        frequencyText: 'Live PMPML schedule',
        routeGeometry: decoded && decoded.length >= 2 ? decoded : undefined,
      });
    }

    if (legs.length === 0) return null;

    const firstWalkStep = steps[0]?.travelMode === 'WALK' ? steps[0] : null;
    const lastWalkStep = steps[steps.length - 1]?.travelMode === 'WALK' ? steps[steps.length - 1] : null;
    const walkToKm = Math.round(((firstWalkStep?.distanceMeters ?? 200) / 1000) * 100) / 100;
    const walkFromKm = Math.round(((lastWalkStep?.distanceMeters ?? 200) / 1000) * 100) / 100;
    const totalSec = parseInt(String(route?.duration || '1200').replace('s', ''), 10) || 1200;
    const totalFareInr = legs.reduce((acc, l) => acc + l.estimatedFareInr, 0);
    const kind = legs.length === 1 ? 'direct' : 'one_transfer';

    return {
      kind,
      headline:
        kind === 'direct'
          ? `Direct PMPML ${legs[0].routeNumber} · ₹${totalFareInr}`
          : `PMPML ${legs[0].routeNumber} → ${legs[1].routeNumber} · ₹${totalFareInr}`,
      legs,
      transferStopName: kind === 'one_transfer' ? legs[0].dropStopName : undefined,
      transferStopCoords: kind === 'one_transfer' ? legs[0].dropStopCoords : undefined,
      transferWaitMin: kind === 'one_transfer' ? 6 : undefined,
      walkToFirstStopKm: walkToKm,
      walkToFirstStopMin: Math.max(1, Math.round((walkToKm / 4.8) * 60)),
      walkToFirstStopGeometry: firstWalkStep?.polyline?.encodedPolyline
        ? decodeGoogleEncodedPolyline(firstWalkStep.polyline.encodedPolyline)
        : undefined,
      walkFromLastStopKm: walkFromKm,
      walkFromLastStopMin: Math.max(1, Math.round((walkFromKm / 4.8) * 60)),
      walkFromLastStopGeometry: lastWalkStep?.polyline?.encodedPolyline
        ? decodeGoogleEncodedPolyline(lastWalkStep.polyline.encodedPolyline)
        : undefined,
      totalFareInr,
      totalDurationMin: Math.max(6, Math.round(totalSec / 60)),
      totalDistanceKm: Math.round(((route?.distanceMeters ?? 3000) / 1000) * 10) / 10,
      source: 'google_transit',
    };
  } catch {
    return null;
  }
}

/**
 * Finds both Direct (single-bus) AND 1-Transfer PMPML bus itineraries from origin → destination.
 * Runs in parallel with Metro on every trip so riders are never forced into Metro when a ₹10–₹20 bus works better.
 */
async function findDirectAndTransferPmpmlBuses(
  originCoords: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  nowIST: Date = new Date()
): Promise<DirectBusItinerary[]> {
  const itineraries: DirectBusItinerary[] = [];
  const straightKm = haversineKm(originCoords, destinationCoords);
  const { hour } = getISTParts(nowIST);
  const isDaytime = hour >= 6 && hour < 22;

  // 1. Direct single-bus GTFS spatial match across ALL 689 official PMPML routes
  let directRaw = searchDirectGtfsRoutes(originCoords, destinationCoords, index, 0.85, 0.85);
  if (directRaw.length === 0) {
    directRaw = searchDirectGtfsRoutes(originCoords, destinationCoords, index, 1.2, 1.2);
  }

  // Filter out night-only RATRANI routes during daytime hours (unless they are the only match)
  const filteredDirect = isDaytime
    ? directRaw.filter((c) => !isRatraniNightRoute(c.route.routeNumber))
    : directRaw;
  const activeDirect = filteredDirect.length > 0 ? filteredDirect : directRaw;

  if (activeDirect.length > 0) {
    // Group routes sharing the same boarding stop + drop stop (or within ~180 m of each other)
    // so riders see ALL valid bus numbers (e.g. 64, 64A, 83, 98, 104, 107, 202, 281, 282...) cleanly as chips!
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
        // Prefer a regular primary city route over a metro shuttle as representative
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

    // Rank stop-pair groups: closest walking + primary regular routes + highest route frequency/count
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
      2
    );

    // Fetch road-snapped polyline for the primary grouped bus leg so the dark blue path hugs Pune roads cleanly
    const primaryRoadGeometry = await Promise.all(
      topGroups.map((g, idx) =>
        idx < 2
          ? getRoutedDistance(g.representative.originStop, g.representative.dropStop, 'driving')
          : Promise.resolve(null)
      )
    );

    for (let i = 0; i < topGroups.length; i += 1) {
      const g = topGroups[i];
      const m = enrichedReps[i];
      const snappedRoad = primaryRoadGeometry[i];
      const allRouteNumbers = sortPmpmlRouteNumbers(g.candidates.map((c) => c.route.routeNumber));
      const primaryRouteNumber = allRouteNumbers[0] ?? m.routeNumber;
      const busDistKm =
        snappedRoad && snappedRoad.distanceKm >= 0.5
          ? snappedRoad.distanceKm
          : m.busDistanceKm;
      const busFareInr = calculatePmpmlStageFare(busDistKm, false);
      const walkToKm = Math.round((m.boardingWalkMeters / 1000) * 100) / 100;
      const walkToMin = Math.max(1, Math.round((walkToKm / 4.8) * 60));
      const rideMin =
        snappedRoad && snappedRoad.durationMin >= 3
          ? Math.max(4, Math.round(snappedRoad.durationMin * 1.25))
          : m.estimatedRideMin ?? Math.max(5, Math.round((busDistKm / 18) * 60));
      const totalMin = walkToMin + 4 + rideMin + m.walkToDestinationMin;
      const totalKm = Math.round((walkToKm + busDistKm + m.walkToDestinationKm) * 10) / 10;
      const bestRoadGeom =
        snappedRoad?.geometry && snappedRoad.geometry.length >= 2
          ? snappedRoad.geometry
          : m.busRouteGeometry;

      const headline =
        allRouteNumbers.length > 1
          ? `Direct PMPML ${allRouteNumbers.slice(0, 3).join(', ')}${allRouteNumbers.length > 3 ? ` +${allRouteNumbers.length - 3} more` : ''} · ₹${busFareInr}`
          : `Direct PMPML ${primaryRouteNumber} · ₹${busFareInr}`;

      itineraries.push({
        kind: 'direct',
        headline,
        allRouteNumbers,
        busCount: allRouteNumbers.length,
        legs: [
          {
            routeNumber: primaryRouteNumber,
            allRouteNumbers,
            routeName: m.routeName,
            isAc: m.isAc,
            isMetroFeeder: isShuttleOrFeederRoute(primaryRouteNumber, m.isMetroFeeder),
            boardingStopName: m.boardingStopName,
            boardingStopCoords: m.boardingStopCoords ?? originCoords,
            dropStopName: m.dropStopName,
            dropStopCoords: m.dropStopCoords,
            stopsCount: m.stopsCount,
            busDistanceKm: busDistKm,
            estimatedRideMin: rideMin,
            estimatedFareInr: busFareInr,
            frequencyText:
              allRouteNumbers.length >= 5
                ? 'Every 3–6 min (high-frequency corridor)'
                : allRouteNumbers.length >= 2
                  ? 'Every 6–10 min (combined buses)'
                  : m.frequencyText,
            routeGeometry: bestRoadGeom,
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
        source: 'pmpml_gtfs',
      });
    }
  }

  // 2. 1-Transfer PMPML bus hub matcher (when fewer than 2 direct buses cover the trip & trip > 2.2 km)
  if (itineraries.length < 2 && straightKm >= 2.0 && index.routes.length > 0) {
    const originStopDist = new Map<string, number>();
    const destStopDist = new Map<string, number>();
    for (const stop of Object.values(index.stops)) {
      const oKm = haversineKm(originCoords, stop);
      if (oKm <= 0.75) originStopDist.set(stop.id, oKm);
      const dKm = haversineKm(destinationCoords, stop);
      if (dKm <= 0.75) destStopDist.set(stop.id, dKm);
    }

    if (originStopDist.size > 0 && destStopDist.size > 0) {
      // Collect routes serving origin (with earliest matching stop idx) and destination (with latest matching stop idx)
      const originRoutes: Array<{ route: PmpmlRouteRecord; oIdx: number; oWalkKm: number }> = [];
      const destRoutesByStop = new Map<
        string,
        Array<{ route: PmpmlRouteRecord; tIdx: number; dIdx: number; dWalkKm: number }>
      >();

      for (const route of index.routes) {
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
            if (arr.length < 6) {
              arr.push({ route, tIdx: t, dIdx: bestDIdx, dWalkKm: bestDWalk });
            }
          }
        }
      }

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
      const maxAllowedBusKm = Math.max(5, straightKm * 2.1 + 1.5);

      for (const orItem of originRoutes.slice(0, 60)) {
        for (let t1 = orItem.oIdx + 1; t1 < orItem.route.stopIds.length; t1 += 1) {
          const transferStopId = orItem.route.stopIds[t1];
          const secondLegs = destRoutesByStop.get(transferStopId);
          if (!secondLegs) continue;
          const transferStop = index.stops[transferStopId];
          const originStop = index.stops[orItem.route.stopIds[orItem.oIdx]];
          if (!transferStop || !originStop) continue;

          for (const sl of secondLegs) {
            if (sl.route.routeNumber.toUpperCase() === orItem.route.routeNumber.toUpperCase()) continue;
            const dropStop = index.stops[sl.route.stopIds[sl.dIdx]];
            if (!dropStop) continue;

            const leg1Km = haversineKm(originStop, transferStop) * 1.25;
            const leg2Km = haversineKm(transferStop, dropStop) * 1.25;
            if (leg1Km < 0.4 || leg2Km < 0.4) continue;
            const totalBusKm = leg1Km + leg2Km;
            if (totalBusKm > maxAllowedBusKm) continue;

            const score = totalBusKm + (orItem.oWalkKm + sl.dWalkKm) * 4;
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

      const topTransfers = [...bestTransferByPair.values()]
        .sort((a, b) => a.score - b.score)
        .slice(0, 2);

      for (const tr of topTransfers) {
        const oStop = index.stops[tr.r1.stopIds[tr.oIdx]];
        const dStop = index.stops[tr.r2.stopIds[tr.dIdx]];
        if (!oStop || !dStop) continue;

        const leg1Km = Math.max(0.8, Math.round(haversineKm(oStop, tr.transferStop) * 1.25 * 10) / 10);
        const leg2Km = Math.max(0.8, Math.round(haversineKm(tr.transferStop, dStop) * 1.25 * 10) / 10);
        const leg1Stops = Math.max(1, tr.t1Idx - tr.oIdx);
        const leg2Stops = Math.max(1, tr.dIdx - tr.t2Idx);
        const leg1Min = Math.max(4, Math.round((leg1Km / 18) * 60 + leg1Stops * 0.4));
        const leg2Min = Math.max(4, Math.round((leg2Km / 18) * 60 + leg2Stops * 0.4));
        const leg1Fare = calculatePmpmlStageFare(leg1Km, false);
        const leg2Fare = calculatePmpmlStageFare(leg2Km, false);
        const totalFareInr = leg1Fare + leg2Fare;

        const [walkStart, walkEnd] = await Promise.all([
          getRoutedDistance(originCoords, oStop, 'walking'),
          getRoutedDistance(dStop, destinationCoords, 'walking'),
        ]);

        itineraries.push({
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
              frequencyText: tr.r1.frequencyText ?? 'Every 15–20 min',
              routeGeometry: extractBusLegGeometry(tr.r1, tr.oIdx, tr.t1Idx, index),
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
              frequencyText: tr.r2.frequencyText ?? 'Every 15–20 min',
              routeGeometry: extractBusLegGeometry(tr.r2, tr.t2Idx, tr.dIdx, index),
            },
          ],
          transferStopName: tr.transferStop.name,
          transferStopCoords: { lat: tr.transferStop.lat, lng: tr.transferStop.lng },
          transferWaitMin: 6,
          walkToFirstStopKm: walkStart.distanceKm,
          walkToFirstStopMin: walkStart.durationMin,
          walkToFirstStopGeometry: walkStart.geometry,
          walkFromLastStopKm: walkEnd.distanceKm,
          walkFromLastStopMin: walkEnd.durationMin,
          walkFromLastStopGeometry: walkEnd.geometry,
          totalFareInr,
          totalDurationMin: walkStart.durationMin + 4 + leg1Min + 6 + leg2Min + walkEnd.durationMin,
          totalDistanceKm: Math.round((walkStart.distanceKm + leg1Km + leg2Km + walkEnd.distanceKm) * 10) / 10,
          source: 'pmpml_gtfs',
        });
      }
    }
  }

  // 3. Optional Google Routes API v2 TRANSIT (BUS) enrichment if GTFS had no direct bus
  if (!itineraries.some((it) => it.kind === 'direct')) {
    const googleTransitBus = await fetchGoogleTransitBusItinerary(originCoords, destinationCoords);
    if (googleTransitBus) {
      itineraries.unshift(googleTransitBus);
    }
  }

  // Sort: direct buses first (by totalDurationMin), then 1-transfer buses
  return itineraries
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'direct' ? -1 : 1;
      return a.totalDurationMin - b.totalDurationMin;
    })
    .slice(0, 5);
}

async function findConnectingPmpmlBuses(
  boardingPoint: LatLng,
  destinationCoords: LatLng,
  index: PmpmlGtfsIndex,
  alightingStation?: MetroStation,
  destinationName?: string
): Promise<PmpmlBusMatch[]> {
  let rawCandidates = searchDirectGtfsRoutes(boardingPoint, destinationCoords, index, 0.6, 1.2);
  if (rawCandidates.length === 0) {
    rawCandidates = searchDirectGtfsRoutes(boardingPoint, destinationCoords, index, 1.0, 2.0);
  }
  if (rawCandidates.length === 0) {
    rawCandidates = searchNearestCorridorRoutes(boardingPoint, destinationCoords, index, 0.8);
  }

  const matches: PmpmlBusMatch[] =
    rawCandidates.length > 0
      ? await enrichBusCandidates(rawCandidates, boardingPoint, destinationCoords, index, 3)
      : [];

  if (alightingStation && cachedBundledFeeders?.length) {
    const destTokens = (destinationName ?? '')
      .toLowerCase()
      .split(/[\s,/-]+/)
      .filter((t) => t.length >= 4);

    const stationFeeders = cachedBundledFeeders.filter((f) =>
      f.connectedStationIds.includes(alightingStation.id)
    );

    const matchingFeeders = stationFeeders.filter((f) => {
      const hay = `${f.destination} ${f.origin}`.toLowerCase();
      return destTokens.some((tok) => hay.includes(tok));
    });
    const chosenFeeders = matchingFeeders.length > 0 ? matchingFeeders : stationFeeders;
    const seenNums = new Set(matches.map((m) => m.routeNumber.toUpperCase()));

    for (const feeder of chosenFeeders) {
      if (seenNums.has(feeder.routeNumber.toUpperCase())) continue;
      seenNums.add(feeder.routeNumber.toUpperCase());
      const busDistanceKm = Math.max(1.2, Math.round(haversineKm(boardingPoint, destinationCoords) * 0.85 * 10) / 10);
      const estWalkKm = Math.max(
        0.2,
        Math.round(haversineKm(boardingPoint, destinationCoords) * 0.35 * 10) / 10
      );
      matches.push({
        routeNumber: feeder.routeNumber,
        routeName: `${feeder.origin} → ${feeder.destination}`,
        isMetroFeeder: true,
        boardingStopName: feeder.boardingPoint,
        boardingStopCoords: boardingPoint,
        boardingWalkMeters: 80,
        dropStopName: feeder.destination.split('&')[0].trim(),
        dropStopCoords: destinationCoords,
        stopsCount: 4,
        busDistanceKm,
        estimatedRideMin: Math.max(5, Math.round((busDistanceKm / 18) * 60)),
        estimatedFareInr: calculatePmpmlStageFare(busDistanceKm, false),
        walkToDestinationKm: estWalkKm,
        walkToDestinationMin: Math.max(2, Math.round((estWalkKm / 4.8) * 60)),
        frequencyText: feeder.frequency,
      });
    }
  }

  return matches;
}

function buildModeRecommendation(params: {
  distanceKm: number;
  walkMin: number;
  buses: PmpmlBusMatch[];
  autoOption: AutoFareBreakdown;
  liveExitWarnings: LiveExitAlert[];
  isNightWindow: boolean;
}): TravelModeRecommendation {
  const { distanceKm, walkMin, buses, autoOption, liveExitWarnings, isNightWindow } = params;
  const noAutosAlert = liveExitWarnings.some((a) => a.type === 'NO_AUTOS');
  const busSlowAlert = liveExitWarnings.some((a) => a.type === 'BUS_LATE');
  const topBus = buses[0] ?? null;
  const allBusNums = buses.map((b) => b.routeNumber).join(', ');
  const walkKm = Math.round(distanceKm * 10) / 10;

  const walkSummary = `${walkKm.toFixed(1)} km (~${walkMin} min · Free)`;
  const busSummary = topBus
    ? `PMPML ${allBusNums} · ₹${topBus.estimatedFareInr} (${topBus.walkToDestinationKm} km drop walk)`
    : 'No direct PMPML bus matched on this leg';
  const autoSummary = `₹${autoOption.finalFareInr} RTA meter (${autoOption.distanceKm} km, ~${autoOption.durationMin} min)${
    noAutosAlert ? ' · ⚠️ No autos reported now' : ''
  }`;

  if (distanceKm <= 0.35 && !isNightWindow) {
    return {
      recommendedMode: 'walk',
      headline: `Walk (${Math.round(distanceKm * 1000)} m · ~${walkMin} min)`,
      reason: `Walking ${Math.round(distanceKm * 1000)} m takes ~${walkMin} min and saves the ₹${autoOption.finalFareInr} minimum auto fare.`,
      walkSummary,
      busSummary,
      autoSummary,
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
    };
  }

  if (topBus && !busSlowAlert && topBus.walkToDestinationKm <= 1.2 && autoOption.finalFareInr >= topBus.estimatedFareInr * 3) {
    const savings = Math.max(0, autoOption.finalFareInr - topBus.estimatedFareInr);
    return {
      recommendedMode: 'bus',
      headline: `Best value: PMPML ${allBusNums} (save ₹${savings})`,
      reason: `Waiting for PMPML ${allBusNums} costs only ₹${topBus.estimatedFareInr} (${topBus.frequencyText}) and saves ₹${savings} compared to a ₹${autoOption.finalFareInr} auto, with only ${topBus.walkToDestinationKm} km walk after ${topBus.dropStopName}.`,
      walkSummary,
      busSummary,
      autoSummary,
    };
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

  // 3. Nearest Open Metro Stations (Origin & Destination) + Parallel Direct Bus / Direct Walk & Auto
  const originMetro = findNearestStations(originCoords, stations);
  const destMetro = findNearestStations(destCoords, stations);
  const directStraightKm = haversineKm(originCoords, destCoords);

  const [directWalk, directDrive, directBusItineraries] = await Promise.all([
    getPedestrianWalkLeg(originCoords, destCoords),
    getRoutedDistance(originCoords, destCoords, 'driving'),
    findDirectAndTransferPmpmlBuses(originCoords, destCoords, pmpmlIndex, nowIST),
  ]);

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

  const directBusOption = {
    available: directBusItineraries.length > 0,
    itineraries: directBusItineraries,
    note:
      directBusItineraries.length > 0
        ? directBusItineraries[0].kind === 'direct'
          ? `Direct PMPML bus ${directBusItineraries[0].legs[0].routeNumber} (~₹${directBusItineraries[0].totalFareInr}, ~${directBusItineraries[0].totalDurationMin} min) goes straight to your destination without Metro.`
          : `1-transfer PMPML bus (${directBusItineraries[0].legs.map((l) => l.routeNumber).join(' → ')}, ~₹${directBusItineraries[0].totalFareInr}) connects your route via ${directBusItineraries[0].transferStopName}.`
        : 'No direct or 1-transfer PMPML bus matched your exact stops in the local GTFS index.',
  };

  // 4. Short-Trip Guard (Confirmed Rule): skip Metro under 1.5 km OR same nearest station
  if (
    directStraightKm <= 1.5 ||
    directWalk.distanceKm <= 1.5 ||
    originMetro.openStation.id === destMetro.openStation.id
  ) {
    const directBuses = await findConnectingPmpmlBuses(
      originCoords,
      destCoords,
      pmpmlIndex,
      undefined,
      destGeo.name
    );

    const directModeRec = buildModeRecommendation({
      distanceKm: directWalk.distanceKm,
      walkMin: directWalk.durationMin,
      buses: directBuses,
      autoOption: directAutoOption,
      liveExitWarnings: input.activeAlerts ?? [],
      isNightWindow: directAutoOption.isNightWindow,
    });

    const topDirectBus = directBusItineraries[0] ?? null;
    const recommendedTopMode: TopRouteMode = directAutoWalkOption.preferWalk
      ? 'auto_walk'
      : topDirectBus &&
          topDirectBus.kind === 'direct' &&
          topDirectBus.walkToFirstStopKm + topDirectBus.walkFromLastStopKm <= 1.0
        ? 'direct_bus'
        : 'auto_walk';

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
        note:
          directBuses.length > 0
            ? `Found ${directBuses.length} direct PMPML bus route(s): ${directBuses.map((b) => b.routeNumber).join(', ')}.`
            : 'No single direct PMPML route matched near your exact coordinates; walking or auto-rickshaw is best.',
      },
      directBusOption,
      directAutoWalkOption,
      autoOption: directAutoOption,
      modeRecommendation: directModeRec,
    };
  }

  // 5. Full Multimodal Trip: First Mile + Metro Leg + Best Exit + True Pedestrian Last Mile
  let chosenDestStation = destMetro.openStation;
  let exitDecision = selectBestExit(
    chosenDestStation,
    destCoords,
    input.activeAlerts ?? []
  );

  // Only consider switching to 2nd-nearest station if destination is NOT right beside the 1st-nearest station (> 350 m)
  const nearFirstDestStation = haversineKm(chosenDestStation, destCoords) <= 0.35;
  if (!nearFirstDestStation) {
    const primaryDirectCheck = searchDirectGtfsRoutes(
      exitDecision.recommendedExit.coords,
      destCoords,
      pmpmlIndex,
      0.6,
      1.2
    );
    if (primaryDirectCheck.length === 0 && destMetro.openCandidates.length > 1) {
      const altCandidate = destMetro.openCandidates[1];
      if (
        altCandidate.station.id !== originMetro.openStation.id &&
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
          0.6,
          1.2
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
    originMetro.openStation,
    chosenDestStation,
    stations,
    nowIST
  );

  // Compute TRUE pedestrian walking legs first (fixes Garware College 700m car loop -> ~50m stairs walk!)
  const [firstMileWalk, lastMileWalk] = await Promise.all([
    getPedestrianWalkLeg(originCoords, originMetro.openStation, {
      stationName: originMetro.openStation.name,
    }),
    getPedestrianWalkLeg(exitDecision.recommendedExit.coords, destCoords, {
      stationCenter: chosenDestStation,
      stationName: chosenDestStation.name,
      exitLabel: exitDecision.recommendedExit.label,
      hasLift: exitDecision.recommendedExit.hasLift,
    }),
  ]);

  // Only fetch driving/feeder-bus legs when distance exceeds the 350 m walk-only threshold
  const [firstMileDrive, firstMileBuses, lastMileDrive, pmpmlMatches] = await Promise.all([
    firstMileWalk.walkOnly
      ? Promise.resolve({
          distanceKm: firstMileWalk.distanceKm,
          distanceMeters: firstMileWalk.distanceMeters,
          durationMin: firstMileWalk.durationMin,
          source: 'estimated_haversine' as const,
          geometry: firstMileWalk.routeGeometry,
        })
      : getRoutedDistance(originCoords, originMetro.openStation, 'driving'),
    firstMileWalk.walkOnly
      ? Promise.resolve([] as PmpmlBusMatch[])
      : findConnectingPmpmlBuses(
          originCoords,
          originMetro.openStation,
          pmpmlIndex,
          originMetro.openStation,
          originMetro.openStation.name
        ),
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
      : findConnectingPmpmlBuses(
          exitDecision.recommendedExit.coords,
          destCoords,
          pmpmlIndex,
          chosenDestStation,
          destGeo.name
        ),
  ]);

  const firstMileAuto = calculatePuneAutoFare(firstMileDrive.distanceKm, {
    currentTimeIST: nowIST,
  });

  const lastMileAuto = calculatePuneAutoFare(lastMileDrive.distanceKm, {
    durationMin: lastMileDrive.durationMin,
    currentTimeIST: nowIST,
    luggageCount: input.luggageCount,
    distanceSource: lastMileDrive.source,
    routeGeometry: lastMileDrive.geometry,
  });

  const leg1BusFare = firstMileWalk.walkOnly
    ? 0
    : firstMileBuses[0]?.estimatedFareInr ?? 10;
  const leg3BusFare = lastMileWalk.walkOnly
    ? 0
    : pmpmlMatches[0]?.estimatedFareInr ?? 10;
  const leg1AutoFare = firstMileWalk.walkOnly ? 0 : firstMileAuto.finalFareInr;
  const leg3AutoFare = lastMileWalk.walkOnly ? 0 : lastMileAuto.finalFareInr;

  const modeRecommendation: TravelModeRecommendation = lastMileWalk.walkOnly
    ? {
        recommendedMode: 'walk',
        headline: `Just walk ${lastMileWalk.distanceMeters} m (~${lastMileWalk.durationMin} min)`,
        reason:
          lastMileWalk.guidanceNote ||
          `${destGeo.name} is right outside ${chosenDestStation.name} (${exitDecision.recommendedExit.label}) — just take the lift or stairs down and walk ${lastMileWalk.distanceMeters} m.`,
        walkSummary: `${lastMileWalk.distanceMeters} m (~${lastMileWalk.durationMin} min · Free)`,
        busSummary: 'No bus needed — right outside station',
        autoSummary: 'No auto needed — right outside station',
      }
    : buildModeRecommendation({
        distanceKm: lastMileWalk.distanceKm,
        walkMin: lastMileWalk.durationMin,
        buses: pmpmlMatches,
        autoOption: lastMileAuto,
        liveExitWarnings: exitDecision.liveExitWarnings,
        isNightWindow: lastMileAuto.isNightWindow,
      });

  // Smart default top tab: promote Direct Bus when a direct single bus is cheaper and avoids long Metro first/last-mile detours
  const metroAccessMin = firstMileWalk.walkOnly ? firstMileWalk.durationMin : firstMileAuto.durationMin;
  const metroEgressMin = lastMileWalk.walkOnly ? lastMileWalk.durationMin : lastMileAuto.durationMin;
  const metroTotalMin = metroAccessMin + metroDetails.estimatedRideMin + metroEgressMin;
  const metroBaseTotalFare = metroDetails.estimatedMetroFareInr + leg1BusFare + leg3BusFare;
  const topDirectBus = directBusItineraries[0] ?? null;
  const directBusBeatsMetro = Boolean(
    topDirectBus &&
      topDirectBus.kind === 'direct' &&
      topDirectBus.walkToFirstStopKm + topDirectBus.walkFromLastStopKm <= 1.1 &&
      ((firstMileWalk.distanceKm >= 1.0 && topDirectBus.totalFareInr <= metroBaseTotalFare) ||
        (topDirectBus.totalDurationMin <= metroTotalMin + 6 && topDirectBus.totalFareInr < metroBaseTotalFare))
  );
  const recommendedTopMode: TopRouteMode = directBusBeatsMetro ? 'direct_bus' : 'metro';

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
      routeGeometry: firstMileWalk.walkOnly ? firstMileWalk.routeGeometry : firstMileDrive.geometry,
      walkGeometry: firstMileWalk.routeGeometry,
    },
    metroLeg: {
      boardingStation: originMetro.openStation,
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
      note: lastMileWalk.walkOnly
        ? lastMileWalk.guidanceNote || `Only ${lastMileWalk.distanceMeters} m from exit — walk directly.`
        : pmpmlMatches.length > 0
          ? `Found ${pmpmlMatches.length} connecting PMPML bus route(s) (${pmpmlMatches.map((b) => b.routeNumber).join(', ')}) outside ${chosenDestStation.name} (${exitDecision.recommendedExit.label}).`
          : `No direct single-bus PMPML route matched from ${chosenDestStation.name} to ${destGeo.name} in the loaded GTFS index. Take an auto from ${exitDecision.recommendedExit.label}.`,
    },
    directBusOption,
    directAutoWalkOption,
    autoOption: lastMileAuto,
    modeRecommendation,
    combinedFares: {
      metroFareInr: metroDetails.estimatedMetroFareInr,
      busTotalInr: leg1BusFare + metroDetails.estimatedMetroFareInr + leg3BusFare,
      autoTotalInr: leg1AutoFare + metroDetails.estimatedMetroFareInr + leg3AutoFare,
    },
  };
}
