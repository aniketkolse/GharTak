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
  breakdownText: string;
  nightRuleNote: string;
  distanceSource: 'google_routes' | 'osrm' | 'estimated_haversine';
  routeGeometry?: [number, number][];
}

export interface DoorToDoorPmpmlMatch {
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
  firstMile?: {
    distanceKm: number;
    walkMin: number;
    estimatedAutoInr: number;
    buses: DoorToDoorPmpmlMatch[];
    routeGeometry?: [number, number][];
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
  pmpmlOption: {
    available: boolean;
    matches: DoorToDoorPmpmlMatch[];
    note: string;
  };
  autoOption: DoorToDoorAutoFare;
  modeRecommendation?: TravelModeRecommendation;
  combinedFares?: {
    metroFareInr: number;
    busTotalInr: number;
    autoTotalInr: number;
  };
}

export interface TravelModeRecommendation {
  recommendedMode: 'walk' | 'bus' | 'auto';
  headline: string;
  reason: string;
  walkSummary: string;
  busSummary: string;
  autoSummary: string;
}
