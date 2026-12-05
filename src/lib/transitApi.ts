/**
 * Typed client wrappers for the deterministic transit endpoints.
 *
 * Every response here is produced by `server/services/*` from the
 * bundled, verified JSON/GTFS snapshots or live feeds.
 */
import { safeFetchJson } from './api';
import type { DoorToDoorPlan, LatLng } from '../types/doorToDoor';

export type TransitLineId = 'pink' | 'purple' | 'aqua';
export type StationStatus = 'OPEN' | 'CLOSED';

export interface LocalizedText {
  en: string;
  mr: string;
  hi: string;
}

export interface StationRef {
  id: string;
  code: string;
  sequence: number;
  lineId: TransitLineId;
  name: LocalizedText;
  status: StationStatus;
  redirectStationId: string | null;
}

export interface Departure {
  estimatedAt: string;
  minutesFromNow: number;
  basis: 'timetable';
}

export interface MetroLeg {
  lineId: TransitLineId;
  lineName: LocalizedText;
  colorVar: string;
  from: StationRef;
  to: StationRef;
  direction: string;
  stops: number;
  distanceKm: number;
  travelMinutes: number;
  fareInr: number;
  fareSlab: string;
  firstTrain: string;
  lastTrain: string;
  nextDepartures: Departure[];
  serviceEnded: boolean;
  lastTrainWarning: string | null;
}

export interface InterchangeInfo {
  required: boolean;
  at: string | null;
  lines: TransitLineId[];
  separateTicket: boolean;
  footbridgeMeters: number | null;
  walkMinutes: number;
  note: string | null;
}

export interface TicketGroup {
  operator: 'pink' | 'maha';
  lines: TransitLineId[];
  fareInr: number;
}

export interface MetroScheduleResponse {
  from: StationRef;
  to: StationRef;
  legs: MetroLeg[];
  interchange: InterchangeInfo;
  tickets: TicketGroup[];
  totalTravelMinutes: number;
  totalFareInr: number;
  totalDistanceKm: number;
  redirect: { fromChanged: boolean; toChanged: boolean; notice: string | null };
  estimated: true;
  generatedAtIso: string;
}

export interface PmpmlRoute {
  routeNumber: string;
  displayName: string;
  kind: 'metro-feeder' | 'city';
  origin: string;
  destination: string;
  viaStops: string[];
  connectedStationIds: string[];
  boardingPoint: string | null;
  frequency: string;
  tripsPerDay: number | null;
  operatingWindow: { first: string; last: string };
  source: 'bundled-verified' | 'gtfs' | 'live';
  sourceRef?: string;
}

export interface PmpmlSearchResponse {
  query: {
    stationId: string | null;
    originText: string | null;
    destinationText: string | null;
    busNumber: string | null;
  };
  matches: PmpmlRoute[];
  fallbackUsed: boolean;
  generatedAtIso: string;
}

export interface LivePmpmlBus {
  id: string;
  routeNumber: string;
  routeName: string;
  vehicleNumber: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  speedKmh: number;
  isAc?: boolean;
  isMetroFeeder?: boolean;
  nextStopName: string;
  destinationName: string;
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  updatedAtIso: string;
}

export interface LivePmpmlResponse {
  route: string;
  source: 'reclaim_live' | 'gtfs_schedule_realtime';
  totalActiveCount: number;
  vehicles: LivePmpmlBus[];
  buses: LivePmpmlBus[];
  updatedAtIso: string;
}

export interface PmpmlRouteDetail {
  routeNumber: string;
  routeName: string;
  isMetroFeeder: boolean;
  frequencyText?: string;
  stops: Array<{ id: string; name: string; lat: number; lng: number }>;
  polyline: LatLng[];
}

export interface PlaceSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  lat?: number;
  lng?: number;
}

export interface PlacesAutocompleteResponse {
  suggestions: PlaceSuggestion[];
  quotaExceeded: boolean;
}

export type DistanceSource = 'user' | 'osrm' | 'haversine';

export interface AutoFareResponse {
  mode: 'distance' | 'point-to-point';
  distanceKm: number;
  distanceSource: DistanceSource;
  baseFareInr: number;
  baseDistanceKm: number;
  extraDistanceKm: number;
  extraFareInr: number;
  dayFareInr: number;
  isNightWindow: boolean;
  nightWindow: string;
  nightSurchargeInr: number;
  luggageCount: number;
  luggageFeeInr: number;
  luggageFeeNote: string | null;
  finalFareInr: number;
  ruleExplanation: string;
  noSurchargeNote: string | null;
  routeGeometry: { type: 'LineString'; coordinates: Array<[number, number]> } | null;
  resolvedPoints: {
    from: { lat: number; lng: number; label: string };
    to: { lat: number; lng: number; label: string };
  } | null;
  generatedAtIso: string;
}

export interface LiveAlert {
  reportId: string;
  stationId: string;
  stationName: string;
  exit: string;
  problemType: string;
  summary: string;
  confirmations: number;
  expiresAtMs: number;
}

export interface MapLinePayload {
  id: TransitLineId;
  name: LocalizedText;
  colorVar: string;
  operator: string;
  stations: Array<StationRef & { lat: number; lng: number; facilitiesVerified: boolean }>;
}

export interface MapPayload {
  lines: MapLinePayload[];
  generatedAtIso: string;
}

