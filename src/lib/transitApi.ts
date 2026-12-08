/**
 * Typed client wrappers for the deterministic transit endpoints.
 *
 * Every response here is produced by `server/services/*` from the
 * bundled, verified JSON/GTFS snapshots or live feeds.
 */
import { safeFetchJson } from './api';
import type { DoorToDoorPlan, LatLng } from '../types/doorToDoor';
import { PUNE_PLACES_GAZETTEER, searchLocalPunePlaces } from '../data/punePlacesIndex';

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

export type PmpmlServiceCategory = 'REGULAR' | 'RING' | 'METRO_SHUTTLE' | 'RATRANI';

export interface LivePmpmlBus {
  id: string;
  routeId?: string;
  routeNumber: string;
  routeName: string;
  vehicleNumber: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  speedKmh: number;
  isAc?: boolean;
  isMetroFeeder?: boolean;
  serviceCategory?: PmpmlServiceCategory;
  firstBus?: string;
  lastBus?: string;
  frequencyText?: string;
  stopCount?: number;
  etaNextStopSec?: number;
  fareMinInr?: number;
  fareMaxInr?: number;
  nextStopName: string;
  nextStopCoords?: LatLng;
  destinationName: string;
  fixEpochSec?: number;
  rawLat?: number;
  rawLng?: number;
  projectedMeters?: number;
  isStationary?: boolean;
  serverNowMs?: number;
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
  serverNowMs?: number;
}

export interface PmpmlRouteDetail {
  routeNumber: string;
  routeName: string;
  isMetroFeeder: boolean;
  serviceCategory?: PmpmlServiceCategory;
  firstBus?: string;
  lastBus?: string;
  frequencyText?: string;
  stops: Array<{ id: string; name: string; lat: number; lng: number }>;
  polyline: LatLng[];
}

export interface PmpmlMapStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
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
  corridorPath?: Array<{ lat: number; lng: number }>;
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

export function fetchPmpmlStopsInBounds(
  bounds: MapViewportBounds,
  limit = 220
): Promise<{ stops: PmpmlMapStop[] }> {
  const qs = new URLSearchParams({
    south: bounds.south.toFixed(5),
    west: bounds.west.toFixed(5),
    north: bounds.north.toFixed(5),
    east: bounds.east.toFixed(5),
    limit: String(limit),
  });
  return getJson<{ stops: PmpmlMapStop[] }>(`/api/pmpml/stops?${qs.toString()}`);
}

let activePlacesSessionToken: unknown = null;
let activePlacesSessionUuid: string | null = null;

