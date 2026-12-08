import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import type { User } from 'firebase/auth';
import {
  subscribeToAuth,
  subscribeToLiveReports,
  subscribeToOfficialReplies,
  subscribeToSavedRoutes,
  signInWithGoogle,
  signOutUser,
  createFirestoreReport,
  confirmFirestoreReport,
  saveUserRoute,
  deleteUserRoute,
  lookupOfficialAllowlist,
  registerFcmPushAndSaveSubscription,
  subscribeForegroundPush,
  LiveReport,
  OfficialReplyItem,
  SavedRouteItem,
  OfficialAllowlistEntry,
  ProblemType,
} from '../lib/firebase';
import { TRANSLATIONS, Lang, I18nStrings } from '../data/i18n';
import { safeFetchJson } from '../lib/api';
import { getOrCreateDeviceId } from '../lib/deviceId';
import {
  fetchLivePmpmlBuses,
  fetchPmpmlRouteDetail,
  type LivePmpmlBus,
  type LivePmpmlResponse,
  type MapViewportBounds,
  type PmpmlRouteDetail,
} from '../lib/transitApi';
import type { DoorToDoorPlan, TopRouteMode } from '../types/doorToDoor';

export interface LiveTrainVehicleItem {
  id: string;
  lineId: 'pink' | 'purple' | 'aqua';
  lineLabel?: string;
  direction: 'forward' | 'reverse';
  directionLabel: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  fromStationId: string;
  fromStationName: string;
  nextStationId: string;
  nextStationName: string;
  etaMinutes: number;
  distanceToNextKm?: number;
  distanceTraveledKm?: number;
  remainingRouteKm?: number;
  totalRouteKm?: number;
  speedKmh: number;
  status: 'IN_TRANSIT_TO' | 'STOPPED_AT';
  source: 'gtfs-rt' | 'timetable-projected';
  updatedAtIso: string;
}

export type MapFilterCategory = 'all' | 'autos' | 'bus' | 'lifts' | 'live-buses';

export interface UserGeoLocation {
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number | null;
}

export type GeoStatus = 'idle' | 'locating' | 'active' | 'denied' | 'unavailable';
export type TextScale = 'sm' | 'md' | 'lg';
export type MapTypeOption = 'roadmap' | 'satellite' | 'hybrid';

export type AppView =
  | 'home'
  | 'map'
  | 'trips'
  | 'helpers'
  | 'plan'
  | 'plan-result'
  | 'trip-arrived'
  | 'guide'
  | 'report'
  | 'report-thanks'
  | 'complaint'
  | 'desk-login'
  | 'desk'
  | 'desk-exit'
  | 'desk-replies'
  | 'team'
  | 'privacy'
  | 'about'
  | 'settings'
  | 'onboarding-lang'
  | 'not-found';

export interface AssistantAction {
  type:
    | 'NAVIGATE'
    | 'OPEN_CAMERA'
    | 'PLAN_ROUTE'
    | 'FOCUS_STATION'
    | 'SET_MAP_VIEW'
    | 'FILTER_MAP'
    | 'PREFILL_REPORT'
    | 'OPEN_COMPLAINT'
    | 'TOGGLE_MODE'
    | 'END_TRIP';
  view?: AppView;
  cameraMode?: 'sign' | 'ticket' | 'notice';
  from?: string;
  to?: string;
  stationId?: string;
  setAsTarget?: boolean;
  mapType?: MapTypeOption;
  closeView?: boolean;
  mapFilter?: MapFilterCategory;
  streetLabel?: string;
  lat?: number;
  lng?: number;
  problemType?: ProblemType;
  exit?: string;
  note?: string;
  autoSubmit?: boolean;
  lang?: Lang;
}

export interface StationSummary {
  id: string;
  code: string;
  lineId?: string;
  lines?: string[];
  name: { en: string; mr: string; hi: string };
  status: 'OPEN' | 'CLOSED';
  redirectStationId?: string;
  note?: string;
  lat: number;
  lng: number;
  frequencyEstimate: string;
  lastTrainTowardsDistrictCourt: string;
  lastTrainTowardsMaan: string;
  feederBusLastTime: string;
  exits: string[];
  lifts: string[];
  singleStaircaseWarning: boolean;
  interchange: string[];
  interchangeNote?: string;
  feederBuses: Array<{ route: string; to: string; frequency: string; lastBus: string }>;
  seniorNote: string;
}

export interface WeeklyHotspotItem {
  station: string;
  stationId: string;
  exit: string;
  issue: ProblemType;
  peakWindow: string;
  count: number;
  agency: string;
}

export interface DemandSignalItem {
  stationId: string;
  stationName: string;
  hourBucket: string;
  queryCount: number;
  highDemand: boolean;
  updatedAtMs: number;
  seeded?: boolean;
}

export interface SavedDailyTrip {
  id?: string;
  label?: string;
  query: string;
  originStationId: string;
  originName: string;
  originCoords?: { lat: number; lng: number };
  useLiveGpsOrigin?: boolean;
  destinationStationId: string;
  destinationName: string;
  destinationCoords?: { lat: number; lng: number };
  recommendedExit: string;
  busHint?: string;
  autoFareInr?: number;
  savedAtMs: number;
}

export interface LastPlannedTrip {
  originName: string;
  destinationName: string;
  query: string;
  destinationStationId?: string;
  estimatedMinutes?: number | null;
  estimatedFareInr?: number | null;
  plannedAtMs: number;
}

export interface TripPlanResponsePayload {
  spoken_summary: string;
  origin_station: { id: string; name: string; status: string; warning?: string | null };
  destination_station: {
    id: string;
    name: string;
    recommended_exit: string;
    lift_available: boolean;
  };
  train_estimate: string;
  last_train_time: string;
  last_mile_options: Array<{ mode: string; details: string; recommended?: boolean }>;
  fair_fare: {
    distance_km: number;
    estimated_inr: number;
    base_fare_inr: number;
    night_surcharge_inr: number;
    is_after_midnight: boolean;
    rule_note: string;
  };
  live_warnings: string[];
  lift_guidance?: string | null;
  interchange_note?: string | null;
}

export interface LatestTripResultState {
  query: string;
  replyText: string;
  plan: TripPlanResponsePayload | null;
  structuredPlan: DoorToDoorPlan | null;
  preferredTopMode?: TopRouteMode;
  preferredDirectBusTab?: 'direct' | 'switch';
  preferredFirstMile?: 'bus' | 'switch_bus' | 'auto';
  preferredLastMile?: 'walk' | 'bus' | 'switch_bus' | 'auto';
  selectedDirectBusIndex?: number;
  selectedJourneyIndex?: number;
  updatedAtMs: number;
}

export interface ComplaintTarget {
  stationId?: string;
  station: string;
  exit: string;
  problemType: ProblemType;
  count: number;
  timeWindow?: string;
  summary?: string;
}

export interface CameraIntent {
  mode: 'sign' | 'ticket' | 'notice';
  ts: number;
}

export interface PrefillReportIntent {
  stationId?: string;
  problemType?: ProblemType;
  exit?: string;
  note?: string;
  autoSubmit?: boolean;
  ts: number;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export interface MetroAiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestampMs: number;
  routeSummary?: string;
}

const DAILY_TRIP_STORAGE_KEY = 'ghartak_my_trip_v1';
const LAST_PLANNED_TRIP_STORAGE_KEY = 'ghartak_last_planned_trip_v1';
const RECENT_TRIPS_STORAGE_KEY = 'ghartak_recent_trips_v1';
const SAVED_TRIPS_LIST_KEY = 'ghartak_saved_trips';
const ONBOARDED_STORAGE_KEY = 'ghartak_onboarded_v2';
const LANG_STORAGE_KEY = 'ghartak_lang_v1';
const HELPER_COUNT_STORAGE_KEY = 'ghartak_helper_count_v1';
const MY_REPORTS_STORAGE_KEY = 'ghartak_my_reports_v1';
const TRIP_ENDED_DISMISSED_KEY = 'ghartak_trip_ended_v1';
const DEMO_OFFICIAL_STORAGE_KEY = 'ghartak_demo_official_v1';
const PUSH_PREF_STORAGE_KEY = 'ghartak_push_enabled_v1';
const METRO_AI_SESSION_HISTORY_KEY = 'ghartak_metro_ai_session_history_v1';
const MANUAL_ORIGIN_STORAGE_KEY = 'ghartak_manual_origin_v1';
const ACTIVE_TRIP_STORAGE_KEY = 'ghartak_active_trip_v1';
const DPDP_CONSENT_STORAGE_KEY = 'ghartak_dpdp_consent_v1';
const ACTIVE_TRIP_MAX_AGE_MS = 4 * 60 * 60 * 1000;
const TEAM_ADMIN_EMAIL = 'aniketkolse07@gmail.com';

export interface DpdpConsentPreferences {
  version: string;
  gpsLocation: boolean;
  cameraVoiceAi: boolean;
  localHistory: boolean;
  crowdReports: boolean;
  updatedAtIso: string;
}

const DEFAULT_DPDP_CONSENT: DpdpConsentPreferences = {
  version: 'DPDP-2025-v1',
  gpsLocation: true,
  cameraVoiceAi: true,
  localHistory: true,
  crowdReports: true,
  updatedAtIso: new Date(0).toISOString(),
};

function loadDpdpConsent(): DpdpConsentPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_DPDP_CONSENT, updatedAtIso: new Date().toISOString() };
  }
  try {
    const raw = window.localStorage.getItem(DPDP_CONSENT_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_DPDP_CONSENT, updatedAtIso: new Date().toISOString() };
    }
    const parsed = JSON.parse(raw) as Partial<DpdpConsentPreferences>;
    return {
      version: typeof parsed.version === 'string' ? parsed.version : 'DPDP-2025-v1',
      gpsLocation: typeof parsed.gpsLocation === 'boolean' ? parsed.gpsLocation : true,
      cameraVoiceAi: typeof parsed.cameraVoiceAi === 'boolean' ? parsed.cameraVoiceAi : true,
      localHistory: typeof parsed.localHistory === 'boolean' ? parsed.localHistory : true,
      crowdReports: typeof parsed.crowdReports === 'boolean' ? parsed.crowdReports : true,
      updatedAtIso:
        typeof parsed.updatedAtIso === 'string' && parsed.updatedAtIso
          ? parsed.updatedAtIso
          : new Date().toISOString(),
    };
  } catch {
    return { ...DEFAULT_DPDP_CONSENT, updatedAtIso: new Date().toISOString() };
  }
}

export interface PersistedActiveTripSnapshot {
  version: 1;
  plan: DoorToDoorPlan;
  latestTripResult: LatestTripResultState | null;
  startedAtMs: number;
  savedAtMs: number;
}

function loadPersistedActiveTrip(): PersistedActiveTripSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_TRIP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedActiveTripSnapshot>;
    const startedAtMs = parsed.startedAtMs;
    const plan = parsed.plan;
    if (
      parsed.version !== 1 ||
      !plan ||
      plan.status !== 'ok' ||
      typeof startedAtMs !== 'number' ||
      !Number.isFinite(startedAtMs) ||
      Date.now() - startedAtMs > ACTIVE_TRIP_MAX_AGE_MS
    ) {
      window.localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
      return null;
    }
    return {
      version: 1,
      plan,
      latestTripResult: parsed.latestTripResult ?? null,
      startedAtMs,
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : startedAtMs,
    };
  } catch {
    try {
      window.localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
    } catch {
      // Ignore storage access failures.
    }
    return null;
  }
}