export interface VoiceQueryResponse {
  reply: string;
  usedTools: Array<{ name: string; args: Record<string, unknown>; ok: boolean }>;
  schedule: MetroScheduleResponse | null;
  buses: PmpmlSearchResponse | null;
  autoFare: AutoFareResponse | null;
  doorToDoor?: DoorToDoorPlan | null;
  alerts: LiveAlert[];
  source: 'gemini' | 'deterministic';
  fallbackReason: string | null;
  generatedAtIso: string;
}

async function getJson<T>(url: string): Promise<T> {
  const { ok, status, data } = await safeFetchJson<T & { error?: string }>(url);
  if (!ok) {
    throw new Error((data as { error?: string })?.error || `Request failed (${status}).`);
  }
  return data as T;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const { ok, status, data } = await safeFetchJson<T & { error?: string }>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!ok) {
    throw new Error((data as { error?: string })?.error || `Request failed (${status}).`);
  }
  return data as T;
}

export function fetchMetroSchedule(params: {
  from: string;
  to: string;
  lang: string;
  timeIST?: string;
}): Promise<MetroScheduleResponse> {
  const qs = new URLSearchParams({ from: params.from, to: params.to, lang: params.lang });
  if (params.timeIST) qs.set('timeIST', params.timeIST);
  return getJson<MetroScheduleResponse>(`/api/metro/schedule?${qs.toString()}`);
}

export function fetchMetroMap(): Promise<MapPayload> {
  return getJson<MapPayload>('/api/metro/map');
}

export interface MapViewportBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function fetchLivePmpmlBuses(params?: {
  lat?: number;
  lng?: number;
  route?: string;
  limit?: number;
  bounds?: MapViewportBounds | null;
}): Promise<LivePmpmlResponse> {
  const qs = new URLSearchParams();
  if (typeof params?.lat === 'number' && typeof params?.lng === 'number') {
    qs.set('lat', String(params.lat));
    qs.set('lng', String(params.lng));
  }
  if (params?.bounds) {
    qs.set('south', String(params.bounds.south));
    qs.set('west', String(params.bounds.west));
    qs.set('north', String(params.bounds.north));
    qs.set('east', String(params.bounds.east));
  }
  if (params?.route) qs.set('route', params.route);
  if (params?.limit) qs.set('limit', String(params.limit));
  return getJson<LivePmpmlResponse>(`/api/pmpml/live?${qs.toString()}`);
}

export function fetchPmpmlRouteDetail(routeNumber: string): Promise<PmpmlRouteDetail> {
  return getJson<PmpmlRouteDetail>(`/api/pmpml/route/${encodeURIComponent(routeNumber)}`);
}

export function fetchPlacesAutocomplete(
  query: string,
  center?: { lat: number; lng: number } | null
): Promise<PlacesAutocompleteResponse> {
  const qs = new URLSearchParams({ q: query });
  if (center) {
    qs.set('lat', String(center.lat));
    qs.set('lng', String(center.lng));
  }
  return getJson<PlacesAutocompleteResponse>(`/api/places/autocomplete?${qs.toString()}`);
}

export function fetchPlaceDetails(
  placeId: string,
  fallbackText?: string
): Promise<{ name: string; formattedAddress: string; lat: number; lng: number }> {
  const qs = new URLSearchParams({ placeId });
  if (fallbackText) qs.set('text', fallbackText);
  return getJson<{ name: string; formattedAddress: string; lat: number; lng: number }>(
    `/api/places/details?${qs.toString()}`
  );
}

export function fetchPmpmlSearch(params: {
  station?: string;
  origin?: string;
  to?: string;
  bus?: string;
  lang: string;
}): Promise<PmpmlSearchResponse> {
  const qs = new URLSearchParams();
  if (params.station) qs.set('station', params.station);
  if (params.origin) qs.set('origin', params.origin);
  if (params.to) qs.set('to', params.to);
  if (params.bus) qs.set('bus', params.bus);
  qs.set('lang', params.lang);
  return getJson<PmpmlSearchResponse>(`/api/pmpml/search?${qs.toString()}`);
}

export function postAutoFare(body: {
  distanceKm?: number;
  fromStationId?: string;
  destinationText?: string;
  timeIST?: string;
  luggageCount?: number;
  lang: string;
}): Promise<AutoFareResponse> {
  return postJson<AutoFareResponse>('/api/fare/auto', body);
}

export function postVoiceQuery(body: {
  query: string;
  lang: string;
  fromStationId?: string;
  userCoords?: { lat: number; lng: number } | null;
  timeIST?: string;
  activeAlerts?: unknown[];
}): Promise<VoiceQueryResponse> {
  return postJson<VoiceQueryResponse>('/api/voice-query', body);
}

export function fetchAlerts(params: {
  station?: string;
  exit?: string;
  lang: string;
}): Promise<{ alerts: LiveAlert[]; ttlMinutes: number }> {
  const qs = new URLSearchParams();
  if (params.station) qs.set('station', params.station);
  if (params.exit) qs.set('exit', params.exit);
  qs.set('lang', params.lang);
  return getJson<{ alerts: LiveAlert[]; ttlMinutes: number }>(`/api/alerts?${qs.toString()}`);
}

export function currentIstHhMm(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}