function getOrCreatePlacesSessionUuid(): string {
  if (!activePlacesSessionUuid) {
    activePlacesSessionUuid =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `gt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return activePlacesSessionUuid;
}

function resetPlacesSession(): void {
  activePlacesSessionToken = null;
  activePlacesSessionUuid = null;
}

export function getInstantLocalPlaceSuggestions(query: string): PlaceSuggestion[] {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  return searchLocalPunePlaces(trimmed, 8).map((item) => ({
    placeId: item.placeId,
    mainText: item.mainText,
    secondaryText: item.secondaryText,
    fullText: item.fullText,
    lat: item.lat,
    lng: item.lng,
  }));
}

function mergePlaceSuggestions(...lists: PlaceSuggestion[][]): PlaceSuggestion[] {
  const merged: PlaceSuggestion[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const item of list) {
      if (!item.mainText) continue;
      const normMain = item.mainText.toLowerCase().replace(/[^a-z0-9]/g, '');
      const normSec = (item.secondaryText || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14);
      const key = `${normMain}|${normSec}`;
      const mainOnlyKey = `m:${normMain}`;
      if (seen.has(key) || (normMain.length >= 10 && seen.has(mainOnlyKey))) continue;
      seen.add(key);
      if (normMain.length >= 10) seen.add(mainOnlyKey);
      merged.push(item);
    }
  }
  return merged.slice(0, 10);
}

export async function fetchPlacesAutocomplete(
  query: string,
  center?: { lat: number; lng: number } | null,
  onPartial?: (suggestions: PlaceSuggestion[]) => void
): Promise<PlacesAutocompleteResponse> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { suggestions: [], quotaExceeded: false };

  const localItems = getInstantLocalPlaceSuggestions(trimmed);
  if (onPartial && localItems.length > 0) {
    onPartial(localItems);
  }

  const sessionUuid = getOrCreatePlacesSessionUuid();
  const qs = new URLSearchParams({ q: trimmed, sessionToken: sessionUuid });
  if (center) {
    qs.set('lat', String(center.lat));
    qs.set('lng', String(center.lng));
  }

  // Parallel: Client-side Google Maps JS Places API (New) AutocompleteSuggestion (when loaded) + server hybrid Places/OSM
  const clientJsPlacesPromise = (async (): Promise<PlaceSuggestion[]> => {
    try {
      if (typeof google === 'undefined' || !google.maps?.importLibrary) return [];
      const placesLib = (await google.maps.importLibrary('places')) as unknown as {
        AutocompleteSessionToken?: new () => unknown;
        AutocompleteSuggestion?: {
          fetchAutocompleteSuggestions?: (req: Record<string, unknown>) => Promise<{
            suggestions?: Array<{
              placePrediction?: {
                placeId?: string;
                text?: { text?: string };
                mainText?: { text?: string };
                secondaryText?: { text?: string };
              };
            }>;
          }>;
        };
      };
      if (!placesLib?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) return [];
      if (!activePlacesSessionToken && placesLib.AutocompleteSessionToken) {
        activePlacesSessionToken = new placesLib.AutocompleteSessionToken();
      }
      const biasCenter =
        center && Number.isFinite(center.lat) && Number.isFinite(center.lng)
          ? { lat: center.lat, lng: center.lng }
          : { lat: 18.528, lng: 73.856 };

      const resp = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        includedRegionCodes: ['in'],
        locationBias: {
          west: 73.55,
          south: 18.28,
          east: 74.22,
          north: 18.85,
        },
        origin: biasCenter,
        sessionToken: activePlacesSessionToken || undefined,
      });

      const items: PlaceSuggestion[] = [];
      for (const s of resp.suggestions ?? []) {
        const p = s.placePrediction;
        if (!p?.placeId) continue;
        const mainText = p.mainText?.text || p.text?.text || trimmed;
        const secondaryText = p.secondaryText?.text || '';
        const fullText = p.text?.text || `${mainText}${secondaryText ? `, ${secondaryText}` : ''}`;
        items.push({
          placeId: p.placeId,
          mainText,
          secondaryText,
          fullText,
        });
      }
      if (onPartial && items.length > 0) {
        onPartial(mergePlaceSuggestions(localItems, items));
      }
      return items;
    } catch {
      return [];
    }
  })();

  const serverPromise = getJson<PlacesAutocompleteResponse>(
    `/api/places/autocomplete?${qs.toString()}`
  ).catch(() => ({ suggestions: [] as PlaceSuggestion[], quotaExceeded: false }));

  const [jsItems, serverRes] = await Promise.all([clientJsPlacesPromise, serverPromise]);

  const merged = mergePlaceSuggestions(localItems, jsItems, serverRes.suggestions ?? []);
  return {
    suggestions: merged,
    quotaExceeded: serverRes.quotaExceeded,
  };
}

export async function fetchPlaceDetails(
  placeId: string,
  fallbackText?: string
): Promise<{ name: string; formattedAddress: string; lat: number; lng: number }> {
  if (placeId && placeId.startsWith('local-pune:')) {
    const localId = placeId.slice('local-pune:'.length);
    const match = PUNE_PLACES_GAZETTEER.find((p) => p.id === localId);
    if (match) {
      return {
        name: match.mainText,
        formattedAddress: `${match.mainText}, ${match.secondaryText}`,
        lat: match.lat,
        lng: match.lng,
      };
    }
  }
  // Prefer client-side Places API (New) Place.fetchFields when loaded (bundles cleanly with sessionToken)
  if (
    placeId &&
    !placeId.startsWith('photon:') &&
    !placeId.startsWith('local-pune:') &&
    typeof google !== 'undefined' &&
    google.maps?.importLibrary
  ) {
    try {
      const placesLib = (await google.maps.importLibrary('places')) as unknown as {
        Place?: new (opts: { id: string }) => {
          displayName?: string;
          formattedAddress?: string;
          location?: { lat: () => number; lng: () => number };
          fetchFields: (opts: { fields: string[] }) => Promise<void>;
        };
      };
      if (placesLib?.Place) {
        const place = new placesLib.Place({ id: placeId });
        await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
        const lat = place.location?.lat();
        const lng = place.location?.lng();
        if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
          resetPlacesSession();
          return {
            name: place.displayName || fallbackText || 'Selected Pune Location',
            formattedAddress: place.formattedAddress || fallbackText || 'Pune, Maharashtra',
            lat,
            lng,
          };
        }
      }
    } catch {
      // Fall through to server details proxy
    }
  }

  resetPlacesSession();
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
