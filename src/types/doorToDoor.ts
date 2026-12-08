export interface LatLng {
  lat: number;
  lng: number;
}

export type MetroLineId = 'pink' | 'purple' | 'aqua';

export interface DoorToDoorMetroStation {
  id: string;
  code?: string;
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
}

export interface DoorToDoorLiveAlert {
  stationId: string;
  station: string;
  exit?: string;
  type: string;
  text: string;
  minutesAgo?: number;
}

export interface DoorToDoorAutoFare {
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

export interface DoorToDoorPmpmlMatch {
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

export interface PlatformDirectionSpec {
  platformNumber: 1 | 2;
  lineId: MetroLineId;
  towards: string;
  directionCompass: string;
  sideHint: string;
  floorCode: string;
  floorLabel: string;
}

export interface InterchangeTransferGuide {
  hubStationId: string;
  hubStationName: string;
  fromLine: MetroLineId;
  toLine: MetroLineId;
  fromFloorCode: string;
  fromFloorLabel: string;
  toFloorCode: string;
  toFloorLabel: string;
  verticalDirection: 'UP' | 'DOWN' | 'SKYWALK_UP' | 'SKYWALK_DOWN' | 'SAME_LEVEL';
  headline: string;
  stepByStep: string[];
  escalatorLiftNote: string;
  separateTicketRequired: boolean;
  nextPlatform: PlatformDirectionSpec;
}

export interface MetroTrackSegment {
  lineId: MetroLineId;
  points: [number, number][];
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
    buses: DoorToDoorPmpmlMatch[];
    transferBuses?: DirectBusItinerary[];
    noDirectBusNote?: string;
    routeGeometry?: [number, number][];
    walkGeometry?: [number, number][];
  };
  metroLeg?: {
    boardingStation: DoorToDoorMetroStation;
    alightingStation: DoorToDoorMetroStation;
    closedStationWarnings: string[];
    linesUsed: MetroLineId[];
    requiresInterchange: boolean;
    interchangeNote?: string;
    interchangeTransfer?: InterchangeTransferGuide;
    boardingPlatform?: PlatformDirectionSpec;
    boardingFloorLabel?: string;
    alightingFloorLabel?: string;
    trackSegments?: MetroTrackSegment[];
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
    liveExitWarnings: DoorToDoorLiveAlert[];
    alternateExitSuggestion?: string;
  };
  lastMileWalk?: WalkLegDetail;
  pmpmlOption: {
    available: boolean;
    matches: DoorToDoorPmpmlMatch[];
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
    auto: DoorToDoorAutoFare;
    preferWalk: boolean;
  };
  autoOption: DoorToDoorAutoFare;
  modeRecommendation?: TravelModeRecommendation;
  combinedFares?: {
    metroFareInr: number;
    busTotalInr: number;
    autoTotalInr: number;
  };
  /** Ranked multimodal RAPTOR journeys, best first (§9.6). */
  journeys?: Journey[];
  /** Plan-level warnings: closed stations, modelled timings, separate operator tickets (§9.6). */
  planWarnings?: string[];
  /** Goal-tagged route comparison cards for the unified trip strip. */
  goalOptions?: GoalRouteOption[];
  /** Whether the conditional Google Routes Transit fallback was called. */
  googleTransitTriggered?: boolean;
  /** Isolated text-only Google Transit fallback details + free deep link. */
  googleTransitFallback?: GoogleTransitFallbackInfo;
  /** Universal multimodal scorer summary telemetry. */
  scoringSummary?: {
    winnerFamily: string;
    scoringElapsedMs: number;
    detourRatio: number;
  };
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

export interface TravelModeRecommendation {
  recommendedMode: 'walk' | 'bus' | 'auto' | 'metro';
  headline: string;
  reason: string;
  walkSummary: string;
  busSummary: string;
  autoSummary: string;
  metroSummary?: string;
}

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
  lineId?: MetroLineId;
  stopsCount?: number;

  fareInr: number;
  fareSource: FareSource;
  timeSource: TimeSource;
  walkMeters?: number;
  walkSource?: 'osrm' | 'google_routes' | 'estimated';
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