function loadSavedManualOrigin(): { text: string; coords: { lat: number; lng: number } | null } {
  if (typeof window === 'undefined') return { text: '', coords: null };
  try {
    const raw = window.localStorage.getItem(MANUAL_ORIGIN_STORAGE_KEY);
    if (!raw) return { text: '', coords: null };
    const parsed = JSON.parse(raw) as {
      text?: string;
      coords?: { lat?: number; lng?: number } | null;
    };
    const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    const coords =
      parsed.coords &&
      Number.isFinite(parsed.coords.lat) &&
      Number.isFinite(parsed.coords.lng)
        ? { lat: Number(parsed.coords.lat), lng: Number(parsed.coords.lng) }
        : null;
    return { text, coords };
  } catch {
    return { text: '', coords: null };
  }
}

function loadMetroAiSessionHistory(): MetroAiChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(METRO_AI_SESSION_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is MetroAiChatMessage =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.text === 'string'
      )
      .slice(-30);
  } catch {
    return [];
  }
}

function loadInitialLang(): Lang {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'mr' || saved === 'hi' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  return 'en';
}

function loadInitialOnboarded(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return true;
    return window.localStorage.getItem(ONBOARDED_STORAGE_KEY) === 'true';
  } catch {
    return true;
  }
}

function loadHelperCount(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(HELPER_COUNT_STORAGE_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function loadMyReportsList(): LiveReport[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MY_REPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is LiveReport => {
        const r = item as Partial<LiveReport> | null;
        return Boolean(
          r && typeof r.id === 'string' && typeof r.stationName === 'string' && typeof r.createdAtMs === 'number'
        );
      })
      .slice(0, 20);
  } catch {
    return [];
  }
}

function loadTripEndedDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(TRIP_ENDED_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadDemoOfficial(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DEMO_OFFICIAL_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function isNonPuneStaleNashik(text?: string | null): boolean {
  if (!text) return false;
  return /\bnashik\b/i.test(text) && !/nashik\s*phata/i.test(text);
}

function loadLastPlannedTrip(): LastPlannedTrip | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_PLANNED_TRIP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastPlannedTrip>;
    if (!parsed.destinationName || !parsed.query) return null;
    if (
      isNonPuneStaleNashik(parsed.originName) ||
      isNonPuneStaleNashik(parsed.destinationName) ||
      isNonPuneStaleNashik(parsed.query)
    ) {
      window.localStorage.removeItem(LAST_PLANNED_TRIP_STORAGE_KEY);
      return null;
    }
    return {
      originName: (parsed.originName || 'Pune').trim(),
      destinationName: parsed.destinationName.trim(),
      query: parsed.query.trim(),
      destinationStationId: parsed.destinationStationId,
      estimatedMinutes:
        typeof parsed.estimatedMinutes === 'number' ? parsed.estimatedMinutes : null,
      estimatedFareInr:
        typeof parsed.estimatedFareInr === 'number' ? parsed.estimatedFareInr : null,
      plannedAtMs: typeof parsed.plannedAtMs === 'number' ? parsed.plannedAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

function loadRecentTripsList(): LastPlannedTrip[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_TRIPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const trips: LastPlannedTrip[] = [];
      for (const item of parsed) {
        const p = item as Partial<LastPlannedTrip> | null;
        if (!p || !p.destinationName || !p.query) continue;
        if (
          isNonPuneStaleNashik(p.originName) ||
          isNonPuneStaleNashik(p.destinationName) ||
          isNonPuneStaleNashik(p.query)
        ) {
          continue;
        }
        trips.push({
          originName: (p.originName || 'Pune').trim(),
          destinationName: String(p.destinationName).trim(),
          query: String(p.query).trim(),
          destinationStationId: p.destinationStationId,
          estimatedMinutes:
            typeof p.estimatedMinutes === 'number' ? p.estimatedMinutes : null,
          estimatedFareInr:
            typeof p.estimatedFareInr === 'number' ? p.estimatedFareInr : null,
          plannedAtMs: typeof p.plannedAtMs === 'number' ? p.plannedAtMs : Date.now(),
        });
        if (trips.length >= 5) break;
      }
      return trips;
    }
  } catch {
    return [];
  }
  // Migration: seed recents from the single last-planned trip
  const last = loadLastPlannedTrip();
  return last ? [last] : [];
}

function loadSavedDailyTrip(): SavedDailyTrip | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DAILY_TRIP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDailyTrip>;
    if (!parsed.destinationStationId || !parsed.destinationName || !parsed.query) {
      return null;
    }
    if (
      isNonPuneStaleNashik(parsed.originName) ||
      isNonPuneStaleNashik(parsed.destinationName) ||
      isNonPuneStaleNashik(parsed.query)
    ) {
      window.localStorage.removeItem(DAILY_TRIP_STORAGE_KEY);
      return null;
    }
    return {
      id: parsed.id || `trip-${parsed.savedAtMs || Date.now()}`,
      label: parsed.label || parsed.destinationName,
      query: parsed.query,
      originStationId: parsed.originStationId || '',
      originName: parsed.originName || '',
      destinationStationId: parsed.destinationStationId,
      destinationName: parsed.destinationName,
      recommendedExit: parsed.recommendedExit || 'Exit 1',
      busHint: parsed.busHint,
      autoFareInr: parsed.autoFareInr,
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

function loadSavedTripsList(): SavedDailyTrip[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_TRIPS_LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedDailyTrip[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function pathToAppView(pathname: string): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/home') return 'home';
  if (clean === '/onboarding/language') return 'onboarding-lang';
  if (clean === '/onboarding/extra-help') return 'home';
  if (clean === '/map') return 'map';
  if (clean === '/trips') return 'trips';
  if (clean === '/helpers') return 'helpers';
  if (clean === '/plan') return 'plan';
  if (clean === '/plan/result') return 'plan-result';
  if (clean === '/trip/arrived') return 'trip-arrived';
  if (clean === '/guide') return 'guide';
  if (clean === '/report') return 'report';
  if (clean === '/report/thanks') return 'report-thanks';
  if (clean === '/complaint') return 'complaint';
  if (clean === '/night' || clean === '/extra-help') return 'home';
  if (clean === '/desk/login') return 'desk-login';
  if (clean === '/desk/replies') return 'desk-replies';
  if (clean.startsWith('/desk/exits/')) return 'desk-exit';
  if (clean === '/desk' || clean === '/desk/feeders' || clean === '/desk/lifts') return 'desk';
  if (clean === '/team') return 'team';
  if (clean === '/privacy') return 'privacy';
  if (clean === '/about') return 'about';
  if (clean === '/settings') return 'settings';
  return 'not-found';
}

export function appViewToPath(view: AppView): string {
  switch (view) {
    case 'onboarding-lang':
      return '/onboarding/language';
    case 'map':
      return '/map';
    case 'trips':
      return '/trips';
    case 'helpers':
      return '/helpers';
    case 'plan':
      return '/plan';
    case 'plan-result':
      return '/plan/result';
    case 'trip-arrived':
      return '/trip/arrived';
    case 'guide':
      return '/guide';
    case 'report':
      return '/report';
    case 'report-thanks':
      return '/report/thanks';
    case 'complaint':
      return '/complaint';
    case 'desk-login':
      return '/desk/login';
    case 'desk':
      return '/desk';
    case 'desk-exit':
      return '/desk/exits/hinjawadi-ph1-exit-2';
    case 'desk-replies':
      return '/desk/replies';
    case 'team':
      return '/team';
    case 'privacy':
      return '/privacy';
    case 'about':
      return '/about';
    case 'settings':
      return '/settings';
    case 'home':
    default:
      return '/';
  }
}

interface AppContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: I18nStrings;
  onboarded: boolean;
  completeOnboarding: () => void;
  routePath: string;
  navigate: (path: string) => void;
  goBack: (fallbackPath?: string) => void;
  canGoBack: boolean;
  textScale: TextScale;
  setTextScale: (scale: TextScale) => void;
  activeView: AppView;
  setActiveView: (view: AppView) => void;
  civicModalOpen: boolean;
  setCivicModalOpen: (open: boolean) => void;
  complaintTarget: ComplaintTarget | null;
  openComplaintDrafter: (target: ComplaintTarget) => void;
  closeComplaintDrafter: () => void;
  globalToast: string | null;
  showToast: (msg: string) => void;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  demoOfficialSignedIn: boolean;
  setDemoOfficialSignedIn: (val: boolean) => void;
  isTeamAdmin: boolean;
  isOfficialUser: boolean;
  handleSignIn: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  stations: StationSummary[];
  weeklyHotspots: WeeklyHotspotItem[];
  stationsLoading: boolean;
  liveReports: LiveReport[];
  reportsLoading: boolean;
  reportsError: string | null;
  refreshReports: () => Promise<void>;
  addLiveReport: (report: LiveReport, persistToFirestore?: boolean) => Promise<void>;
  confirmReport: (report: LiveReport) => Promise<void>;
  resolveReport: (report: LiveReport) => Promise<void>;
  lastSubmittedReport: LiveReport | null;
  setLastSubmittedReport: (rep: LiveReport | null) => void;
  officialReplies: OfficialReplyItem[];
  refreshOfficialReplies: () => Promise<void>;
  demandSignals: DemandSignalItem[];
  setDemandSignals: React.Dispatch<React.SetStateAction<DemandSignalItem[]>>;
  savedDailyTrip: SavedDailyTrip | null;
  saveDailyTrip: (trip: SavedDailyTrip) => void;
  clearDailyTrip: () => void;
  lastPlannedTrip: LastPlannedTrip | null;
  clearLastPlannedTrip: () => void;
  recentTripsList: LastPlannedTrip[];
  removeRecentTrip: (trip: LastPlannedTrip) => void;
  tripEndedDismissed: boolean;
  dismissLastPlannedTrip: () => void;
  savedTripsList: SavedDailyTrip[];
  addSavedTripToList: (trip: SavedDailyTrip) => void;
  removeSavedTripFromList: (id: string) => void;
  savedRoutes: SavedRouteItem[];
  saveRoute: (input: {
    label: string;
    query: string;
    originStationId?: string;
    destinationStationId?: string;
  }) => Promise<void>;
  removeSavedRoute: (routeId: string) => Promise<void>;
  prefillPlanQuery: string;
  setPrefillPlanQuery: (q: string) => void;
  manualOriginText: string;
  setManualOriginText: (text: string) => void;
  manualOriginCoords: { lat: number; lng: number } | null;
  setManualOriginCoords: (coords: { lat: number; lng: number } | null) => void;
  latestTripResult: LatestTripResultState | null;
  setLatestTripResult: (res: LatestTripResultState | null) => void;
  selectedStationId: string;
  setSelectedStationId: (id: string) => void;
  targetStationId: string;
  setTargetStationId: (id: string) => void;
  mapTypeId: MapTypeOption;
  setMapTypeId: (type: MapTypeOption) => void;
  closeView: boolean;
  setCloseView: (val: boolean) => void;
  cameraIntent: CameraIntent | null;
  clearCameraIntent: () => void;
  prefillReport: PrefillReportIntent | null;
  clearPrefillReport: () => void;
  helperActionsCount: number;
  helperPoints: number;
  incrementHelperActions: () => void;
  myReportsList: LiveReport[];
  userLocation: UserGeoLocation | null;
  geoStatus: GeoStatus;
  requestLocation: () => void;
  nearestStation: StationSummary | null;
  nearestDistanceKm: number | null;
  nearestStreet: string | null;
  liveTrains: LiveTrainVehicleItem[];
  liveTrainsSource: 'gtfs-rt' | 'timetable-projected';
  liveTrainsServiceActive: boolean;
  previewTrainsMode: boolean;
  setPreviewTrainsMode: (val: boolean) => void;
  livePmpmlBuses: LivePmpmlBus[];
  livePmpmlSource: 'reclaim_live' | 'gtfs_schedule_realtime';
  livePmpmlLoading: boolean;
  busClockOffsetMs: number;
  selectedLiveBus: LivePmpmlBus | null;
  setSelectedLiveBus: (bus: LivePmpmlBus | null) => void;
  selectedBusRoute: PmpmlRouteDetail | null;
  setSelectedBusRoute: (route: PmpmlRouteDetail | null) => void;
  refreshLiveBuses: (opts?: {
    lat?: number;
    lng?: number;
    route?: string;
    bounds?: MapViewportBounds | null;
    limit?: number;
  }) => Promise<void>;
  selectBusForRouteTrace: (bus: LivePmpmlBus | null) => Promise<void>;
  mapsQuotaExceeded: boolean;
  mapFilter: MapFilterCategory;
  setMapFilter: (filter: MapFilterCategory) => void;
  focusedStreetPoint: { lat: number; lng: number; label: string } | null;
  setFocusedStreetPoint: (pt: { lat: number; lng: number; label: string } | null) => void;
  metroAiOpen: boolean;
  setMetroAiOpen: (open: boolean) => void;
  metroAiMinimized: boolean;
  setMetroAiMinimized: (minimized: boolean) => void;
  metroAiLiveActive: boolean;
  setMetroAiLiveActive: (active: boolean) => void;
  metroAiSpeaking: boolean;
  setMetroAiSpeaking: (speaking: boolean) => void;
  metroAiThinking: boolean;
  setMetroAiThinking: (thinking: boolean) => void;
  metroAiCaption: string;
  setMetroAiCaption: (caption: string) => void;
  metroAiUserTranscript: string;
  setMetroAiUserTranscript: (text: string) => void;
  metroAiHistory: MetroAiChatMessage[];
  appendMetroAiMessage: (role: 'user' | 'assistant', text: string, routeSummary?: string) => void;
  clearMetroAiHistory: () => void;
  metroAiAutoStartMode: 'plan' | 'guide' | null;
  consumeMetroAiAutoStart: () => 'plan' | 'guide' | null;
  openMetroAiSession: (opts?: { autoMic?: boolean; mode?: 'plan' | 'guide'; minimized?: boolean }) => void;
  registerLiveVisionSender: (
    sender: ((base64Jpeg: string, cueText?: string) => boolean) | null
  ) => void;
  sendLiveVisionFrame: (base64Jpeg: string, cueText?: string) => boolean;
  pushEnabled: boolean;
  enablePushNotifications: () => Promise<void>;
  unreadReplyAlert: OfficialReplyItem | null;
  dismissReplyAlert: () => void;
  officialAllowlistEntry: OfficialAllowlistEntry | null;
  activeDoorToDoorPlan: DoorToDoorPlan | null;
  setActiveDoorToDoorPlan: (plan: DoorToDoorPlan | null) => void;
  isTripNavigating: boolean;
  setIsTripNavigating: (val: boolean) => void;
  activeTripStartedAtMs: number | null;
  startActiveTrip: () => void;
  dispatchAppActions: (actions: AssistantAction[]) => void;
  applyVoicePlanPayload: (payload: {
    plan: TripPlanResponsePayload;
    structuredPlan: DoorToDoorPlan;
    replyText: string;
    query?: string;
  }) => void;
  endActiveTrip: () => void;
  dpdpConsent: DpdpConsentPreferences;
  updateDpdpConsent: (patch: Partial<Omit<DpdpConsentPreferences, 'version' | 'updatedAtIso'>>) => void;
  exportLocalAppData: () => Record<string, unknown>;
  clearAllLocalAppData: () => number;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => loadInitialLang());
  const [onboarded, setOnboarded] = useState<boolean>(() => loadInitialOnboarded());
  const [routePath, setRoutePath] = useState<string>(() => {
    if (typeof window === 'undefined') return '/';
    const pathname = window.location.pathname || '/';
    if (pathname === '/onboarding/extra-help' || pathname === '/night' || pathname === '/extra-help') {
      return loadInitialOnboarded() ? '/' : '/onboarding/language';
    }
    if (pathname === '/' && !loadInitialOnboarded()) {
      return '/onboarding/language';
    }
    return pathname;
  });

  const [textScale, setTextScale] = useState<TextScale>('sm');
  const [civicModalOpen, setCivicModalOpen] = useState<boolean>(false);
  const [complaintTarget, setComplaintTarget] = useState<ComplaintTarget | null>(null);
  const [globalToast, setGlobalToast] = useState<string | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [demoOfficialSignedIn, setDemoOfficialState] = useState<boolean>(() => loadDemoOfficial());

  const [stations, setStations] = useState<StationSummary[]>([]);
  const [weeklyHotspots, setWeeklyHotspots] = useState<WeeklyHotspotItem[]>([]);
  const [stationsLoading, setStationsLoading] = useState<boolean>(true);

  const [firestoreReports, setFirestoreReports] = useState<LiveReport[]>([]);
  const [sessionReports, setSessionReports] = useState<LiveReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState<boolean>(true);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [demandSignals, setDemandSignals] = useState<DemandSignalItem[]>([]);
  const [firestoreReplies, setFirestoreReplies] = useState<OfficialReplyItem[]>([]);
  const [serverReplies, setServerReplies] = useState<OfficialReplyItem[]>([]);

  const [savedDailyTrip, setSavedDailyTrip] = useState<SavedDailyTrip | null>(() =>
    loadSavedDailyTrip()
  );
  const [lastPlannedTrip, setLastPlannedTrip] = useState<LastPlannedTrip | null>(
    () => loadRecentTripsList()[0] ?? loadLastPlannedTrip()
  );
  const [recentTripsList, setRecentTripsList] = useState<LastPlannedTrip[]>(() =>
    loadRecentTripsList()
  );
  const [tripEndedDismissed, setTripEndedDismissed] = useState<boolean>(() =>
    loadTripEndedDismissed()
  );
  const [savedTripsList, setSavedTripsList] = useState<SavedDailyTrip[]>(() => loadSavedTripsList());

  const [savedRoutes, setSavedRoutes] = useState<SavedRouteItem[]>([]);
  const [prefillPlanQuery, setPrefillPlanQuery] = useState<string>('');
  const [manualOriginText, setManualOriginTextState] = useState<string>(
    () => loadSavedManualOrigin().text
  );
  const [manualOriginCoords, setManualOriginCoordsState] = useState<{
    lat: number;
    lng: number;
  } | null>(() => loadSavedManualOrigin().coords);

  const [dpdpConsent, setDpdpConsent] = useState<DpdpConsentPreferences>(() => loadDpdpConsent());
  const dpdpConsentRef = useRef<DpdpConsentPreferences>(dpdpConsent);
  dpdpConsentRef.current = dpdpConsent;

  const persistManualOrigin = useCallback(
    (text: string, coords: { lat: number; lng: number } | null) => {
      try {
        if ((!text && !coords) || !dpdpConsentRef.current.localHistory) {
          window.localStorage.removeItem(MANUAL_ORIGIN_STORAGE_KEY);
        } else {
          window.localStorage.setItem(MANUAL_ORIGIN_STORAGE_KEY, JSON.stringify({ text, coords }));
        }
      } catch {
        // ignore storage limits
      }
    },
    []
  );

  const manualOriginRef = useRef<{ text: string; coords: { lat: number; lng: number } | null }>({
    text: manualOriginText,
    coords: manualOriginCoords,
  });
  manualOriginRef.current = { text: manualOriginText, coords: manualOriginCoords };

  const setManualOriginText = useCallback(
    (text: string) => {
      const clean = text.trim();
      setManualOriginTextState(clean);
      persistManualOrigin(clean, clean ? manualOriginRef.current.coords : null);
    },
    [persistManualOrigin]
  );

  const setManualOriginCoords = useCallback(
    (coords: { lat: number; lng: number } | null) => {
      setManualOriginCoordsState(coords);
      persistManualOrigin(manualOriginRef.current.text, coords);
    },
    [persistManualOrigin]
  );
  const [initialActiveTrip] = useState<PersistedActiveTripSnapshot | null>(() =>
    loadPersistedActiveTrip()
  );
  const [latestTripResult, setLatestTripResult] = useState<LatestTripResultState | null>(
    () => initialActiveTrip?.latestTripResult ?? null
  );
  const [lastSubmittedReport, setLastSubmittedReport] = useState<LiveReport | null>(null);

  const [selectedStationId, setSelectedStationId] = useState<string>('hinjawadi-ph1');
  const [targetStationId, setTargetStationId] = useState<string>('hinjawadi-ph1');
  const [mapTypeId, setMapTypeId] = useState<MapTypeOption>('roadmap');
  const [closeView, setCloseView] = useState<boolean>(false);
  const [cameraIntent, setCameraIntent] = useState<CameraIntent | null>(null);
  const [prefillReport, setPrefillReport] = useState<PrefillReportIntent | null>(null);
  const [helperActionsCount, setHelperActionsCount] = useState<number>(() => loadHelperCount());
  const [myReportsList, setMyReportsList] = useState<LiveReport[]>(() => loadMyReportsList());
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [userLocation, setUserLocation] = useState<UserGeoLocation | null>(null);
  const [geoStatus, setGeoStatus] = useState<GeoStatus>('idle');
  const [nearestStreet, setNearestStreet] = useState<string | null>(null);
  const [liveTrains, setLiveTrains] = useState<LiveTrainVehicleItem[]>([]);
  const [liveTrainsSource, setLiveTrainsSource] = useState<'gtfs-rt' | 'timetable-projected'>(
    'timetable-projected'
  );
  const [liveTrainsServiceActive, setLiveTrainsServiceActive] = useState<boolean>(true);
  const [previewTrainsMode, setPreviewTrainsMode] = useState<boolean>(false);
  const previewTrainsRef = useRef<boolean>(false);
  previewTrainsRef.current = previewTrainsMode;
  const [livePmpmlBuses, setLivePmpmlBuses] = useState<LivePmpmlBus[]>([]);
  const [livePmpmlSource, setLivePmpmlSource] = useState<'reclaim_live' | 'gtfs_schedule_realtime'>(
    'gtfs_schedule_realtime'
  );
  const [livePmpmlLoading, setLivePmpmlLoading] = useState<boolean>(false);
  const [busClockOffsetMs, setBusClockOffsetMs] = useState<number>(0);
  const [selectedLiveBus, setSelectedLiveBus] = useState<LivePmpmlBus | null>(null);
  const [selectedBusRoute, setSelectedBusRoute] = useState<PmpmlRouteDetail | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);

  const [mapFilter, setMapFilter] = useState<MapFilterCategory>('all');
  const [focusedStreetPoint, setFocusedStreetPoint] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [metroAiOpen, setMetroAiOpen] = useState<boolean>(false);
  const [metroAiMinimized, setMetroAiMinimized] = useState<boolean>(false);
  const [metroAiLiveActive, setMetroAiLiveActive] = useState<boolean>(false);
  const [metroAiSpeaking, setMetroAiSpeaking] = useState<boolean>(false);
  const [metroAiThinking, setMetroAiThinking] = useState<boolean>(false);
  const [metroAiCaption, setMetroAiCaption] = useState<string>('');
  const [metroAiUserTranscript, setMetroAiUserTranscript] = useState<string>('');
  const [metroAiHistory, setMetroAiHistory] = useState<MetroAiChatMessage[]>(() =>
    loadMetroAiSessionHistory()
  );
  const [metroAiAutoStartMode, setMetroAiAutoStartMode] = useState<'plan' | 'guide' | null>(null);
  const metroAiAutoStartRef = useRef<'plan' | 'guide' | null>(null);
  const bestGeoLockRef = useRef<{
    lat: number;
    lng: number;
    accuracy: number;
    heading?: number | null;
    ts: number;
  } | null>(null);
  const reverseGeocodeSeqRef = useRef<number>(0);

  const appendMetroAiMessage = useCallback(
    (role: 'user' | 'assistant', rawText: string, routeSummary?: string) => {
      const text = rawText.trim();
      if (!text) return;
      setMetroAiHistory((prev) => {
        const last = prev[prev.length - 1];
        // Deduplicate rapid identical consecutive turns
        if (last && last.role === role && last.text === text && Date.now() - last.timestampMs < 3500) {
          return prev;
        }
        const next: MetroAiChatMessage[] = [
          ...prev,
          {
            id: `mai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role,
            text,
            timestampMs: Date.now(),
            routeSummary,
          },
        ].slice(-30);
        try {
          if (dpdpConsentRef.current.localHistory) {
            window.sessionStorage.setItem(METRO_AI_SESSION_HISTORY_KEY, JSON.stringify(next));
          }
        } catch {
          // ignore storage limits
        }
        return next;
      });
    },
    []
  );

  const clearMetroAiHistory = useCallback(() => {
    setMetroAiHistory([]);
    try {
      window.sessionStorage.removeItem(METRO_AI_SESSION_HISTORY_KEY);
    } catch {
      // ignore
    }
  }, []);
  const mapViewportBoundsRef = useRef<MapViewportBounds | null>(null);
  const mapViewportCenterRef = useRef<{ lat: number; lng: number } | null>(null);
  const eventsWsRef = useRef<WebSocket | null>(null);
  const routePathRef = useRef<string>(routePath);
  routePathRef.current = routePath;
  const userLocationRef = useRef<UserGeoLocation | null>(null);
  userLocationRef.current = userLocation;
  const busRouteFilterRef = useRef<string | undefined>(undefined);
  const busLimitRef = useRef<number>(160);
  const liveVisionSenderRef = useRef<
    ((base64Jpeg: string, cueText?: string) => boolean) | null
  >(null);

  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(PUSH_PREF_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [unreadReplyAlert, setUnreadReplyAlert] = useState<OfficialReplyItem | null>(null);
  const [officialAllowlistEntry, setOfficialAllowlistEntry] = useState<OfficialAllowlistEntry | null>(
    null
  );
  const [activeDoorToDoorPlan, setActiveDoorToDoorPlan] = useState<DoorToDoorPlan | null>(
    () => initialActiveTrip?.plan ?? null
  );
  const [isTripNavigating, setIsTripNavigating] = useState<boolean>(() => Boolean(initialActiveTrip));
  const [activeTripStartedAtMs, setActiveTripStartedAtMs] = useState<number | null>(
    () => initialActiveTrip?.startedAtMs ?? null
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      !dpdpConsent.localHistory ||
      !isTripNavigating ||
      !activeDoorToDoorPlan ||
      activeDoorToDoorPlan.status !== 'ok' ||
      activeTripStartedAtMs === null
    ) {
      try {
        window.localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
      } catch {
        // Ignore storage access failures.
      }
      return;
    }
    try {
      const snapshot: PersistedActiveTripSnapshot = {
        version: 1,
        plan: activeDoorToDoorPlan,
        latestTripResult,
        startedAtMs: activeTripStartedAtMs,
        savedAtMs: Date.now(),
      };
      window.localStorage.setItem(ACTIVE_TRIP_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota or private-mode failures; the trip still works in memory.
    }
  }, [dpdpConsent.localHistory, isTripNavigating, activeDoorToDoorPlan, latestTripResult, activeTripStartedAtMs]);

  useEffect(() => {
    if (!activeDoorToDoorPlan || activeDoorToDoorPlan.status !== 'ok') return;
    const originLabel = (
      activeDoorToDoorPlan.origin?.label ||
      manualOriginRef.current.text ||
      nearestStreet ||
      'Pune'
    ).trim();
    const destName = activeDoorToDoorPlan.destination.name.trim();
    if (!destName || isNonPuneStaleNashik(originLabel) || isNonPuneStaleNashik(destName)) return;
    const queryText = latestTripResult?.query?.trim() || `${originLabel} to ${destName}`;
    const nextLast: LastPlannedTrip = {
      originName: originLabel,
      destinationName: destName,
      query: queryText,
      destinationStationId: activeDoorToDoorPlan.metroLeg?.alightingStation?.id,
      estimatedMinutes: activeDoorToDoorPlan.metroLeg?.estimatedRideMin ?? null,
      estimatedFareInr:
        activeDoorToDoorPlan.metroLeg?.estimatedMetroFareInr ??
        activeDoorToDoorPlan.combinedFares?.metroFareInr ??
        null,
      plannedAtMs: Date.now(),
    };
    setLastPlannedTrip(nextLast);
    setTripEndedDismissed(false);
    try {
      window.localStorage.removeItem(TRIP_ENDED_DISMISSED_KEY);
    } catch {
      // Ignore storage failures.
    }
    if (typeof window !== 'undefined' && dpdpConsentRef.current.localHistory) {
      try {
        window.localStorage.setItem(LAST_PLANNED_TRIP_STORAGE_KEY, JSON.stringify(nextLast));
      } catch {
        // Ignore storage failures
      }
    }
    setRecentTripsList((prev) => {
      const keyOf = (tr: LastPlannedTrip) =>
        `${tr.query.trim().toLowerCase()}::${tr.originName.trim().toLowerCase()}::${tr.destinationName.trim().toLowerCase()}`;
      const filtered = prev.filter((tr) => keyOf(tr) !== keyOf(nextLast));
      const updated = [nextLast, ...filtered].slice(0, 5);
      if (typeof window !== 'undefined' && dpdpConsentRef.current.localHistory) {
        try {
          window.localStorage.setItem(RECENT_TRIPS_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // Ignore storage failures
        }
      }
      return updated;
    });
  }, [activeDoorToDoorPlan, latestTripResult?.query, nearestStreet]);

  const navHistoryRef = useRef<string[]>([routePath]);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);

  const normalizeRoutePath = useCallback((nextPath: string): string => {
    const clean = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    if (clean === '/night' || clean === '/extra-help' || clean === '/onboarding/extra-help') {
      return '/';
    }
    if (clean === '/trip/arrived') {
      return '/map';
    }
    return clean;
  }, []);

  const navigate = useCallback(
    (nextPath: string) => {
      const normalized = normalizeRoutePath(nextPath);
      const stack = navHistoryRef.current;
      if (stack[stack.length - 1] !== normalized) {
        stack.push(normalized);
        if (stack.length > 40) {
          stack.splice(0, stack.length - 40);
        }
      }
      setCanGoBack(stack.length > 1);
      setRoutePath(normalized);
      if (typeof window !== 'undefined' && window.location.pathname !== normalized) {
        window.history.pushState({ ghartakPath: normalized }, '', normalized);
      }
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [normalizeRoutePath]
  );

  const goBack = useCallback(
    (fallbackPath = '/') => {
      const stack = navHistoryRef.current;
      let target: string;
      if (stack.length > 1) {
        stack.pop();
        target = stack[stack.length - 1] || normalizeRoutePath(fallbackPath);
      } else {
        target = normalizeRoutePath(fallbackPath);
        navHistoryRef.current = [target];
      }
      setCanGoBack(navHistoryRef.current.length > 1);
      setRoutePath(target);
      if (typeof window !== 'undefined' && window.location.pathname !== target) {
        window.history.replaceState({ ghartakPath: target }, '', target);
      }
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [normalizeRoutePath]
  );

  useEffect(() => {
    const onPopState = () => {
      const p = normalizeRoutePath(window.location.pathname || '/');
      const stack = navHistoryRef.current;
      const existingIdx = stack.lastIndexOf(p);
      if (existingIdx >= 0) {
        stack.splice(existingIdx + 1);
      } else {
        stack.push(p);
      }
      setCanGoBack(stack.length > 1);
      setRoutePath(p);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [normalizeRoutePath]);

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const activeView = useMemo(() => pathToAppView(routePath), [routePath]);

  const setActiveView = useCallback(
    (view: AppView) => {
      navigate(appViewToPath(view));
    },
    [navigate]
  );

  const setDemoOfficialSignedIn = useCallback((val: boolean) => {
    setDemoOfficialState(val);
    try {
      window.localStorage.setItem(DEMO_OFFICIAL_STORAGE_KEY, val ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setGlobalToast(msg);
  }, []);

  useEffect(() => {
    if (!globalToast) return;
    const timer = window.setTimeout(() => setGlobalToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [globalToast]);

  const completeOnboarding = useCallback(() => {
    setOnboarded(true);
    try {
      window.localStorage.setItem(ONBOARDED_STORAGE_KEY, 'true');
    } catch {
      // ignore
    }
  }, []);

  const openMetroAiSession = useCallback(
    (opts?: { autoMic?: boolean; mode?: 'plan' | 'guide'; minimized?: boolean }) => {
      const mode = opts?.autoMic ? opts.mode || 'plan' : null;
      metroAiAutoStartRef.current = mode;
      setMetroAiAutoStartMode(mode);
      setMetroAiMinimized(Boolean(opts?.minimized));
      setMetroAiOpen(true);
    },
    []
  );

  const consumeMetroAiAutoStart = useCallback(() => {
    const val = metroAiAutoStartRef.current;
    metroAiAutoStartRef.current = null;
    setMetroAiAutoStartMode(null);
    return val;
  }, []);

  const registerLiveVisionSender = useCallback(
    (sender: ((base64Jpeg: string, cueText?: string) => boolean) | null) => {
      liveVisionSenderRef.current = sender;
    },
    []
  );

  const sendLiveVisionFrame = useCallback(
    (base64Jpeg: string, cueText?: string): boolean => {
      if (!liveVisionSenderRef.current) return false;
      return liveVisionSenderRef.current(base64Jpeg, cueText);
    },
    []
  );

  const incrementHelperActions = useCallback(() => {
    setHelperActionsCount((prev) => {
      const next = prev + 1;
      try {
        window.localStorage.setItem(HELPER_COUNT_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const helperPoints = useMemo(() => helperActionsCount * 10, [helperActionsCount]);

  const openComplaintDrafter = useCallback(
    (target: ComplaintTarget) => {
      setComplaintTarget(target);
      navigate('/complaint');
    },
    [navigate]
  );

  const closeComplaintDrafter = useCallback(() => {
    setComplaintTarget(null);
  }, []);

  const clearCameraIntent = useCallback(() => setCameraIntent(null), []);
  const clearPrefillReport = useCallback(() => setPrefillReport(null), []);

  const saveDailyTrip = useCallback((trip: SavedDailyTrip) => {
    setSavedDailyTrip(trip);
    if (trip.destinationStationId) {
      setTargetStationId(trip.destinationStationId);
    }
    try {
      if (dpdpConsentRef.current.localHistory) {
        window.localStorage.setItem(DAILY_TRIP_STORAGE_KEY, JSON.stringify(trip));
      }
    } catch {
      // ignore
    }
  }, []);

  const addSavedTripToList = useCallback(
    (trip: SavedDailyTrip) => {
      saveDailyTrip(trip);
      setSavedTripsList((prev) => {
        const nextId = trip.id || `trip-${Date.now()}`;
        const entry = { ...trip, id: nextId };
        const filtered = prev.filter((item) => item.query !== trip.query);
        const updated = [entry, ...filtered].slice(0, 10);
        try {
          if (dpdpConsentRef.current.localHistory) {
            window.localStorage.setItem(SAVED_TRIPS_LIST_KEY, JSON.stringify(updated));
          }
        } catch {
          // ignore
        }
        return updated;
      });
    },
    [saveDailyTrip]
  );

  const removeSavedTripFromList = useCallback((id: string) => {
    setSavedTripsList((prev) => {
      const updated = prev.filter((t) => t.id !== id);
      try {
        window.localStorage.setItem(SAVED_TRIPS_LIST_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  }, []);

  const clearDailyTrip = useCallback(() => {
    setSavedDailyTrip(null);
    try {
      window.localStorage.removeItem(DAILY_TRIP_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const clearLastPlannedTrip = useCallback(() => {
    setLastPlannedTrip(null);
    setRecentTripsList([]);
    try {
      window.localStorage.removeItem(LAST_PLANNED_TRIP_STORAGE_KEY);
      window.localStorage.removeItem(RECENT_TRIPS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const dismissLastPlannedTrip = useCallback(() => {
    setTripEndedDismissed(true);
    try {
      window.localStorage.setItem(TRIP_ENDED_DISMISSED_KEY, 'true');
    } catch {
      // ignore
    }
  }, []);

  const removeRecentTrip = useCallback((trip: LastPlannedTrip) => {
    setRecentTripsList((prev) => {
      const updated = prev.filter(
        (tr) =>
          !(
            tr.plannedAtMs === trip.plannedAtMs &&
            tr.query === trip.query &&
            tr.destinationName === trip.destinationName
          )
      );
      try {
        if (updated.length > 0) {
          window.localStorage.setItem(RECENT_TRIPS_STORAGE_KEY, JSON.stringify(updated));
        } else {
          window.localStorage.removeItem(RECENT_TRIPS_STORAGE_KEY);
        }
      } catch {
        // ignore
      }
      // Keep Home's last-planned slot in sync with the newest remaining recent trip
      const nextLast = updated[0] ?? null;
      setLastPlannedTrip(nextLast);
      try {
        if (nextLast) {
          window.localStorage.setItem(LAST_PLANNED_TRIP_STORAGE_KEY, JSON.stringify(nextLast));
        } else {
          window.localStorage.removeItem(LAST_PLANNED_TRIP_STORAGE_KEY);
        }
      } catch {
        // ignore
      }
      return updated;
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-text-scale', textScale);
    document.documentElement.removeAttribute('data-extra-help');
  }, [textScale]);

  useEffect(() => {
    const id = window.setInterval(() => setClockTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return subscribeToAuth((u) => {
      setUser(u);
      setAuthReady(true);
      if (u?.email && u.emailVerified) {
        void lookupOfficialAllowlist(u.email).then((entry) => {
          setOfficialAllowlistEntry(entry);
        });
      } else {
        setOfficialAllowlistEntry(null);
      }
    });
  }, []);

  const isTeamAdmin = useMemo(
    () =>
      Boolean(user?.email && user.email.toLowerCase().trim() === TEAM_ADMIN_EMAIL && user.emailVerified) ||
      Boolean(officialAllowlistEntry?.active && officialAllowlistEntry.role === 'team_admin') ||
      demoOfficialSignedIn,
    [user, officialAllowlistEntry, demoOfficialSignedIn]
  );

  const isOfficialUser = useMemo(() => {
    if (demoOfficialSignedIn) return true;
    if (!user?.email || !user.emailVerified) return false;
    if (officialAllowlistEntry?.active) return true;
    const lower = user.email.toLowerCase().trim();
    return (
      lower === TEAM_ADMIN_EMAIL ||
      lower.endsWith('@punerimetro.in') ||
      lower.endsWith('@pmpml.org') ||
      lower.endsWith('@pmc.gov.in')
    );
  }, [user, officialAllowlistEntry, demoOfficialSignedIn]);

  const applyHighAccuracyFix = useCallback((pos: GeolocationPosition, force = false) => {
    const { latitude, longitude, accuracy: rawAcc } = pos.coords;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    const accuracy = Number.isFinite(rawAcc) && rawAcc > 0 ? rawAcc : 9999;
    const now = Date.now();
    const prev = bestGeoLockRef.current;

    if (prev) {
      const distKm = haversineKm(prev.lat, prev.lng, latitude, longitude);
      const dtSec = Math.max(1, (now - prev.ts) / 1000);
      const impliedKmh = (distKm / dtSec) * 3600;

      // 1. NEVER degrade a precise GPS/Wi-Fi lock (<= 250m) to a coarse ISP/cell-tower reading
      //    (e.g., Pune ISP centroid at Mangaldas Road/Bund Garden with 800m-5000m accuracy),
      //    even if the user sits indoors for minutes!
      if (prev.accuracy <= 250 && accuracy > Math.max(220, prev.accuracy * 2.2)) {
        return;
      }

      // 2. Reject unphysical cell-tower/IP teleports (> 350m jump with worse accuracy or > 140 km/h)
      if (
        !force &&
        distKm > 0.35 &&
        accuracy > prev.accuracy * 1.15 &&
        (impliedKmh > 140 || accuracy > 250)
      ) {
        return;
      }

      // 3. Even between two coarse network fixes (> 250m), never flip to a strictly WORSE-accuracy tower
      if (
        !force &&
        prev.accuracy > 250 &&
        accuracy > prev.accuracy * 1.25 &&
        distKm > 0.4
      ) {
        return;
      }

      // 4. Ignore sub-8m stationary micro-jitter unless accuracy noticeably improved
      if (!force && distKm < 0.008 && accuracy >= prev.accuracy * 0.9) {
        return;
      }
    }

    let computedHeading: number | null =
      typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading) && pos.coords.heading >= 0
        ? pos.coords.heading
        : prev?.heading ?? null;

    if (
      (typeof pos.coords.heading !== 'number' || !Number.isFinite(pos.coords.heading) || pos.coords.heading < 0) &&
      prev
    ) {
      const moveKm = haversineKm(prev.lat, prev.lng, latitude, longitude);
      if (moveKm >= 0.008) {
        const latMid = ((prev.lat + latitude) * Math.PI) / 360;
        const dy = latitude - prev.lat;
        const dx = (longitude - prev.lng) * Math.cos(latMid);
        computedHeading = Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360);
      }
    }

    // Update best lock reference whenever fix is accepted
    bestGeoLockRef.current = {
      lat: latitude,
      lng: longitude,
      accuracy,
      heading: computedHeading,
      ts: now,
    };

    setUserLocation({
      lat: latitude,
      lng: longitude,
      accuracy,
      heading: computedHeading,
    });
    setGeoStatus('active');
  }, []);

  const requestLocation = useCallback(() => {
    if (!dpdpConsentRef.current.gpsLocation) {
      setUserLocation(null);
      setNearestStreet(null);
      setGeoStatus('denied');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('unavailable');
      return;
    }
    setGeoStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => applyHighAccuracyFix(pos, true),
      (err) => {
        setGeoStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [applyHighAccuracyFix]);

  useEffect(() => {
    if (!dpdpConsent.gpsLocation) {
      bestGeoLockRef.current = null;
      setUserLocation(null);
      setNearestStreet(null);
      setGeoStatus('denied');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('unavailable');
      return;
    }
    setGeoStatus('locating');
    // Continuous high-accuracy watcher (single stream avoids getCurrentPosition vs watchPosition races)
    const watchId = navigator.geolocation.watchPosition(
      (pos) => applyHighAccuracyFix(pos, false),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGeoStatus('denied');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [applyHighAccuracyFix, dpdpConsent.gpsLocation]);

  const effectiveOriginCoords = manualOriginCoords ?? userLocation;

  const { nearestStation, nearestDistanceKm } = useMemo(() => {
    if (!stations.length || !effectiveOriginCoords) {
      return { nearestStation: null, nearestDistanceKm: null };
    }
    const openStations = stations.filter((s) => s.status === 'OPEN');
    const pool = openStations.length ? openStations : stations;
    let best = pool[0];
    let bestDist = haversineKm(effectiveOriginCoords.lat, effectiveOriginCoords.lng, best.lat, best.lng);
    for (let i = 1; i < pool.length; i += 1) {
      const candidate = pool[i];
      const d = haversineKm(effectiveOriginCoords.lat, effectiveOriginCoords.lng, candidate.lat, candidate.lng);
      if (d < bestDist) {
        best = candidate;
        bestDist = d;
      }
    }
    return { nearestStation: best, nearestDistanceKm: bestDist };
  }, [stations, effectiveOriginCoords?.lat, effectiveOriginCoords?.lng]);

  const didAutoAlignNearestRef = useRef<boolean>(false);
  useEffect(() => {
    if (!didAutoAlignNearestRef.current && nearestStation) {
      didAutoAlignNearestRef.current = true;
      setSelectedStationId(nearestStation.id);
      setTargetStationId(nearestStation.id);
    }
  }, [nearestStation]);

  // Reverse-geocode live GPS into Pune street label with monotonic sequence guard (zero stale flips)
  useEffect(() => {
    if (!userLocation) return;
    let active = true;
    const seq = ++reverseGeocodeSeqRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await safeFetchJson<{ streetLabel?: string; areaLabel?: string }>('/api/reverse-geocode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: userLocation.lat, lng: userLocation.lng }),
        });
        if (!active || seq !== reverseGeocodeSeqRef.current) return;
        if (res.ok && (res.data.streetLabel || res.data.areaLabel)) {
          // If browser only gave a coarse network/IP estimate (> 450m radius), show broader area instead of misleading street
          const isCoarseFix = typeof userLocation.accuracy === 'number' && userLocation.accuracy > 450;
          const label = isCoarseFix
            ? res.data.areaLabel || res.data.streetLabel || ''
            : res.data.streetLabel || res.data.areaLabel || '';
          if (label) setNearestStreet(label);
        }
      } catch {
        // Offline / fallback handled gracefully
      }
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [userLocation?.lat, userLocation?.lng, userLocation?.accuracy]);

  useEffect(() => {
    let active = true;
    async function loadStations() {
      setStationsLoading(true);
      try {
        let result: { ok: boolean; data: { stations?: StationSummary[]; weeklyHotspotsSeed?: WeeklyHotspotItem[] } } =
          await safeFetchJson('/api/stations');
        if (!result.ok) {
          result = await safeFetchJson('/stations.json');
        }
        if (active) {
          setStations(result.data.stations ?? []);
          setWeeklyHotspots(result.data.weeklyHotspotsSeed ?? []);
        }
      } catch {
        try {
          const fallback = await safeFetchJson<{
            stations?: StationSummary[];
            weeklyHotspotsSeed?: WeeklyHotspotItem[];
          }>('/stations.json');
          if (active) {
            setStations(fallback.data.stations ?? []);
            setWeeklyHotspots(fallback.data.weeklyHotspotsSeed ?? []);
          }
        } catch {
          // Handled via empty state
        }
      } finally {
        if (active) setStationsLoading(false);
      }
    }
    void loadStations();
    return () => {
      active = false;
    };
  }, []);

  const applyLiveBusPayload = useCallback((payload: Partial<LivePmpmlResponse>) => {
    const list = payload.buses ?? payload.vehicles ?? [];
    const serverNow =
      typeof payload.serverNowMs === 'number' && Number.isFinite(payload.serverNowMs)
        ? payload.serverNowMs
        : typeof list[0]?.serverNowMs === 'number' && Number.isFinite(list[0].serverNowMs)
          ? list[0].serverNowMs
          : null;
    if (serverNow !== null) {
      setBusClockOffsetMs(serverNow - Date.now());
    }
    setLivePmpmlBuses(list);
    setSelectedLiveBus((prev) => {
      if (!prev) return null;
      const refreshed = list.find((b) => b.id === prev.id);
      return refreshed ?? prev;
    });
    if (payload.source) {
      setLivePmpmlSource(payload.source);
    }
    setLivePmpmlLoading(false);
  }, []);

  const syncWsBusSubscription = useCallback((enabled: boolean): boolean => {
    const ws = eventsWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      if (!enabled) {
        ws.send(JSON.stringify({ type: 'buses:unsubscribe' }));
        return true;
      }
      const loc = userLocationRef.current;
      const center =
        mapViewportCenterRef.current ?? (loc ? { lat: loc.lat, lng: loc.lng } : null);
      ws.send(
        JSON.stringify({
          type: 'buses:subscribe',
          bounds: mapViewportBoundsRef.current,
          center,
          routeNumber: busRouteFilterRef.current ?? null,
          limit: busLimitRef.current,
        })
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  const refreshLiveBuses = useCallback(
    async (opts?: {
      lat?: number;
      lng?: number;
      route?: string;
      bounds?: MapViewportBounds | null;
      limit?: number;
    }) => {
      if (opts?.bounds !== undefined) {
        mapViewportBoundsRef.current = opts.bounds;
      }
      if (typeof opts?.lat === 'number' && typeof opts?.lng === 'number') {
        mapViewportCenterRef.current = { lat: opts.lat, lng: opts.lng };
      }
      if (opts?.route !== undefined) {
        busRouteFilterRef.current = opts.route;
      }
      if (typeof opts?.limit === 'number' && Number.isFinite(opts.limit)) {
        busLimitRef.current = opts.limit;
      }

      // If Live Map WebSocket subscription is open, update WS filter/viewport for instant server push
      const pushedViaWs =
        routePathRef.current === '/map' ? syncWsBusSubscription(true) : false;
      if (pushedViaWs && opts?.route === undefined) {
        return;
      }

      setLivePmpmlLoading(true);
      try {
        const effectiveBounds = opts?.bounds ?? mapViewportBoundsRef.current;
        const effectiveLat = opts?.lat ?? mapViewportCenterRef.current?.lat ?? userLocation?.lat;
        const effectiveLng = opts?.lng ?? mapViewportCenterRef.current?.lng ?? userLocation?.lng;
        const payload = await fetchLivePmpmlBuses({
          lat: effectiveLat,
          lng: effectiveLng,
          bounds: effectiveBounds,
          route: opts?.route,
          limit: opts?.limit ?? 260,
        });
        applyLiveBusPayload(payload);
      } catch {
        // Retain prior snapshot or stay empty
      } finally {
        setLivePmpmlLoading(false);
      }
    },
    [userLocation?.lat, userLocation?.lng, syncWsBusSubscription, applyLiveBusPayload]
  );

  const selectBusForRouteTrace = useCallback(
    async (bus: LivePmpmlBus | null) => {
      setSelectedLiveBus(bus);
      if (!bus) {
        setSelectedBusRoute(null);
        return;
      }
      try {
        const detail = await fetchPmpmlRouteDetail(bus.routeNumber);
        setSelectedBusRoute(detail);
      } catch {
        setSelectedBusRoute(null);
      }
    },
    []
  );

  useEffect(() => {
    if (routePath !== '/map') {
      syncWsBusSubscription(false);
      return;
    }
    const wsActive = syncWsBusSubscription(true);
    if (!wsActive) {
      void refreshLiveBuses();
    }
    // HTTP fallback only triggers when WebSocket connection is unavailable
    const id = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        eventsWsRef.current?.readyState !== WebSocket.OPEN
      ) {
        void refreshLiveBuses();
      }
    }, 3_400);
    return () => {
      window.clearInterval(id);
      syncWsBusSubscription(false);
    };
  }, [routePath, refreshLiveBuses, syncWsBusSubscription]);

  const refreshReports = useCallback(async (silent = false) => {
    if (!silent) setReportsError(null);
    try {
      const [reportsRes, demandRes, repliesRes] = await Promise.all([
        safeFetchJson<{ reports?: LiveReport[] }>('/api/reports'),
        safeFetchJson<{ signals?: DemandSignalItem[] }>('/api/demand-signals'),
        safeFetchJson<{ replies?: OfficialReplyItem[] }>('/api/replies'),
      ]);
      if (!reportsRes.ok) throw new Error('Could not load live exit alerts.');
      setSessionReports(reportsRes.data.reports ?? []);
      if (demandRes.ok) setDemandSignals(demandRes.data.signals ?? []);
      if (repliesRes.ok && Array.isArray(repliesRes.data.replies)) {
        setServerReplies(repliesRes.data.replies);
      }
    } catch (err) {
      if (!silent) {
        setReportsError(err instanceof Error ? err.message : 'Unable to refresh live alerts.');
      }
    } finally {
      setReportsLoading(false);
    }
  }, []);

  const refreshOfficialReplies = useCallback(async () => {
    try {
      const res = await safeFetchJson<{ replies?: OfficialReplyItem[] }>('/api/replies');
      if (res.ok && Array.isArray(res.data.replies)) {
        setServerReplies(res.data.replies);
      }
    } catch {
      // Keep existing replies
    }
  }, []);

  useEffect(() => {
    void refreshReports(false);
    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshReports(true);
      }
    }, 5000);
    return () => window.clearInterval(pollId);
  }, [refreshReports]);

  useEffect(() => {
    const unsub = subscribeToLiveReports(
      (items) => {
        setFirestoreReports(items);
        setReportsLoading(false);
      },
      () => setReportsLoading(false)
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeToOfficialReplies((items) => setFirestoreReplies(items));
    return () => unsub();
  }, []);

  // Real-time WebSocket Event Bus (/ws/events) for live trains, 30-min alerts, and instant official reply push notifications
  const dismissReplyAlert = useCallback(() => setUnreadReplyAlert(null), []);

  const triggerReplyAlert = useCallback(
    (reply: OfficialReplyItem) => {
      setUnreadReplyAlert(reply);
      const msg =
        lang === 'mr' ? reply.messageMr : lang === 'hi' ? reply.messageHi : reply.messageEn;
      showToast(`${TRANSLATIONS[lang].yourReportHeardTitle}: ${reply.stationName}`);
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const notif = new Notification(
            `GharTak · ${TRANSLATIONS[lang].yourReportHeardTitle} (${reply.stationName})`,
            {
              body: msg,
              icon: '/pwa-192x192.png',
              tag: reply.id,
            }
          );
          notif.onclick = () => {
            window.focus();
            setSelectedStationId(reply.stationId);
            setTargetStationId(reply.stationId);
            navigate('/helpers');
            notif.close();
          };
        } catch {
          // Service Worker handles mobile notifications if Window Notification constructor throws
        }
      }
    },
    [lang, showToast, navigate]
  );

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const loadInitialTrains = async () => {
      try {
        const res = await safeFetchJson<{
          trains?: LiveTrainVehicleItem[];
          source?: 'gtfs-rt' | 'timetable-projected';
          serviceActive?: boolean;
          realServiceActive?: boolean;
        }>('/api/metro/live-trains');
        if (active && res.ok && Array.isArray(res.data.trains)) {
          if (!previewTrainsRef.current) {
            setLiveTrains(res.data.trains);
          }
          if (res.data.source) setLiveTrainsSource(res.data.source);
          const realActive =
            typeof res.data.realServiceActive === 'boolean'
              ? res.data.realServiceActive
              : res.data.serviceActive;
          if (typeof realActive === 'boolean') {
            setLiveTrainsServiceActive(realActive);
          }
        }
      } catch {
        // WS will retry
      }
    };
    void loadInitialTrains();

    const connectWs = () => {
      if (!active || typeof window === 'undefined') return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws/events`);
      eventsWsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        if (routePathRef.current === '/map') {
          syncWsBusSubscription(true);
        }
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            trains?: {
              trains?: LiveTrainVehicleItem[];
              source?: 'gtfs-rt' | 'timetable-projected';
              serviceActive?: boolean;
              realServiceActive?: boolean;
            };
            data?: {
              trains?: LiveTrainVehicleItem[];
              source?: string;
              serviceActive?: boolean;
              realServiceActive?: boolean;
              route?: string;
              totalActiveCount?: number;
              vehicles?: LivePmpmlBus[];
              buses?: LivePmpmlBus[];
              updatedAtIso?: string;
              serverNowMs?: number;
            };
            reports?: LiveReport[];
            replies?: OfficialReplyItem[];
            reply?: OfficialReplyItem;
          };

          if (msg.type === 'sync:init') {
            if (Array.isArray(msg.trains?.trains)) {
              if (!previewTrainsRef.current) setLiveTrains(msg.trains.trains);
              if (msg.trains.source) setLiveTrainsSource(msg.trains.source);
              const realActive =
                typeof msg.trains.realServiceActive === 'boolean'
                  ? msg.trains.realServiceActive
                  : msg.trains.serviceActive;
              if (typeof realActive === 'boolean') {
                setLiveTrainsServiceActive(realActive);
              }
            }
            if (Array.isArray(msg.reports)) setSessionReports(msg.reports);
            if (Array.isArray(msg.replies)) setServerReplies(msg.replies);
          } else if (msg.type === 'trains:update' && msg.data) {
            if (Array.isArray(msg.data.trains) && !previewTrainsRef.current) {
              setLiveTrains(msg.data.trains);
            }
            if (msg.data.source === 'gtfs-rt' || msg.data.source === 'timetable-projected') {
              setLiveTrainsSource(msg.data.source);
            }
            const realActive =
              typeof msg.data.realServiceActive === 'boolean'
                ? msg.data.realServiceActive
                : msg.data.serviceActive;
            if (typeof realActive === 'boolean') {
              setLiveTrainsServiceActive(realActive);
            }
          } else if (msg.type === 'buses:update' && msg.data && routePathRef.current === '/map') {
            applyLiveBusPayload(msg.data as Partial<LivePmpmlResponse>);
          } else if (msg.type === 'alerts:update' && Array.isArray(msg.reports)) {
            setSessionReports(msg.reports);
          } else if (msg.type === 'reply:published') {
            if (Array.isArray(msg.replies)) setServerReplies(msg.replies);
            if (msg.reply) triggerReplyAlert(msg.reply);
          } else if (msg.type === 'stations:update') {
            void safeFetchJson<{ stations?: StationSummary[] }>('/api/stations').then((r) => {
              if (active && r.ok && Array.isArray(r.data.stations)) setStations(r.data.stations);
            });
          }
        } catch {
          // Ignore malformed WS events
        }
      };

      ws.onclose = () => {
        if (eventsWsRef.current === ws) {
          eventsWsRef.current = null;
        }
        if (!active) return;
        const delay = Math.min(15000, 2000 * Math.pow(2, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connectWs, delay);
      };
    };

    connectWs();

    let unsubFcm = () => {};
    void subscribeForegroundPush((payload) => {
      showToast(`${payload.title || 'GharTak'}: ${payload.body || ''}`);
    }).then((unsub) => {
      unsubFcm = unsub;
    });

    return () => {
      active = false;
      unsubFcm();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (eventsWsRef.current === ws) {
        eventsWsRef.current = null;
      }
      if (ws) ws.close();
    };
  }, [triggerReplyAlert, showToast]);

  // Smooth off-hours Preview Trains polling when enabled by the user
  useEffect(() => {
    let active = true;
    let pollTimer: number | null = null;

    const fetchTrains = async (preview: boolean) => {
      try {
        const res = await safeFetchJson<{
          trains?: LiveTrainVehicleItem[];
          source?: 'gtfs-rt' | 'timetable-projected';
          serviceActive?: boolean;
          realServiceActive?: boolean;
        }>(preview ? '/api/metro/live-trains?preview=1' : '/api/metro/live-trains');
        if (!active || !res.ok) return;
        if (Array.isArray(res.data.trains)) setLiveTrains(res.data.trains);
        if (res.data.source) setLiveTrainsSource(res.data.source);
        const realActive =
          typeof res.data.realServiceActive === 'boolean'
            ? res.data.realServiceActive
            : res.data.serviceActive;
        if (typeof realActive === 'boolean') {
          setLiveTrainsServiceActive(realActive);
        }
      } catch {
        // Ignore transient network drops
      }
    };

    if (previewTrainsMode) {
      void fetchTrains(true);
      pollTimer = window.setInterval(() => {
        void fetchTrains(true);
      }, 2500);
    } else {
      void fetchTrains(false);
    }

    return () => {
      active = false;
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [previewTrainsMode]);

  const enablePushNotifications = useCallback(async () => {
    try {
      const stationPool = Array.from(
        new Set(
          [
            selectedStationId,
            targetStationId,
            nearestStation?.id,
            ...savedTripsList.map((t) => t.destinationStationId),
          ].filter((s): s is string => Boolean(s))
        )
      );
      const reg = await registerFcmPushAndSaveSubscription({
        lang,
        stationIds: stationPool,
      });
      await safeFetchJson('/api/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: reg.token,
          lang,
          stationIds: stationPool,
          browserPushEnabled: reg.permission === 'granted',
        }),
      });
      setPushEnabled(true);
      try {
        window.localStorage.setItem(PUSH_PREF_STORAGE_KEY, 'true');
      } catch {
        // ignore
      }
      showToast(
        reg.mode === 'fcm'
          ? `${TRANSLATIONS[lang].pushAlertsOn} (FCM + Live)`
          : `${TRANSLATIONS[lang].pushAlertsOn} (Live Browser + WS)`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not enable alerts.');
    }
  }, [lang, selectedStationId, targetStationId, nearestStation, savedTripsList, showToast]);

  useEffect(() => {
    if (!authReady || !user) {
      setSavedRoutes([]);
      return;
    }
    const unsub = subscribeToSavedRoutes(
      user.uid,
      (routes) => setSavedRoutes(routes),
      () => setSavedRoutes([])
    );
    return () => unsub();
  }, [authReady, user]);

  const liveReports = useMemo(() => {
    const merged = [...firestoreReports, ...sessionReports];
    const seen = new Set<string>();
    const active: LiveReport[] = [];
    for (const r of merged) {
      const key = `${r.stationId}|${r.exit}|${r.problemType}|${r.summary.slice(0, 40)}`;
      if (r.expiresAtMs > clockTick && !seen.has(key)) {
        seen.add(key);
        active.push(r);
      }
    }
    return active.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [firestoreReports, sessionReports, clockTick]);

  const officialReplies = useMemo(() => {
    const seen = new Set<string>();
    const combined: OfficialReplyItem[] = [];
    for (const rep of [...serverReplies, ...firestoreReplies]) {
      const key = `${rep.stationId}|${rep.messageEn.slice(0, 40)}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(rep);
      }
    }
    return combined;
  }, [serverReplies, firestoreReplies]);

  const setLang = useCallback((nextLang: Lang) => {
    setLangState(nextLang);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore
    }
  }, []);

  const handleSignIn = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In was cancelled.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setDemoOfficialSignedIn(false);
    try {
      await signOutUser();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to sign out.');
    } finally {
      setAuthBusy(false);
    }
  }, [setDemoOfficialSignedIn]);

  const addLiveReport = useCallback(
    async (report: LiveReport, persistToFirestore = true) => {
      setSessionReports((prev) => [report, ...prev]);
      setLastSubmittedReport(report);
      setMyReportsList((prev) => {
        const updated = [report, ...prev.filter((r) => r.id !== report.id)].slice(0, 20);
        try {
          window.localStorage.setItem(MY_REPORTS_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore storage failures
        }
        return updated;
      });
      incrementHelperActions();
      if (persistToFirestore && user && user.emailVerified) {
        try {
          await createFirestoreReport({
            stationId: report.stationId,
            stationName: report.stationName,
            exit: report.exit,
            problemType: report.problemType,
            summary: report.summary,
            waitMinutes: report.waitMinutes,
            lat: report.lat,
            lng: report.lng,
            verifiedProximity: report.verifiedProximity,
          });
        } catch (err) {
          console.error('Firestore report sync skipped:', err);
        }
      }
    },
    [user, incrementHelperActions]
  );

  const confirmReport = useCallback(
    async (report: LiveReport) => {
      incrementHelperActions();
      if (report.source === 'firestore' && user && user.emailVerified) {
        await confirmFirestoreReport(report.id, report.confirmations);
        return;
      }
      try {
        const { ok, data } = await safeFetchJson<{ report?: LiveReport }>(
          `/api/report/${encodeURIComponent(report.id)}/confirm`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deviceId: getOrCreateDeviceId() }),
          }
        );
        if (ok && data.report) {
          const confirmed = data.report;
          setSessionReports((prev) =>
            prev.map((item) => (item.id === report.id ? confirmed : item))
          );
          return;
        }
      } catch {
        // Optimistic increment below
      }
      setSessionReports((prev) =>
        prev.map((item) =>
          item.id === report.id
            ? { ...item, confirmations: item.confirmations + 1 }
            : item
        )
      );
    },
    [user, incrementHelperActions]
  );

  const resolveReport = useCallback(
    async (report: LiveReport) => {
      incrementHelperActions();
      try {
        await safeFetchJson(`/api/report/${encodeURIComponent(report.id)}/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId: getOrCreateDeviceId() }),
        });
      } catch {
        // fallback optimistic
      }
      setSessionReports((prev) => prev.filter((item) => item.id !== report.id));
    },
    [incrementHelperActions]
  );

  const saveRoute = useCallback(
    async (input: {
      label: string;
      query: string;
      originStationId?: string;
      destinationStationId?: string;
    }) => {
      await saveUserRoute(input);
    },
    []
  );

  const removeSavedRoute = useCallback(async (routeId: string) => {
    await deleteUserRoute(routeId);
  }, []);

  const applyVoicePlanPayload = useCallback(
    (payload: {
      plan: TripPlanResponsePayload;
      structuredPlan: DoorToDoorPlan;
      replyText: string;
      query?: string;
    }) => {
      const winningTopMode =
        payload.structuredPlan.goalOptions?.find((o) => o.isWinner)?.mode ||
        payload.structuredPlan.recommendedTopMode ||
        (payload.structuredPlan.skipMetro ? 'auto_walk' : 'metro');
      setLatestTripResult({
        query: payload.query || payload.structuredPlan.destination.name,
        replyText: payload.replyText,
        plan: payload.plan,
        structuredPlan: payload.structuredPlan,
        preferredTopMode: winningTopMode,
        updatedAtMs: Date.now(),
      });
      setActiveDoorToDoorPlan(payload.structuredPlan);
      if (payload.structuredPlan.metroLeg?.alightingStation?.id) {
        setSelectedStationId(payload.structuredPlan.metroLeg.alightingStation.id);
        setTargetStationId(payload.structuredPlan.metroLeg.alightingStation.id);
      }
      setMetroAiMinimized(true);
      setActiveView('plan-result');
    },
    [setActiveView]
  );

  const startActiveTrip = useCallback(() => {
    setIsTripNavigating(true);
    setActiveTripStartedAtMs((prev) => prev ?? Date.now());
    openMetroAiSession({ autoMic: true, mode: 'plan', minimized: true });
    navigate('/map');
    showToast(
      lang === 'mr'
        ? 'लाइव्ह नेव्हिगेशन सुरू झाले.'
        : lang === 'hi'
          ? 'लाइव नेविगेशन शुरू हुआ।'
          : 'Live navigation started.'
    );
  }, [lang, navigate, openMetroAiSession, showToast]);

  const endActiveTrip = useCallback(() => {
    setTripEndedDismissed(true);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TRIP_ENDED_DISMISSED_KEY, 'true');
      } catch {
        // Ignore storage access failures.
      }
    }
    setIsTripNavigating(false);
    setActiveTripStartedAtMs(null);
    setActiveDoorToDoorPlan(null);
    setLatestTripResult(null);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
      } catch {
        // Ignore storage access failures.
      }
    }
    setFocusedStreetPoint(null);
    setSelectedLiveBus(null);
    setSelectedBusRoute(null);
    setTargetStationId(nearestStation?.id || 'hinjawadi-ph1');
    setMetroAiOpen(false);
    setMetroAiMinimized(false);
    setMetroAiCaption('');
    setMetroAiUserTranscript('');
    showToast(
      lang === 'mr'
        ? 'प्रवास समाप्त झाला.'
        : lang === 'hi'
          ? 'यात्रा समाप्त हुई।'
          : 'Trip ended.'
    );
    navigate('/trips');
  }, [lang, nearestStation?.id, showToast, navigate]);

  const dispatchAppActions = useCallback(
    (actions: AssistantAction[]) => {
      for (const act of actions) {
        if (act.type === 'NAVIGATE' && act.view) {
          setActiveView(act.view);
        } else if (act.type === 'OPEN_CAMERA') {
          setCameraIntent({ mode: act.cameraMode || 'sign', ts: Date.now() });
          setActiveView('guide');
        } else if (act.type === 'PLAN_ROUTE') {
          const q = [act.from, act.to].filter(Boolean).join(' to ') || act.note || '';
          if (q) setPrefillPlanQuery(q);
          setActiveView('plan');
        } else if (act.type === 'FOCUS_STATION' && act.stationId) {
          setFocusedStreetPoint(null);
          setSelectedStationId(act.stationId);
          if (act.setAsTarget !== false) {
            setTargetStationId(act.stationId);
          }
        } else if (act.type === 'FILTER_MAP' && act.mapFilter) {
          setMapFilter(act.mapFilter);
        } else if (act.type === 'SET_MAP_VIEW') {
          if (act.mapType) setMapTypeId(act.mapType);
          if (typeof act.closeView === 'boolean') setCloseView(act.closeView);
          if (typeof act.lat === 'number' && typeof act.lng === 'number' && act.streetLabel) {
            setFocusedStreetPoint({ lat: act.lat, lng: act.lng, label: act.streetLabel });
          }
        } else if (act.type === 'PREFILL_REPORT') {
          setPrefillReport({
            stationId: act.stationId,
            problemType: act.problemType,
            exit: act.exit,
            note: act.note,
            autoSubmit: act.autoSubmit,
            ts: Date.now(),
          });
          setActiveView('report');
        } else if (act.type === 'OPEN_COMPLAINT') {
          const st = stations.find((s) => s.id === (act.stationId || selectedStationId)) || stations[0];
          openComplaintDrafter({
            stationId: st?.id || 'hinjawadi-ph1',
            station: st?.name.en || 'Hinjawadi Phase I',
            exit: act.exit || st?.exits[0] || 'Exit 2',
            problemType: act.problemType || 'NO_AUTOS',
            count: 3,
          });
        } else if (act.type === 'TOGGLE_MODE') {
          if (act.lang) setLang(act.lang);
        } else if (act.type === 'END_TRIP') {
          endActiveTrip();
        }
      }
    },
    [stations, selectedStationId, openComplaintDrafter, setActiveView, setLang, endActiveTrip]
  );

  const updateDpdpConsent = useCallback(
    (patch: Partial<Omit<DpdpConsentPreferences, 'version' | 'updatedAtIso'>>) => {
      setDpdpConsent((prev) => {
        const next: DpdpConsentPreferences = {
          ...prev,
          ...patch,
          version: 'DPDP-2025-v1',
          updatedAtIso: new Date().toISOString(),
        };
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(DPDP_CONSENT_STORAGE_KEY, JSON.stringify(next));
            if (patch.localHistory === false) {
              window.localStorage.removeItem(DAILY_TRIP_STORAGE_KEY);
              window.localStorage.removeItem(LAST_PLANNED_TRIP_STORAGE_KEY);
              window.localStorage.removeItem(SAVED_TRIPS_LIST_KEY);
              window.localStorage.removeItem(MANUAL_ORIGIN_STORAGE_KEY);
              window.localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
              window.sessionStorage.removeItem(METRO_AI_SESSION_HISTORY_KEY);
            }
          } catch {
            // Ignore storage errors
          }
        }
        return next;
      });
    },
    []
  );

  const exportLocalAppData = useCallback((): Record<string, unknown> => {
    const localKeys: Record<string, unknown> = {};
    const sessionKeys: Record<string, unknown> = {};
    if (typeof window !== 'undefined') {
      try {
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i);
          if (!k || !k.startsWith('ghartak_')) continue;
          const raw = window.localStorage.getItem(k);
          try {
            localKeys[k] = raw ? JSON.parse(raw) : raw;
          } catch {
            localKeys[k] = raw;
          }
        }
        for (let i = 0; i < window.sessionStorage.length; i += 1) {
          const k = window.sessionStorage.key(i);
          if (!k || !k.startsWith('ghartak_')) continue;
          const raw = window.sessionStorage.getItem(k);
          try {
            sessionKeys[k] = raw ? JSON.parse(raw) : raw;
          } catch {
            sessionKeys[k] = raw;
          }
        }
      } catch {
        // Ignore storage inspection failures
      }
    }
    return {
      exportedAtIso: new Date().toISOString(),
      application: 'GharTak — Pune Metro & PMPML Transit PWA',
      legalBasis: 'Digital Personal Data Protection Act, 2023 (Section 11 — Right to Access)',
      dpdpConsent,
      language: lang,
      inMemoryState: {
        manualOriginText: manualOriginText || null,
        manualOriginCoords,
        savedDailyTrip,
        savedTripsCount: savedTripsList.length,
        activeTripActive: Boolean(activeDoorToDoorPlan && isTripNavigating),
        metroAiMessagesCount: metroAiHistory.length,
        helperActionsCount,
        pushNotificationsEnabled: pushEnabled,
      },
      browserLocalStorage: localKeys,
      browserSessionStorage: sessionKeys,
    };
  }, [
    dpdpConsent,
    lang,
    manualOriginText,
    manualOriginCoords,
    savedDailyTrip,
    savedTripsList.length,
    activeDoorToDoorPlan,
    isTripNavigating,
    metroAiHistory.length,
    helperActionsCount,
    pushEnabled,
  ]);

  const clearAllLocalAppData = useCallback((): number => {
    let removedCount = 0;
    if (typeof window !== 'undefined') {
      try {
        const localToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith('ghartak_')) localToRemove.push(k);
        }
        for (const k of localToRemove) {
          window.localStorage.removeItem(k);
          removedCount += 1;
        }
        const sessionToRemove: string[] = [];
        for (let i = 0; i < window.sessionStorage.length; i += 1) {
          const k = window.sessionStorage.key(i);
          if (k && k.startsWith('ghartak_')) sessionToRemove.push(k);
        }
        for (const k of sessionToRemove) {
          window.sessionStorage.removeItem(k);
          removedCount += 1;
        }
      } catch {
        // Ignore storage failures
      }
    }
    setSavedDailyTrip(null);
    setLastPlannedTrip(null);
    setRecentTripsList([]);
    setMyReportsList([]);
    setTripEndedDismissed(false);
    setSavedTripsList([]);
    setManualOriginTextState('');
    setManualOriginCoordsState(null);
    setActiveDoorToDoorPlan(null);
    setLatestTripResult(null);
    setIsTripNavigating(false);
    setActiveTripStartedAtMs(null);
    setMetroAiHistory([]);
    setMetroAiCaption('');
    setMetroAiUserTranscript('');
    setHelperActionsCount(0);
    setPushEnabled(false);
    setDemoOfficialState(false);
    const freshConsent: DpdpConsentPreferences = {
      ...DEFAULT_DPDP_CONSENT,
      updatedAtIso: new Date().toISOString(),
    };
    setDpdpConsent(freshConsent);
    return removedCount;
  }, []);

  const value: AppContextValue = {
    lang,
    setLang,
    t: TRANSLATIONS[lang],
    onboarded,
    completeOnboarding,
    routePath,
    navigate,
    goBack,
    canGoBack,
    textScale,
    setTextScale,
    activeView,
    setActiveView,
    civicModalOpen,
    setCivicModalOpen,
    complaintTarget,
    openComplaintDrafter,
    closeComplaintDrafter,
    globalToast,
    showToast,
    user,
    authReady,
    authBusy,
    authError,
    demoOfficialSignedIn,
    setDemoOfficialSignedIn,
    isTeamAdmin,
    isOfficialUser,
    handleSignIn,
    handleSignOut,
    stations,
    weeklyHotspots,
    stationsLoading,
    liveReports,
    reportsLoading,
    reportsError,
    refreshReports: () => refreshReports(false),
    addLiveReport,
    confirmReport,
    resolveReport,
    lastSubmittedReport,
    setLastSubmittedReport,
    officialReplies,
    refreshOfficialReplies,
    demandSignals,
    setDemandSignals,
    savedDailyTrip,
    saveDailyTrip,
    clearDailyTrip,
    lastPlannedTrip,
    clearLastPlannedTrip,
    recentTripsList,
    removeRecentTrip,
    savedTripsList,
    addSavedTripToList,
    removeSavedTripFromList,
    savedRoutes,
    saveRoute,
    removeSavedRoute,
    prefillPlanQuery,
    setPrefillPlanQuery,
    manualOriginText,
    setManualOriginText,
    manualOriginCoords,
    setManualOriginCoords,
    latestTripResult,
    setLatestTripResult,
    selectedStationId,
    setSelectedStationId,
    targetStationId,
    setTargetStationId,
    mapTypeId,
    setMapTypeId,
    closeView,
    setCloseView,
    cameraIntent,
    clearCameraIntent,
    prefillReport,
    clearPrefillReport,
    helperActionsCount,
    helperPoints,
    incrementHelperActions,
    myReportsList,
    tripEndedDismissed,
    dismissLastPlannedTrip,
    userLocation,
    geoStatus,
    requestLocation,
    nearestStation,
    nearestDistanceKm,
    nearestStreet,
    liveTrains,
    liveTrainsSource,
    liveTrainsServiceActive,
    previewTrainsMode,
    setPreviewTrainsMode,
    livePmpmlBuses,
    livePmpmlSource,
    livePmpmlLoading,
    busClockOffsetMs,
    selectedLiveBus,
    setSelectedLiveBus,
    selectedBusRoute,
    setSelectedBusRoute,
    refreshLiveBuses,
    selectBusForRouteTrace,
    mapsQuotaExceeded,
    mapFilter,
    setMapFilter,
    focusedStreetPoint,
    setFocusedStreetPoint,
    metroAiOpen,
    setMetroAiOpen,
    metroAiMinimized,
    setMetroAiMinimized,
    metroAiLiveActive,
    setMetroAiLiveActive,
    metroAiSpeaking,
    setMetroAiSpeaking,
    metroAiThinking,
    setMetroAiThinking,
    metroAiCaption,
    setMetroAiCaption,
    metroAiUserTranscript,
    setMetroAiUserTranscript,
    metroAiHistory,
    appendMetroAiMessage,
    clearMetroAiHistory,
    metroAiAutoStartMode,
    consumeMetroAiAutoStart,
    openMetroAiSession,
    registerLiveVisionSender,
    sendLiveVisionFrame,
    pushEnabled,
    enablePushNotifications,
    unreadReplyAlert,
    dismissReplyAlert,
    officialAllowlistEntry,
    activeDoorToDoorPlan,
    setActiveDoorToDoorPlan,
    isTripNavigating,
    setIsTripNavigating,
    activeTripStartedAtMs,
    startActiveTrip,
    dispatchAppActions,
    applyVoicePlanPayload,
    endActiveTrip,
    dpdpConsent,
    updateDpdpConsent,
    exportLocalAppData,
    clearAllLocalAppData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
