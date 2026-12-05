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
  breakdownText: string;
  nightRuleNote: string;
  distanceSource: 'google_routes' | 'osrm' | 'estimated_haversine';
  routeGeometry?: [number, number][];
}

export interface PmpmlBusMatch {
  routeNumber: string;
  routeName: string;
  isMetroFeeder: boolean;
  boardingStopName: string;
  boardingWalkMeters: number;
  dropStopName: string;
  dropStopCoords: LatLng;
  stopsCount: number;
  busDistanceKm: number;
  estimatedFareInr: number;
  walkToDestinationKm: number;
  walkToDestinationMin: number;
  walkGeometry?: [number, number][];
  frequencyText: string;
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
  firstMile?: {
    distanceKm: number;
    walkMin: number;
    estimatedAutoInr: number;
    buses: PmpmlBusMatch[];
    routeGeometry?: [number, number][];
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
  pmpmlOption: {
    available: boolean;
    matches: PmpmlBusMatch[];
    note: string;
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
  durationMin: number;
  source: 'google_routes' | 'osrm' | 'estimated_haversine';
  geometry?: [number, number][];
}> {
  const googleKey = process.env.GOOGLE_MAPS_API_KEY;
  let googleFallbackMetrics: { distanceKm: number; durationMin: number } | null = null;

  // 1. Google Routes API v2 (preferred when server key is configured)
  if (googleKey) {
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
      if (res.ok) {
        const data = (await res.json()) as GoogleRoutesResponse;
        const route = data.routes?.[0];
        if (route?.distanceMeters) {
          const seconds = parseInt(String(route.duration || '0').replace('s', ''), 10) || 0;
          const distanceKm = Math.round((route.distanceMeters / 1000) * 10) / 10;
          const durationMin = Math.max(1, Math.round(seconds / 60));
          const encoded = route.polyline?.encodedPolyline;
          const decoded = encoded ? decodeGoogleEncodedPolyline(encoded) : [];
          if (decoded.length >= 2) {
            return {
              distanceKm,
              durationMin,
              source: 'google_routes',
              geometry: decoded,
            };
          }
          googleFallbackMetrics = { distanceKm, durationMin };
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
        return {
          distanceKm: googleFallbackMetrics?.distanceKm ?? Math.round((route.distance / 1000) * 10) / 10,
          durationMin: googleFallbackMetrics?.durationMin ?? Math.max(1, Math.round((route.duration || 60) / 60)),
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
  const factor = mode === 'driving' ? 1.35 : 1.25;
  const distKm = Math.max(0.1, Math.round(haversineKm(from, to) * factor * 10) / 10);
  const speedKmh = mode === 'driving' ? 22 : 4.8;
  return {
    distanceKm: distKm,
    durationMin: Math.max(1, Math.round((distKm / speedKmh) * 60)),
    source: 'estimated_haversine',
    geometry: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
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
    breakdownText: `${breakdownParts.join(' + ')} = ₹${finalFareInr}`,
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
  originStop: PmpmlStop;
  originWalkMeters: number;
  dropStop: PmpmlStop;
  dropStraightKm: number;
  stopsCount: number;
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
    if (!existing || bestDropKm < existing.dropStraightKm) {
      bestPerRoute.set(key, {
        route,
        originStop,
        originWalkMeters: bestOriginMeters,
        dropStop,
        dropStraightKm: bestDropKm,
        stopsCount: bestDestIdx - bestOriginIdx,
      });
    }
  }

  return [...bestPerRoute.values()].sort((a, b) => {
    const diff = a.dropStraightKm - b.dropStraightKm;
    if (Math.abs(diff) > 0.15) return diff;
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
  destinationCoords: LatLng,
  routedLimit = 3
): Promise<PmpmlBusMatch[]> {
  return Promise.all(
    candidates.map(async (c, idx): Promise<PmpmlBusMatch> => {
      const busDistanceKm = Math.max(
        0.8,
        Math.round(haversineKm(c.originStop, c.dropStop) * 1.25 * 10) / 10
      );
      if (idx < routedLimit) {
        const walk = await getRoutedDistance(c.dropStop, destinationCoords, 'walking');
        return {
          routeNumber: c.route.routeNumber,
          routeName: c.route.routeName,
          isMetroFeeder: Boolean(c.route.isMetroFeeder),
          boardingStopName: c.originStop.name,
          boardingWalkMeters: c.originWalkMeters,
          dropStopName: c.dropStop.name,
          dropStopCoords: { lat: c.dropStop.lat, lng: c.dropStop.lng },
          stopsCount: c.stopsCount,
          busDistanceKm,
          estimatedFareInr: calculatePmpmlStageFare(busDistanceKm, false),
          walkToDestinationKm: walk.distanceKm,
          walkToDestinationMin: walk.durationMin,
          walkGeometry: walk.geometry,
          frequencyText: c.route.frequencyText ?? 'Every 15–25 min (PMPML schedule)',
        };
      }
      const walkKm = Math.max(
        0.1,
        Math.round(haversineKm(c.dropStop, destinationCoords) * 1.25 * 10) / 10
      );
      return {
        routeNumber: c.route.routeNumber,
        routeName: c.route.routeName,
        isMetroFeeder: Boolean(c.route.isMetroFeeder),
        boardingStopName: c.originStop.name,
        boardingWalkMeters: c.originWalkMeters,
        dropStopName: c.dropStop.name,
        dropStopCoords: { lat: c.dropStop.lat, lng: c.dropStop.lng },
        stopsCount: c.stopsCount,
        busDistanceKm,
        estimatedFareInr: calculatePmpmlStageFare(busDistanceKm, false),
        walkToDestinationKm: walkKm,
        walkToDestinationMin: Math.max(1, Math.round((walkKm / 4.8) * 60)),
        frequencyText: c.route.frequencyText ?? 'Every 15–25 min (PMPML schedule)',
      };
    })
  );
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
      ? await enrichBusCandidates(rawCandidates, destinationCoords, 3)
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
        boardingWalkMeters: 80,
        dropStopName: feeder.destination.split('&')[0].trim(),
        dropStopCoords: destinationCoords,
        stopsCount: 4,
        busDistanceKm,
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

  if (walkKm <= 0.9 && !isNightWindow) {
    return {
      recommendedMode: 'walk',
      headline: `Walk (${walkKm.toFixed(1)} km · ~${walkMin} min)`,
      reason: `Walking ${walkKm.toFixed(1)} km takes ~${walkMin} min and saves the ₹${autoOption.finalFareInr} minimum auto fare.`,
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

  // 3. Nearest Open Metro Stations (Origin & Destination) + Closed-Station Redirects
  const originMetro = findNearestStations(originCoords, stations);
  const destMetro = findNearestStations(destCoords, stations);
  const directStraightKm = haversineKm(originCoords, destCoords);

  // 4. Short-Trip Guard: skip Metro if destination is <= 2.5 km away or same station
  if (
    directStraightKm <= 2.5 ||
    originMetro.openStation.id === destMetro.openStation.id
  ) {
    const [directDrive, directBuses] = await Promise.all([
      getRoutedDistance(originCoords, destCoords, 'driving'),
      findConnectingPmpmlBuses(originCoords, destCoords, pmpmlIndex, undefined, destGeo.name),
    ]);

    const autoOption = calculatePuneAutoFare(directDrive.distanceKm, {
      durationMin: directDrive.durationMin,
      currentTimeIST: nowIST,
      luggageCount: input.luggageCount,
      distanceSource: directDrive.source,
      routeGeometry: directDrive.geometry,
    });

    const directWalkMin = Math.max(2, Math.round((directDrive.distanceKm / 4.8) * 60));
    const directModeRec = buildModeRecommendation({
      distanceKm: directDrive.distanceKm,
      walkMin: directWalkMin,
      buses: directBuses,
      autoOption,
      liveExitWarnings: input.activeAlerts ?? [],
      isNightWindow: autoOption.isNightWindow,
    });

    return {
      status: 'ok',
      origin: { label: originLabel, coords: originCoords, source: originSource },
      destination: { name: destGeo.name, coords: destCoords, source: destGeo.source },
      skipMetro: true,
      skipMetroReason:
        directStraightKm <= 2.5
          ? `Your destination is only ~${directDrive.distanceKm} km away — taking a direct auto or PMPML bus is faster than boarding the Metro.`
          : `Both your start point and destination share the same nearest Metro station (${originMetro.openStation.name}), so travel directly by PMPML bus or auto.`,
      pmpmlOption: {
        available: directBuses.length > 0,
        matches: directBuses,
        note:
          directBuses.length > 0
            ? `Found ${directBuses.length} direct PMPML bus route(s): ${directBuses.map((b) => b.routeNumber).join(', ')}.`
            : 'No single direct PMPML route matched in local GTFS near your exact coordinates; auto-rickshaw or walking is best.',
      },
      autoOption,
      modeRecommendation: directModeRec,
    };
  }

  // 5. Full Multimodal Trip: First Mile + Metro Leg + Best Exit + Last Mile (PMPML & Auto)
  // Pass 2 optimization: if 1st-nearest open Metro has no direct Pass-1 bus AND 2nd-nearest open Metro
  // (within +2.5 km of destination and not equal to origin station) DOES have a direct Pass-1 bus, prefer 2nd-nearest!
  let chosenDestStation = destMetro.openStation;
  let exitDecision = selectBestExit(
    chosenDestStation,
    destCoords,
    input.activeAlerts ?? []
  );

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

  const [firstMileDrive, firstMileBuses, lastMileDrive, pmpmlMatches] = await Promise.all([
    getRoutedDistance(originCoords, originMetro.openStation, 'driving'),
    findConnectingPmpmlBuses(
      originCoords,
      originMetro.openStation,
      pmpmlIndex,
      originMetro.openStation,
      originMetro.openStation.name
    ),
    getRoutedDistance(exitDecision.recommendedExit.coords, destCoords, 'driving'),
    findConnectingPmpmlBuses(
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

  const leg1BusFare = firstMileBuses[0]?.estimatedFareInr ?? (firstMileDrive.distanceKm <= 0.8 ? 0 : 10);
  const leg3BusFare = pmpmlMatches[0]?.estimatedFareInr ?? (lastMileDrive.distanceKm <= 0.8 ? 0 : 15);
  const leg1AutoFare = firstMileDrive.distanceKm <= 0.8 ? 0 : firstMileAuto.finalFareInr;
  const leg3AutoFare = lastMileDrive.distanceKm <= 0.8 ? 0 : lastMileAuto.finalFareInr;

  const lastMileWalkMin = Math.max(2, Math.round((lastMileDrive.distanceKm / 4.8) * 60));
  const modeRecommendation = buildModeRecommendation({
    distanceKm: lastMileDrive.distanceKm,
    walkMin: lastMileWalkMin,
    buses: pmpmlMatches,
    autoOption: lastMileAuto,
    liveExitWarnings: exitDecision.liveExitWarnings,
    isNightWindow: lastMileAuto.isNightWindow,
  });

  return {
    status: 'ok',
    origin: { label: originLabel, coords: originCoords, source: originSource },
    destination: { name: destGeo.name, coords: destCoords, source: destGeo.source },
    skipMetro: false,
    firstMile: {
      distanceKm: firstMileDrive.distanceKm,
      walkMin: Math.max(2, Math.round((firstMileDrive.distanceKm / 4.8) * 60)),
      estimatedAutoInr: firstMileAuto.finalFareInr,
      buses: firstMileBuses,
      routeGeometry: firstMileDrive.geometry,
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
    pmpmlOption: {
      available: pmpmlMatches.length > 0,
      matches: pmpmlMatches,
      note:
        pmpmlMatches.length > 0
          ? `Found ${pmpmlMatches.length} connecting PMPML bus route(s) (${pmpmlMatches.map((b) => b.routeNumber).join(', ')}) outside ${chosenDestStation.name} (${exitDecision.recommendedExit.label}).`
          : `No direct single-bus PMPML route matched from ${chosenDestStation.name} to ${destGeo.name} in the loaded GTFS index. Take an auto from ${exitDecision.recommendedExit.label}.`,
    },
    autoOption: lastMileAuto,
    modeRecommendation,
    combinedFares: {
      metroFareInr: metroDetails.estimatedMetroFareInr,
      busTotalInr: leg1BusFare + metroDetails.estimatedMetroFareInr + leg3BusFare,
      autoTotalInr: leg1AutoFare + metroDetails.estimatedMetroFareInr + leg3AutoFare,
    },
  };
}
