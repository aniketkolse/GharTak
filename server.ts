import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import {
  loadStationsDataset,
  getAllLine3Stations,
  filterActiveReports,
  createSeedReports,
  createSeedDemandSignals,
  createSeedOfficialReplies,
  createSeedUnsureReports,
  buildWeeklyDeskSummary,
  computeHelperStats,
  updateStationVerifiedInfo,
  buildDeskExitDetail,
  getCurrentHourBucket,
  getStationById,
  haversineKm,
  LiveReportRecord,
  DemandSignalRecord,
  OfficialReplyRecord,
  AgencyName,
  ReplyStatus,
  stationLookup,
  fareCalc,
  THIRTY_MINUTES_MS,
  ProblemType,
} from './server/tools';
import {
  planTrip,
  handleChatPlan,
  parseReport,
  analyzeSign,
  draftComplaint,
  generateCivicBrief,
  searchMetroUpdates,
  findNearbyPlaces,
  synthesizeSpeech,
  transcribeAudio,
  orchestrateAssistant,
  translateOfficialReply,
  extractDestinationFallback,
  getGeminiLiveClient,
  formatGeminiError,
  SupportedLang,
} from './server/gemini';
import { loadTransitSyncCache, runServerTransitSync, TransitSyncSnapshot } from './server/transitSync';
import {
  calculateAutoFare,
  findPmpmlBuses,
  getLiveAlerts,
  getMapPayload,
  getMetroSchedule,
  type Lang as TransitLang,
} from './server/services/transitEngine';
import { buildCameraArchitecturePromptContext } from './server/data/stationArchitecture';
import { isNightWindowIST } from './server/services/ist';
import { answerTransitQuery } from './server/services/transitAgent';
import { loadMetroStations, loadPmpmlIndex } from './server/services/doorToDoorEngine';
import { getGoogleRoutesQuotaStatus } from './server/services/googleQuotaGuard';
import {
  geocodePune,
  reverseGeocodePune,
  placesAutocompletePune,
  placeDetailsPune,
} from './server/services/geo';
import {
  getLivePmpmlBuses,
  getPmpmlRouteDetail,
  getPmpmlStopsInBounds,
  refreshLivePmpmlCacheIfNeeded,
  type MapViewportBounds,
} from './server/services/pmpmlLive';
import { computeTimetableProjectedTrains, getLiveMetroTrains } from './server/services/liveTrains';
import { executeVoiceToolCall, VOICE_FUNCTION_DECLARATIONS } from './server/services/voiceTools';

// Read public Firebase Web API key from firebase-applet-config.json for server-side IdentityToolkit token verification
let FIREBASE_WEB_API_KEY = '';
try {
  const cfgRaw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8');
  const cfg = JSON.parse(cfgRaw) as { apiKey?: string };
  FIREBASE_WEB_API_KEY = cfg.apiKey || '';
} catch {
  FIREBASE_WEB_API_KEY = process.env.VITE_FIREBASE_API_KEY || '';
}

const TEAM_ADMIN_EMAIL = 'aniketkolse07@gmail.com';

interface OfficialRosterEntry {
  email: string;
  role: 'team_admin' | 'official';
  agency: AgencyName;
  addedAtIso: string;
}

const officialRoster: OfficialRosterEntry[] = [
  {
    email: TEAM_ADMIN_EMAIL,
    role: 'team_admin',
    agency: 'Pune IT City Metro Line 3',
    addedAtIso: new Date().toISOString(),
  },
  {
    email: 'ops@punerimetro.in',
    role: 'official',
    agency: 'Pune IT City Metro Line 3',
    addedAtIso: new Date().toISOString(),
  },
  {
    email: 'desk@pmpml.org',
    role: 'official',
    agency: 'PMPML Feeder Buses',
    addedAtIso: new Date().toISOString(),
  },
];

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: 'team_admin' | 'official' | 'rider';
}

function resolveUserRole(email: string): 'team_admin' | 'official' | 'rider' {
  const lower = email.toLowerCase().trim();
  if (lower === TEAM_ADMIN_EMAIL) return 'team_admin';
  const rosterEntry = officialRoster.find((o) => o.email.toLowerCase() === lower);
  if (rosterEntry) return rosterEntry.role;
  if (lower.endsWith('@punerimetro.in') || lower.endsWith('@pmpml.org') || lower.endsWith('@pmc.gov.in')) {
    return 'official';
  }
  return 'rider';
}

async function verifyBearerUser(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !FIREBASE_WEB_API_KEY) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const u = data.users?.[0];
    if (!u?.localId || !u?.email) return null;
    const emailVerified = Boolean(u.emailVerified);
    if (!emailVerified) return null;
    return {
      uid: u.localId,
      email: u.email,
      emailVerified,
      role: resolveUserRole(u.email),
    };
  } catch {
    return null;
  }
}

async function requireOfficialAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const user = await verifyBearerUser(req);
  if (user) {
    if (user.role !== 'team_admin' && user.role !== 'official') {
      return res.status(403).json({
        error: 'Signed-in account does not hold Official Desk or Team Admin permission.',
      });
    }
    (req as express.Request & { authUser?: VerifiedFirebaseUser }).authUser = user;
    return next();
  }
  return res.status(401).json({ error: 'Google Sign-In required for Officials City Desk.' });
}

async function requireTeamAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const user = await verifyBearerUser(req);
  if (user) {
    if (user.role !== 'team_admin') {
      return res.status(403).json({
        error: `Team Admin access required (${TEAM_ADMIN_EMAIL}).`,
      });
    }
    (req as express.Request & { authUser?: VerifiedFirebaseUser }).authUser = user;
    return next();
  }
  return res.status(401).json({ error: 'Google Sign-In required for Team Console.' });
}

// Ephemeral per-process HMAC secret for short-lived /api/live-token session tokens (never exposed)
const LIVE_TOKEN_SECRET = crypto.randomBytes(32);
const LIVE_TOKEN_TTL_MS = 5 * 60 * 1000;

function mintLiveSessionToken(lang: SupportedLang): {
  token: string;
  expiresAt: string;
  expiresAtMs: number;
  ttlSeconds: number;
} {
  const expiresAtMs = Date.now() + LIVE_TOKEN_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('base64url');
  const payload = `${expiresAtMs}.${lang}.${nonce}`;
  const sig = crypto
    .createHmac('sha256', LIVE_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
    ttlSeconds: Math.round(LIVE_TOKEN_TTL_MS / 1000),
  };
}

function verifyLiveSessionToken(token: string | null): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [expStr, lang, nonce, sig] = parts;
  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || expMs < Date.now()) return false;
  const payload = `${expStr}.${lang}.${nonce}`;
  const expected = crypto
    .createHmac('sha256', LIVE_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Memory-only multer upload — camera frames are NEVER written to disk or cloud storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

interface PushSubscriptionRecord {
  id: string;
  token: string;
  stationIds: string[];
  lang: SupportedLang;
  browserPushEnabled: boolean;
  createdAtIso: string;
}

// Live 30-minute session reports, moderation queue, official replies, push subs, and transit sync cache
let sessionReports: LiveReportRecord[] = createSeedReports();
let moderationQueue: LiveReportRecord[] = createSeedUnsureReports();
let officialReplies: OfficialReplyRecord[] = createSeedOfficialReplies();
let pushSubscriptions: PushSubscriptionRecord[] = [];
let transitSnapshot: TransitSyncSnapshot = loadTransitSyncCache();
let autoKeptCount = 0;
let autoHiddenCount = 0;
let serverHelperActionsCount = 0;
const markedFixedKeys = new Set<string>();

const demandSignalStore = new Map<string, DemandSignalRecord>();
for (const seed of createSeedDemandSignals()) {
  demandSignalStore.set(`${seed.stationId}::${seed.hourBucket}`, seed);
}

function getActiveSessionReports(): LiveReportRecord[] {
  sessionReports = filterActiveReports(sessionReports, Date.now());
  return sessionReports;
}

// --- Crowd-report anti-abuse (anonymous, zero-login friendly) ---
// Reports stay anonymous, so trust is built from layered, privacy-light
// signals instead of accounts: server-recomputed GPS proximity to the
// station, per-device/IP rate limits, duplicate suppression, and
// one-confirmation-per-device corroboration (an unverified "unsure" report
// is promoted to "kept" only after a second distinct device confirms it).
// In-memory like the session report store; resets with the server session.
const REPORT_RATE_WINDOW_MS = 10 * 60 * 1000;
const REPORT_MAX_PER_DEVICE_WINDOW = 5;
const REPORT_MAX_PER_IP_WINDOW = 30;
const CONFIRM_RATE_WINDOW_MS = 60 * 60 * 1000;
const CONFIRM_MAX_PER_DEVICE_WINDOW = 60;
const VERIFIED_RADIUS_KM = 0.5;

const reportRateBuckets = new Map<string, number[]>();
const confirmRateBuckets = new Map<string, number[]>();
const reportCreators = new Map<string, string>();
const reportConfirmers = new Map<string, Set<string>>();

function clientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim();
  return forwarded || req.ip || 'unknown';
}

function reportActorKey(req: express.Request): string {
  const raw = (req.body as { deviceId?: unknown } | undefined)?.deviceId;
  const deviceId = typeof raw === 'string' ? raw.trim().slice(0, 64) : '';
  return deviceId ? `dev:${deviceId}` : `ip:${clientIp(req)}`;
}

function pruneRateHits(hits: number[], windowMs: number, now: number): number[] {
  return hits.filter((t) => now - t < windowMs);
}

function isRateLimited(
  map: Map<string, number[]>,
  key: string,
  windowMs: number,
  max: number,
  now: number
): boolean {
  // Opportunistic cleanup so buckets do not grow unbounded.
  if (map.size > 2000) {
    for (const [k, v] of map) {
      if (pruneRateHits(v, windowMs, now).length === 0) map.delete(k);
    }
  }
  const hits = pruneRateHits(map.get(key) ?? [], windowMs, now);
  if (hits.length >= max) {
    map.set(key, hits);
    return true;
  }
  hits.push(now);
  map.set(key, hits);
  return false;
}

function pruneReportActorMaps(): void {
  if (reportConfirmers.size <= 500) return;
  const activeIds = new Set(getActiveSessionReports().map((r) => r.id));
  for (const id of [...reportConfirmers.keys()]) {
    if (!activeIds.has(id)) reportConfirmers.delete(id);
  }
  for (const id of [...reportCreators.keys()]) {
    if (!activeIds.has(id)) reportCreators.delete(id);
  }
}

function getActiveDemandSignals(): DemandSignalRecord[] {
  const currentBucket = getCurrentHourBucket(Date.now());
  const active: DemandSignalRecord[] = [];
  for (const [key, rec] of demandSignalStore.entries()) {
    if (rec.hourBucket !== currentBucket) {
      demandSignalStore.delete(key);
      continue;
    }
    active.push(rec);
  }
  return active.sort((a, b) => b.queryCount - a.queryCount);
}

function recordDemandSignal(stationId: string, stationName?: string): DemandSignalRecord | null {
  const normalizedId = stationId.trim().toLowerCase();
  const station = getStationById(normalizedId);
  if (!station) return null;
  const nowMs = Date.now();
  const hourBucket = getCurrentHourBucket(nowMs);
  const key = `${station.id}::${hourBucket}`;
  const existing = demandSignalStore.get(key);
  const nextCount = (existing?.queryCount ?? 0) + 1;
  const record: DemandSignalRecord = {
    stationId: station.id,
    stationName: stationName || station.name.en,
    hourBucket,
    queryCount: nextCount,
    highDemand: nextCount >= 3,
    updatedAtMs: nowMs,
  };
  demandSignalStore.set(key, record);
  return record;
}

function normalizeLang(val: unknown): SupportedLang {
  if (val === 'mr' || val === 'hi' || val === 'en') return val;
  return 'en';
}

async function startServer() {
  const loadedMetroStations = loadMetroStations();
  const loadedPmpmlIndex = loadPmpmlIndex();
  console.log(
    `[TRANSIT LOADED] metroStations=${loadedMetroStations.length}, pmpmlStops=${Object.keys(loadedPmpmlIndex.stops).length}, pmpmlRoutes=${loadedPmpmlIndex.routes.length}`
  );

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Lightweight per-IP sliding-window rate limiter for /api/* to protect free-tier quotas from loops/abuse
  const RATE_WINDOW_MS = 60_000;
  const GENERAL_API_MAX_PER_MIN = 120;
  const HEAVY_API_MAX_PER_MIN = 30;
  const HEAVY_API_PATHS = new Set([
    '/plan',
    '/chat-plan',
    '/door-to-door',
    '/guide-sign',
    '/assistant',
    '/tts',
    '/stt',
    '/civic-brief',
    '/draft-complaint',
    '/places-autocomplete',
    '/geocode',
    '/transit-chat',
    '/search-updates',
    '/nearby-places',
  ]);
  const apiRateBuckets = new Map<string, number[]>();
  const pruneRateBuckets = (nowMs: number) => {
    if (apiRateBuckets.size < 500) return;
    for (const [key, stamps] of apiRateBuckets.entries()) {
      const fresh = stamps.filter((t) => nowMs - t < RATE_WINDOW_MS);
      if (fresh.length === 0) apiRateBuckets.delete(key);
      else apiRateBuckets.set(key, fresh);
    }
  };
  app.use('/api', (req, res, next) => {
    const nowMs = Date.now();
    pruneRateBuckets(nowMs);
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    const isHeavy = HEAVY_API_PATHS.has(req.path);
    const bucketKey = `${isHeavy ? 'heavy' : 'general'}:${ip}`;
    const limitMax = isHeavy ? HEAVY_API_MAX_PER_MIN : GENERAL_API_MAX_PER_MIN;
    const prev = apiRateBuckets.get(bucketKey) || [];
    const recent = prev.filter((t) => nowMs - t < RATE_WINDOW_MS);
    if (recent.length >= limitMax) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({
        error: 'Too many requests in a short window. Please wait a moment and try again.',
      });
    }
    recent.push(nowMs);
    apiRateBuckets.set(bucketKey, recent);
    return next();
  });

  const eventsWss = new WebSocketServer({ noServer: true });
  const broadcastEvent = (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload);
    for (const client of eventsWss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };
  const broadcastAlerts = () => {
    broadcastEvent({
      type: 'alerts:update',
      reports: getActiveSessionReports().filter((r) => r.moderationStatus !== 'hidden'),
    });
  };
  const dispatchOfficialReplyPush = async (reply: OfficialReplyRecord) => {
    broadcastEvent({
      type: 'reply:published',
      reply,
      replies: officialReplies,
    });
    const fcmKey = process.env.FCM_SERVER_KEY?.trim();
    if (!fcmKey) return;
    const targets = pushSubscriptions.filter(
      (sub) =>
        !sub.token.startsWith('ghartak_ws_') &&
        (sub.stationIds.length === 0 || sub.stationIds.includes(reply.stationId))
    );
    for (const sub of targets) {
      try {
        await fetch('https://fcm.googleapis.com/fcm/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `key=${fcmKey}`,
          },
          body: JSON.stringify({
            to: sub.token,
            notification: {
              title: `GharTak · Your report was heard (${reply.stationName})`,
              body:
                sub.lang === 'mr'
                  ? reply.messageMr
                  : sub.lang === 'hi'
                    ? reply.messageHi
                    : reply.messageEn,
            },
            data: {
              replyId: reply.id,
              stationId: reply.stationId,
              url: `/helpers?stationId=${encodeURIComponent(reply.stationId)}`,
            },
          }),
          signal: AbortSignal.timeout(3000),
        });
      } catch {
        // Non-fatal upstream FCM error; WS delivery already succeeded
      }
    }
  };

  // 1. Health check (Cloud Run readiness + model & Firestore mode telemetry)
  app.get('/api/health', (_req, res) => {
    const dataset = loadStationsDataset();
    const firestoreConfigured = Boolean(
      process.env.VITE_FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || FIREBASE_WEB_API_KEY
    );
    res.json({
      ok: true,
      service: 'ghartak-pune-metro-all-pune',
      region: 'asia-south1',
      firestoreMode: firestoreConfigured
        ? 'firestore-client-sync-with-session-fallback'
        : 'in-memory-session-with-3s-polling',
      models: {
        plan: 'gemini-4-hydrogen',
        sign: 'gemini-4-hydrogen',
        report: 'gemini-3.1-flash-lite',
        assistant: 'gemini-4-hydrogen',
        complaint: 'gemini-4-hydrogen',
        civicBrief: 'gemini-4-hydrogen',
        speak: 'gemini-3.8-flash-lite-tts',
        live: 'gemini-3.8-live',
        transcribe: 'gemini-3.5-transcribe',
      },
      transitEngine: {
        version: '2.0.0',
        lines: 3,
        totalStations: dataset.stations.length,
        pmpmlRoutes: 690,
        timetableOnly: true,
      },
      stationCount: dataset.stations.length,
      activeSessionAlerts: getActiveSessionReports().length,
      activeDemandSignals: getActiveDemandSignals().length,
      officialRepliesCount: officialReplies.length,
      transitSyncedAt: transitSnapshot.syncedAtIso,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      googleRoutesQuota: getGoogleRoutesQuotaStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Verified Pune Metro stations & RTA rules
  app.get('/api/stations', (_req, res) => {
    res.json(loadStationsDataset());
  });

  // 2b. Public read-only transit sync status (GTFS & Overpass OSM metadata cached on server)
  app.get('/api/transit/status', (_req, res) => {
    res.json(transitSnapshot);
  });

  // 2c. Public official agency replies ("Your reports were heard")
  app.get('/api/replies', (_req, res) => {
    res.json({ replies: officialReplies });
  });

  // 3. Active 30-minute reports (session store, polled every 3s as fallback)
  app.get('/api/reports', (_req, res) => {
    res.json({
      reports: getActiveSessionReports().filter((r) => r.moderationStatus !== 'hidden'),
      ttlMinutes: 30,
    });
  });

  // 3b. Anonymized implicit cold-start demand signals (/demand_signals)
  app.get('/api/demand-signals', (_req, res) => {
    res.json({
      signals: getActiveDemandSignals(),
      threshold: 3,
    });
  });

  // 4. Deterministic RTA Fair Fare calculator endpoint
  app.get('/api/fare', (req, res) => {
    const km = Number(req.query.distanceKm ?? 2.0);
    const isAfterMidnight =
      req.query.afterMidnight === undefined
        ? isNightWindowIST()
        : req.query.afterMidnight === 'true';
    const lang = normalizeLang(req.query.lang);
    res.json(fareCalc(km, isAfterMidnight, lang));
  });

  // 4a. Verified Pune Metro schedule (deterministic, timetable-based)
  app.get('/api/metro/schedule', (req, res) => {
    const result = getMetroSchedule({
      from: String(req.query.from ?? ''),
      to: String(req.query.to ?? ''),
      lang: normalizeLang(req.query.lang) as TransitLang,
      timeIST: typeof req.query.timeIST === 'string' ? req.query.timeIST : null,
    });
    if (!result.ok) {
      const status = result.code === 'NOT_FOUND' ? 404 : 400;
      return res.status(status).json({ error: result.error, code: result.code, fallbackUsed: false });
    }
    return res.json(result.data);
  });

  // 4b. Map payload: all three lines, ordered stations, colour variables
  app.get('/api/metro/map', (_req, res) => {
    res.json(getMapPayload());
  });

  // 4c. Verified PMPML route lookup (station, destination text or bus number)
  app.get('/api/pmpml/search', (req, res) => {
    const result = findPmpmlBuses({
      stationId: typeof req.query.station === 'string' ? req.query.station : null,
      originText: typeof req.query.origin === 'string' ? req.query.origin : null,
      destinationText: typeof req.query.to === 'string' ? req.query.to : null,
      busNumber: typeof req.query.bus === 'string' ? req.query.bus : null,
      routeId: typeof req.query.routeId === 'string' ? req.query.routeId : null,
      lang: normalizeLang(req.query.lang) as TransitLang,
    });
    if (!result.ok) {
      const status = result.code === 'NOT_FOUND' ? 404 : 400;
      return res.status(status).json({ error: result.error, code: result.code, fallbackUsed: false });
    }
    return res.json(result.data);
  });

  // 4d. Live PMPML bus vehicle positions (Reclaim Pune live feed + GTFS real-time interpolation fallback)
  app.get('/api/pmpml/live', async (req, res) => {
    try {
      const routeNumber = typeof req.query.route === 'string' ? req.query.route.trim() : null;
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      const south = Number(req.query.south);
      const west = Number(req.query.west);
      const north = Number(req.query.north);
      const east = Number(req.query.east);
      const limit = Number(req.query.limit) || 260;
      const center =
        Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
      const bounds =
        Number.isFinite(south) &&
        Number.isFinite(west) &&
        Number.isFinite(north) &&
        Number.isFinite(east)
          ? { south, west, north, east }
          : null;
      const feed = await getLivePmpmlBuses({ center, bounds, routeNumber, limit });
      const normalizedBuses = feed.buses.map((b) => ({
        ...b,
        vehicleNumber: b.registration,
        destinationName: b.headsign,
      }));
      return res.json({
        route: routeNumber ?? '',
        source: feed.source,
        totalActiveCount: feed.totalActiveCount,
        vehicles: normalizedBuses,
        buses: normalizedBuses,
        updatedAtIso: feed.updatedAtIso,
        serverNowMs: feed.serverNowMs,
      });
    } catch (err) {
      return res.json({
        route: '',
        source: 'gtfs_schedule_realtime',
        totalActiveCount: 0,
        vehicles: [],
        buses: [],
        note: err instanceof Error ? err.message : 'Live bus feed temporarily unavailable',
        updatedAtIso: new Date().toISOString(),
        serverNowMs: Date.now(),
      });
    }
  });

  // 4d-2. Official PMPML GTFS route shape + ordered stops
  app.get('/api/pmpml/route/:routeNumber', (req, res) => {
    const explicitRouteId =
      typeof req.query.routeId === 'string' && req.query.routeId.trim().length > 0
        ? req.query.routeId.trim()
        : null;
    const detail = getPmpmlRouteDetail(req.params.routeNumber, { routeId: explicitRouteId });
    if (!detail) {
      return res.status(404).json({ error: `PMPML route ${req.params.routeNumber} not found in GTFS dataset.` });
    }
    return res.json({
      ...detail,
      frequencyText: detail.frequencyMin ? `Every ~${detail.frequencyMin} min` : undefined,
      polyline: detail.shape.map(([lat, lng]) => ({ lat, lng })),
    });
  });

  // 4d-2b. Official PMPML GTFS left/right road-side bus stops inside zoomed-in viewport
  app.get('/api/pmpml/stops', (req, res) => {
    const south = Number(req.query.south);
    const west = Number(req.query.west);
    const north = Number(req.query.north);
    const east = Number(req.query.east);
    const limit = Number(req.query.limit) || 220;
    if (
      !Number.isFinite(south) ||
      !Number.isFinite(west) ||
      !Number.isFinite(north) ||
      !Number.isFinite(east)
    ) {
      return res.status(400).json({ error: 'Valid south, west, north, east bounds are required.', stops: [] });
    }
    const stops = getPmpmlStopsInBounds({ south, west, north, east }, limit);
    return res.json({ stops });
  });

  // 4d-3. Google Places (New) Autocomplete & Details for Pune destinations/origins
  app.get('/api/places/autocomplete', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      return res.json({ suggestions: [], quotaExceeded: false });
    }
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const center = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    const sessionToken =
      typeof req.query.sessionToken === 'string' ? req.query.sessionToken.trim() : null;
    const result = await placesAutocompletePune(q, center, sessionToken);
    return res.json(result);
  });

  app.get('/api/places/details', async (req, res) => {
    const placeId = typeof req.query.placeId === 'string' ? req.query.placeId.trim() : '';
    const fallbackText = typeof req.query.text === 'string' ? req.query.text.trim() : undefined;
    if (!placeId) {
      return res.status(400).json({ error: 'placeId is required.' });
    }
    const details = await placeDetailsPune(placeId, fallbackText);
    if (!details) {
      return res.status(404).json({ error: 'Could not resolve selected place coordinates.' });
    }
    return res.json(details);
  });

  // 4e. Pune RTA auto fare (distance mode OR point-to-point mode)
  app.post('/api/fare/auto', async (req, res) => {
    const body = req.body ?? {};
    const result = await calculateAutoFare({
      distanceKm: typeof body.distanceKm === 'number' ? body.distanceKm : null,
      fromStationId: typeof body.fromStationId === 'string' ? body.fromStationId : null,
      destinationText: typeof body.destinationText === 'string' ? body.destinationText : null,
      timeIST: typeof body.timeIST === 'string' ? body.timeIST : null,
      luggageCount: typeof body.luggageCount === 'number' ? body.luggageCount : 0,
      lang: normalizeLang(body.lang) as TransitLang,
    });
    if (!result.ok) {
      const status = result.code === 'NOT_FOUND' ? 404 : 400;
      return res.status(status).json({ error: result.error, code: result.code, fallbackUsed: false });
    }
    return res.json(result.data);
  });

  // 4f. Active 30-minute alerts for a station / exit (server-filtered)
  app.get('/api/alerts', (req, res) => {
    res.json({
      alerts: getLiveAlerts(
        {
          stationId: typeof req.query.station === 'string' ? req.query.station : null,
          exitNumber: typeof req.query.exit === 'string' ? req.query.exit : null,
          lang: normalizeLang(req.query.lang) as TransitLang,
        },
        getActiveSessionReports()
      ),
      ttlMinutes: 30,
    });
  });

  // 4g. Live GTFS-RT / Timetable-projected Metro train tracker
  app.get('/api/metro/live-trains', async (req, res) => {
    const rawLine = typeof req.query.line === 'string' ? req.query.line.toLowerCase() : null;
    const lineId = rawLine === 'pink' || rawLine === 'purple' || rawLine === 'aqua' ? rawLine : null;
    const timeIST = typeof req.query.timeIST === 'string' ? req.query.timeIST : null;
    const preview = req.query.preview === '1' || req.query.preview === 'true';
    const feed = await getLiveMetroTrains({ lineId, timeIST, preview });
    return res.json(feed);
  });

  // 4h. Geocode a Pune street/locality & find nearest Metro + PMPML routes
  app.post('/api/geocode', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (query.length < 2 || query.length > 140) {
      return res.status(400).json({ error: 'Provide a Pune street or place name (2–140 chars).' });
    }
    const geo = await geocodePune(query);
    if (!geo) {
      return res.status(404).json({ error: `Could not locate "${query}" in Pune.` });
    }
    const openStations = getAllLine3Stations().filter((s) => s.status === 'OPEN');
    let nearest = openStations[0];
    let minKm = Number.POSITIVE_INFINITY;
    for (const st of openStations) {
      const km = haversineKm(geo.lat, geo.lng, st.lat, st.lng);
      if (km < minKm) {
        minKm = km;
        nearest = st;
      }
    }
    const buses = findPmpmlBuses({ stationId: nearest.id, destinationText: query });
    return res.json({
      location: geo,
      nearestStation: {
        id: nearest.id,
        name: nearest.name.en,
        lineId: nearest.lineId,
        distanceKm: Number(minKm.toFixed(2)),
      },
      pmpmlMatches: buses.ok ? buses.data.matches.slice(0, 6) : [],
    });
  });

  // 4i. Reverse geocode live rider GPS to Pune street, nearest station across all 3 lines, and next live train
  app.post('/api/reverse-geocode', async (req, res) => {
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Valid lat and lng numbers are required.' });
    }
    const rev = await reverseGeocodePune({ lat, lng });
    const openStations = getAllLine3Stations().filter((s) => s.status === 'OPEN');
    let nearest = openStations[0];
    let minKm = Number.POSITIVE_INFINITY;
    for (const st of openStations) {
      const km = haversineKm(lat, lng, st.lat, st.lng);
      if (km < minKm) {
        minKm = km;
        nearest = st;
      }
    }
    const trainsFeed = await getLiveMetroTrains({ lineId: null });
    const nextTrain = trainsFeed.trains.find(
      (t) => t.nextStationId === nearest.id || t.fromStationId === nearest.id
    );
    const buses = findPmpmlBuses({ stationId: nearest.id });
    return res.json({
      streetLabel: rev.streetLabel,
      areaLabel: rev.areaLabel,
      source: rev.source,
      quotaExceeded: Boolean(rev.quotaExceeded),
      nearestStation: {
        id: nearest.id,
        name: nearest.name.en,
        lineId: nearest.lineId,
        distanceKm: Number(minKm.toFixed(2)),
      },
      nextTrain: nextTrain ?? null,
      trainsSource: trainsFeed.source,
      pmpmlCount: buses.ok ? buses.data.matches.length : 0,
    });
  });

  // 4j. Rider Push Notification subscriptions (FCM + WS fallback, zero PII)
  app.get('/api/notifications/status', (_req, res) => {
    res.json({
      activeSubscribers: pushSubscriptions.length,
      fcmServerConfigured: Boolean(process.env.FCM_SERVER_KEY?.trim()),
      wsPushActive: true,
    });
  });

  app.post('/api/notifications/subscribe', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim().slice(0, 400) : '';
    if (token.length < 8) {
      return res.status(400).json({ error: 'Valid push subscription token is required.' });
    }
    const lang = normalizeLang(req.body?.lang);
    const stationIds = Array.isArray(req.body?.stationIds)
      ? req.body.stationIds.filter((s: unknown): s is string => typeof s === 'string').slice(0, 25)
      : [];
    const browserPushEnabled = Boolean(req.body?.browserPushEnabled);
    const existing = pushSubscriptions.find((s) => s.token === token);
    if (existing) {
      existing.lang = lang;
      existing.stationIds = stationIds;
      existing.browserPushEnabled = browserPushEnabled;
      return res.json({ subscription: existing, updated: true });
    }
    const created: PushSubscriptionRecord = {
      id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      token,
      stationIds,
      lang,
      browserPushEnabled,
      createdAtIso: new Date().toISOString(),
    };
    pushSubscriptions = [created, ...pushSubscriptions].slice(0, 500);
    return res.status(201).json({ subscription: created });
  });

  app.delete('/api/notifications/subscribe/:subId', (req, res) => {
    const id = req.params.subId;
    pushSubscriptions = pushSubscriptions.filter((s) => s.id !== id && s.token !== id);
    return res.json({ removed: true });
  });

  // 5. PLAN Trip (Gemini 4 Hydrogen, ThinkingLevel.MEDIUM + model & verified fallback)
  app.post('/api/plan', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (query.length < 2 || query.length > 300) {
        return res.status(400).json({ error: 'Please enter a destination or route between 2 and 300 characters.' });
      }
      const lang = normalizeLang(req.body?.lang);
      const extraHelp = Boolean(req.body?.extraHelp);
      const nightMode = Boolean(req.body?.nightMode);

      const clientAlerts = Array.isArray(req.body?.activeAlerts)
        ? (req.body.activeAlerts as LiveReportRecord[])
        : [];
      const mergedAlerts = filterActiveReports(
        [...clientAlerts, ...getActiveSessionReports()],
        Date.now()
      );

      const rawCoords = req.body?.userCoords;
      const userCoords =
        rawCoords &&
        typeof rawCoords.lat === 'number' &&
        typeof rawCoords.lng === 'number' &&
        Number.isFinite(rawCoords.lat) &&
        Number.isFinite(rawCoords.lng)
          ? { lat: rawCoords.lat, lng: rawCoords.lng }
          : null;
      const rawDestCoords = req.body?.destinationCoords;
      const destinationCoords =
        rawDestCoords &&
        typeof rawDestCoords.lat === 'number' &&
        typeof rawDestCoords.lng === 'number' &&
        Number.isFinite(rawDestCoords.lat) &&
        Number.isFinite(rawDestCoords.lng)
          ? { lat: rawDestCoords.lat, lng: rawDestCoords.lng }
          : null;
      const originText =
        typeof req.body?.originText === 'string' && req.body.originText.trim().length > 0
          ? req.body.originText.trim()
          : undefined;
      const luggageCount =
        typeof req.body?.luggageCount === 'number' && Number.isFinite(req.body.luggageCount)
          ? req.body.luggageCount
          : undefined;
      const rawPreference = req.body?.preference;
      const preference =
        rawPreference === 'fastest' ||
        rawPreference === 'fewest-transfers' ||
        rawPreference === 'least-walking'
          ? rawPreference
          : undefined;

      const clientKey =
        (typeof req.body?.deviceId === 'string' && req.body.deviceId.trim()) ||
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : req.ip || 'anon');

      const { plan, replyText, structuredPlan } = await handleChatPlan({
        query,
        lang,
        userCoords,
        destinationCoords,
        originText,
        luggageCount,
        extraHelp,
        nightMode,
        preference,
        clientKey,
        activeAlerts: mergedAlerts,
      });

      if (structuredPlan?.metroLeg?.alightingStation?.id) {
        recordDemandSignal(
          structuredPlan.metroLeg.alightingStation.id,
          structuredPlan.metroLeg.alightingStation.name
        );
      } else if (plan.destination_station?.id) {
        recordDemandSignal(plan.destination_station.id, plan.destination_station.name);
      } else {
        const lookup = stationLookup(query);
        if (lookup.station) {
          recordDemandSignal(lookup.station.id, lookup.station.name.en);
        }
      }

      return res.json({
        plan,
        replyText,
        structuredPlan,
        demandSignals: getActiveDemandSignals(),
      });
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to generate trip plan.');
      console.error('[/api/plan] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 5a. Streaming PLAN Trip (real stage-by-stage NDJSON progress for smooth 0-100% loader)
  app.post('/api/plan/stream', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (query.length < 2 || query.length > 300) {
        return res.status(400).json({ error: 'Please enter a destination or route between 2 and 300 characters.' });
      }
      const lang = normalizeLang(req.body?.lang);
      const extraHelp = Boolean(req.body?.extraHelp);
      const nightMode = Boolean(req.body?.nightMode);

      const clientAlerts = Array.isArray(req.body?.activeAlerts)
        ? (req.body.activeAlerts as LiveReportRecord[])
        : [];
      const mergedAlerts = filterActiveReports(
        [...clientAlerts, ...getActiveSessionReports()],
        Date.now()
      );

      const rawCoords = req.body?.userCoords;
      const userCoords =
        rawCoords &&
        typeof rawCoords.lat === 'number' &&
        typeof rawCoords.lng === 'number' &&
        Number.isFinite(rawCoords.lat) &&
        Number.isFinite(rawCoords.lng)
          ? { lat: rawCoords.lat, lng: rawCoords.lng }
          : null;
      const rawDestCoords = req.body?.destinationCoords;
      const destinationCoords =
        rawDestCoords &&
        typeof rawDestCoords.lat === 'number' &&
        typeof rawDestCoords.lng === 'number' &&
        Number.isFinite(rawDestCoords.lat) &&
        Number.isFinite(rawDestCoords.lng)
          ? { lat: rawDestCoords.lat, lng: rawDestCoords.lng }
          : null;
      const originText =
        typeof req.body?.originText === 'string' && req.body.originText.trim().length > 0
          ? req.body.originText.trim()
          : undefined;
      const luggageCount =
        typeof req.body?.luggageCount === 'number' && Number.isFinite(req.body.luggageCount)
          ? req.body.luggageCount
          : undefined;
      const rawPreference = req.body?.preference;
      const preference =
        rawPreference === 'fastest' ||
        rawPreference === 'fewest-transfers' ||
        rawPreference === 'least-walking'
          ? rawPreference
          : undefined;

      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const writeLine = (obj: unknown) => {
        if (!res.writableEnded) {
          res.write(`${JSON.stringify(obj)}\n`);
        }
      };

      const clientKey =
        (typeof req.body?.deviceId === 'string' && req.body.deviceId.trim()) ||
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : req.ip || 'anon');

      try {
        const { plan, replyText, structuredPlan } = await handleChatPlan({
          query,
          lang,
          userCoords,
          destinationCoords,
          originText,
          luggageCount,
          extraHelp,
          nightMode,
          preference,
          clientKey,
          activeAlerts: mergedAlerts,
          onStage: ({ pct, step }) => {
            writeLine({ type: 'progress', pct, step });
          },
        });

        if (structuredPlan?.metroLeg?.alightingStation?.id) {
          recordDemandSignal(
            structuredPlan.metroLeg.alightingStation.id,
            structuredPlan.metroLeg.alightingStation.name
          );
        } else if (plan.destination_station?.id) {
          recordDemandSignal(plan.destination_station.id, plan.destination_station.name);
        } else {
          const lookup = stationLookup(query);
          if (lookup.station) {
            recordDemandSignal(lookup.station.id, lookup.station.name.en);
          }
        }

        writeLine({
          type: 'result',
          payload: {
            plan,
            replyText,
            structuredPlan,
            demandSignals: getActiveDemandSignals(),
          },
        });
        return res.end();
      } catch (err) {
        const message = formatGeminiError(err, 'Failed to generate trip plan.');
        console.error('[/api/plan/stream] Error:', message);
        writeLine({ type: 'error', error: message });
        return res.end();
      }
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to generate trip plan.');
      console.error('[/api/plan/stream] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 5b. Unified Omnipresent Taku AI Orchestrator across Voice / Camera / Map / Reports / Desk
  app.post('/api/assistant', async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (prompt.length < 2 || prompt.length > 400) {
        return res.status(400).json({ error: 'Please provide a command or question between 2 and 400 characters.' });
      }
      const lang = normalizeLang(req.body?.lang);
      const currentView = typeof req.body?.currentView === 'string' ? req.body.currentView : 'home';
      const extraHelp = Boolean(req.body?.extraHelp);
      const nightMode = Boolean(req.body?.nightMode);
      const selectedStationId =
        typeof req.body?.selectedStationId === 'string' ? req.body.selectedStationId : 'hinjawadi-ph1';
      const targetStationId =
        typeof req.body?.targetStationId === 'string' ? req.body.targetStationId : selectedStationId;

      const clientAlerts = Array.isArray(req.body?.activeAlerts)
        ? (req.body.activeAlerts as LiveReportRecord[])
        : [];
      const mergedAlerts = filterActiveReports(
        [...clientAlerts, ...getActiveSessionReports()],
        Date.now()
      );

      const rawCoords = req.body?.userCoords;
      const userCoords =
        rawCoords &&
        typeof rawCoords.lat === 'number' &&
        typeof rawCoords.lng === 'number' &&
        Number.isFinite(rawCoords.lat) &&
        Number.isFinite(rawCoords.lng)
          ? { lat: rawCoords.lat, lng: rawCoords.lng }
          : null;
      const originText =
        typeof req.body?.originText === 'string' && req.body.originText.trim().length > 0
          ? req.body.originText.trim()
          : undefined;
      const streetLabel = typeof req.body?.streetLabel === 'string' ? req.body.streetLabel.trim() : undefined;
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history = rawHistory
        .filter(
          (item: unknown): item is { role: 'user' | 'assistant'; text: string } =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as { role?: string }).role === 'user' || (item as { role?: string }).role === 'assistant') &&
            typeof (item as { text?: string }).text === 'string'
        )
        .slice(-12);
      const activeTripSummary =
        typeof req.body?.activeTripSummary === 'string'
          ? req.body.activeTripSummary.trim().slice(0, 400)
          : undefined;

      const result = await orchestrateAssistant({
        prompt,
        currentView,
        lang,
        extraHelp,
        nightMode,
        selectedStationId,
        targetStationId,
        userCoords,
        streetLabel,
        activeAlerts: mergedAlerts,
        officialRepliesCount: officialReplies.length,
        history,
        activeTripSummary,
      });

      const planAct = result.actions.find((a) => a.type === 'PLAN_ROUTE');
      const fallbackTrip = extractDestinationFallback(prompt);
      const isPureFollowUp =
        Boolean(activeTripSummary) &&
        /\b(which exit|which platform|which floor|what floor|how much|fare|next train|timing|status|why|lift|escalator|night surcharge|rta|alert|problem|delay)\b/i.test(
          prompt
        ) &&
        !/\b(to|reach|go to|take me|route to|from .+ to)\b/i.test(prompt);

      const shouldAutoPlan =
        Boolean(planAct) ||
        (result.actions.length === 0 &&
          fallbackTrip.isTripIntent &&
          Boolean(fallbackTrip.destinationQuery) &&
          !isPureFollowUp &&
          !/\b(camera|guide|sign|report|complaint|map|satellite|bus list|pmpml|help|hello|hi|namaste)\b/i.test(
            prompt
          ));

      if (shouldAutoPlan) {
        const destQ =
          (planAct?.to && planAct.to.trim()) ||
          fallbackTrip.destinationQuery ||
          prompt;
        const fromQ =
          (planAct?.from && planAct.from.trim()) ||
          fallbackTrip.originText ||
          originText;
        const planQuery = fromQ ? `${fromQ} to ${destQ}` : destQ;

        const planned = await handleChatPlan({
          query: planQuery,
          lang,
          userCoords,
          originText: fromQ,
          extraHelp,
          nightMode,
          activeAlerts: mergedAlerts,
        });

        if (planned.structuredPlan?.status === 'ok') {
          if (planned.structuredPlan.metroLeg?.alightingStation?.id) {
            recordDemandSignal(
              planned.structuredPlan.metroLeg.alightingStation.id,
              planned.structuredPlan.metroLeg.alightingStation.name
            );
          }
          const filteredActions = result.actions.filter((a) => a.type !== 'PLAN_ROUTE');
          if (
            planned.structuredPlan.metroLeg?.alightingStation?.id &&
            !filteredActions.some((a) => a.type === 'FOCUS_STATION')
          ) {
            filteredActions.push({
              type: 'FOCUS_STATION',
              stationId: planned.structuredPlan.metroLeg.alightingStation.id,
              setAsTarget: true,
            });
          }
          return res.json({
            spoken_reply: result.spoken_reply || planned.replyText,
            actions: filteredActions,
            planPayload: {
              plan: planned.plan,
              structuredPlan: planned.structuredPlan,
              replyText: planned.replyText,
              query: planQuery,
            },
          });
        }

        return res.json({
          spoken_reply: planned.replyText || result.spoken_reply,
          actions: [],
        });
      }

      return res.json(result);
    } catch (err) {
      const message = formatGeminiError(err, 'Assistant orchestration temporarily unavailable.');
      console.error('[/api/assistant] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 5a. Voice / text transit query — Gemini function calling over the deterministic engine
  app.post('/api/voice-query', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (query.length < 2 || query.length > 400) {
        return res
          .status(400)
          .json({ error: 'Please provide a question between 2 and 400 characters.' });
      }
      const lang = normalizeLang(req.body?.lang);
      const clientAlerts = Array.isArray(req.body?.activeAlerts)
        ? (req.body.activeAlerts as LiveReportRecord[])
        : [];
      const mergedAlerts = filterActiveReports(
        [...clientAlerts, ...getActiveSessionReports()],
        Date.now()
      );

      const rawCoords = req.body?.userCoords;
      const userCoords =
        rawCoords &&
        typeof rawCoords.lat === 'number' &&
        typeof rawCoords.lng === 'number' &&
        Number.isFinite(rawCoords.lat) &&
        Number.isFinite(rawCoords.lng)
          ? { lat: rawCoords.lat, lng: rawCoords.lng }
          : null;

      const result = await answerTransitQuery({
        query,
        lang,
        timeIST: typeof req.body?.timeIST === 'string' ? req.body.timeIST : null,
        activeAlerts: mergedAlerts,
        fromStationId:
          typeof req.body?.fromStationId === 'string' ? req.body.fromStationId : null,
        userCoords,
      });

      return res.json(result);
    } catch (err) {
      const message = formatGeminiError(err, 'Transit query temporarily unavailable.');
      console.error('[/api/voice-query] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 6. REPORT a problem (Gemini 3.5 Flash Lite, ThinkingLevel.MINIMAL + 30-min ephemeral report + helper stats)
  app.post('/api/report', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const stationHint = typeof req.body?.station === 'string' ? req.body.station.trim() : '';
      const exitHint = typeof req.body?.exit === 'string' ? req.body.exit.trim() : '';
      const typeHint = typeof req.body?.type === 'string' ? (req.body.type as ProblemType) : undefined;
      const waitMinutesRaw = Number(req.body?.waitMinutes);
      const waitMinutes = Number.isFinite(waitMinutesRaw) && waitMinutesRaw > 0 ? Math.min(120, Math.round(waitMinutesRaw)) : undefined;
      const lang = normalizeLang(req.body?.lang);

      if (!text && !typeHint) {
        return res.status(400).json({ error: 'Provide either a problem chip type or a short description.' });
      }

      const actorKey = reportActorKey(req);
      const rateNow = Date.now();
      if (
        isRateLimited(reportRateBuckets, actorKey, REPORT_RATE_WINDOW_MS, REPORT_MAX_PER_DEVICE_WINDOW, rateNow) ||
        isRateLimited(reportRateBuckets, `ip:${clientIp(req)}`, REPORT_RATE_WINDOW_MS, REPORT_MAX_PER_IP_WINDOW, rateNow)
      ) {
        return res.status(429).json({
          error: 'Too many reports in a short time. Please wait a few minutes and try again.',
        });
      }

      const rawText = text || `${typeHint ?? 'OTHER'} reported at ${stationHint || 'station'} ${exitHint}`.trim();
      const parsed = await parseReport({
        text: rawText.slice(0, 280),
        station: stationHint,
        exit: exitHint,
        type: typeHint,
        lang,
      });

      const station = stationLookup(parsed.stationId).station;
      const nowMs = Date.now();
      const stationLabel = station?.name.en ?? parsed.station;
      // Never trust a client-supplied "verified" flag: recompute the real
      // distance from the submitted GPS coordinates to the station.
      const userLatRaw = Number(req.body?.userLat);
      const userLngRaw = Number(req.body?.userLng);
      const hasUserCoords =
        Number.isFinite(userLatRaw) &&
        Number.isFinite(userLngRaw) &&
        Math.abs(userLatRaw) <= 90 &&
        Math.abs(userLngRaw) <= 180;
      const serverDistanceKm =
        hasUserCoords && station ? haversineKm(userLatRaw, userLngRaw, station.lat, station.lng) : null;
      const verifiedProximity = serverDistanceKm !== null && serverDistanceKm <= VERIFIED_RADIUS_KM;
      const distanceMeters = serverDistanceKm !== null ? Math.round(serverDistanceKm * 1000) : 1800;

      const moderationStatus: LiveReportRecord['moderationStatus'] = !parsed.plausible
        ? 'hidden'
        : verifiedProximity
          ? 'kept'
          : 'unsure';

      // Same device re-reporting the same issue at the same exit within the
      // 30-minute window is corroboration of the existing report, not a new one.
      const duplicate = getActiveSessionReports().find(
        (r) =>
          r.stationId === parsed.stationId &&
          r.problemType === parsed.type &&
          r.exit === parsed.exit &&
          reportCreators.get(r.id) === actorKey
      );
      if (duplicate) {
        const confirmers = reportConfirmers.get(duplicate.id) ?? new Set<string>();
        const creatorKey = reportCreators.get(duplicate.id);
        if (creatorKey) confirmers.add(creatorKey);
        const before = confirmers.size;
        confirmers.add(actorKey);
        reportConfirmers.set(duplicate.id, confirmers);
        if (confirmers.size > before) {
          duplicate.confirmations = Math.min(500, duplicate.confirmations + 1);
          serverHelperActionsCount += 1;
          if (duplicate.moderationStatus === 'unsure' && confirmers.size >= 2) {
            duplicate.moderationStatus = 'kept';
          }
          broadcastAlerts();
        }
        return res.status(200).json({
          report: duplicate,
          deduped: true,
          helperStats: computeHelperStats(serverHelperActionsCount, getActiveSessionReports()),
        });
      }

      if (moderationStatus === 'kept') autoKeptCount += 1;
      if (moderationStatus === 'hidden') autoHiddenCount += 1;

      const newReport: LiveReportRecord = {
        id: `rep-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        stationId: parsed.stationId,
        stationName: stationLabel,
        station: stationLabel,
        exit: parsed.exit,
        problemType: parsed.type,
        type: parsed.type,
        summary: waitMinutes ? `${parsed.text} (~${waitMinutes} min wait)` : parsed.text,
        text: parsed.text,
        waitMinutes,
        moderationStatus,
        distanceMeters,
        geminiCheckNote: !parsed.plausible
          ? '× looks like spam'
          : verifiedProximity
            ? '✓ makes sense'
            : '? outside immediate radius',
        lang,
        confirmations: 1,
        createdAtMs: nowMs,
        expiresAtMs: nowMs + THIRTY_MINUTES_MS,
        lat: station?.lat ?? 18.5922,
        lng: station?.lng ?? 73.7512,
        verifiedProximity,
        source: 'session',
      };

      if (!parsed.plausible) {
        moderationQueue = [newReport, ...moderationQueue].slice(0, 40);
        return res.status(400).json({
          error: 'Could not verify this as a transit exit report. Please pick a station and describe the issue clearly.',
          parsed,
        });
      }

      if (moderationStatus === 'unsure') {
        moderationQueue = [newReport, ...moderationQueue].slice(0, 40);
      }

      sessionReports = [newReport, ...getActiveSessionReports()].slice(0, 50);
      reportCreators.set(newReport.id, actorKey);
      reportConfirmers.set(newReport.id, new Set([actorKey]));
      pruneReportActorMaps();
      serverHelperActionsCount += 1;
      broadcastAlerts();

      return res.status(201).json({
        report: newReport,
        parsed,
        helperStats: computeHelperStats(serverHelperActionsCount, getActiveSessionReports()),
      });
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to parse commuter report.');
      console.error('[/api/report] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 6b. Confirm an existing session report (+1 rider verification)
  const handleConfirmReport = (req: express.Request, res: express.Response) => {
    const id = req.params.id;
    const actorKey = reportActorKey(req);
    if (
      isRateLimited(confirmRateBuckets, actorKey, CONFIRM_RATE_WINDOW_MS, CONFIRM_MAX_PER_DEVICE_WINDOW, Date.now())
    ) {
      return res.status(429).json({ error: 'Too many confirmations in a short time. Please wait a few minutes.' });
    }
    const active = getActiveSessionReports();
    const target = active.find((r) => r.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Report not found or already expired.' });
    }
    const confirmers = reportConfirmers.get(id) ?? new Set<string>();
    const creatorKey = reportCreators.get(id);
    if (creatorKey) confirmers.add(creatorKey);
    if (confirmers.has(actorKey)) {
      // One confirmation per device per report — repeat taps cannot inflate counts.
      reportConfirmers.set(id, confirmers);
      return res.json({
        report: target,
        alreadyConfirmed: true,
        helperStats: computeHelperStats(serverHelperActionsCount, getActiveSessionReports()),
      });
    }
    confirmers.add(actorKey);
    reportConfirmers.set(id, confirmers);
    target.confirmations = Math.min(500, target.confirmations + 1);
    serverHelperActionsCount += 1;
    if (target.moderationStatus === 'unsure' && confirmers.size >= 2) {
      // A second distinct device corroborated it — promote to trusted.
      target.moderationStatus = 'kept';
    }
    broadcastAlerts();
    return res.json({
      report: target,
      helperStats: computeHelperStats(serverHelperActionsCount, getActiveSessionReports()),
    });
  };
  app.post('/api/reports/:id/confirm', handleConfirmReport);
  app.post('/api/report/:id/confirm', handleConfirmReport);

  // 6c. Mark an alert as resolved ("Autos here now")
  app.post('/api/report/:id/resolve', (req, res) => {
    const id = req.params.id;
    const actorKey = reportActorKey(req);
    if (
      isRateLimited(confirmRateBuckets, actorKey, CONFIRM_RATE_WINDOW_MS, CONFIRM_MAX_PER_DEVICE_WINDOW, Date.now())
    ) {
      return res.status(429).json({ error: 'Too many actions in a short time. Please wait a few minutes.' });
    }
    const active = getActiveSessionReports();
    const target = active.find((r) => r.id === id);
    serverHelperActionsCount += 1;
    if (target) {
      sessionReports = sessionReports.filter((r) => r.id !== id);
      reportCreators.delete(id);
      reportConfirmers.delete(id);
      broadcastAlerts();
    }
    return res.json({
      resolvedId: id,
      status: 'autos_available',
      helperStats: computeHelperStats(serverHelperActionsCount, getActiveSessionReports()),
    });
  });

  // 7. GUIDE — Spatial Context Fusion Sign Reader (Gemini 4 Hydrogen, ThinkingLevel.LOW; memory-only)
  app.post('/api/sign', upload.single('image'), async (req, res) => {
    try {
      const lang = normalizeLang(req.body?.lang);
      const extraHelp = req.body?.extraHelp === 'true' || req.body?.extraHelp === true;
      const nightMode = req.body?.nightMode === 'true' || req.body?.nightMode === true;
      const stationId = typeof req.body?.stationId === 'string' ? req.body.stationId : undefined;
      const modeRaw = typeof req.body?.mode === 'string' ? req.body.mode : 'sign';
      const mode: 'sign' | 'ticket' | 'notice' =
        modeRaw === 'ticket' ? 'ticket' : modeRaw === 'notice' ? 'notice' : 'sign';
      const signTextFallback =
        typeof req.body?.signText === 'string' ? req.body.signText.trim().slice(0, 300) : undefined;

      let imageBase64: string | undefined;
      let mimeType: string | undefined;

      if (req.file?.buffer) {
        imageBase64 = req.file.buffer.toString('base64');
        mimeType = req.file.mimetype || 'image/jpeg';
      } else if (typeof req.body?.imageBase64 === 'string' && req.body.imageBase64.length > 20) {
        imageBase64 = req.body.imageBase64.replace(/^data:image\/\w+;base64,/, '');
        mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'image/jpeg';
      }

      if (!imageBase64 && !signTextFallback) {
        return res.status(400).json({ error: 'Provide a blurred station sign photo or sign text.' });
      }

      let clientAlerts: LiveReportRecord[] = [];
      if (typeof req.body?.activeAlerts === 'string' && req.body.activeAlerts.trim()) {
        try {
          const parsed = JSON.parse(req.body.activeAlerts);
          if (Array.isArray(parsed)) clientAlerts = parsed as LiveReportRecord[];
        } catch {
          // Ignore malformed JSON string
        }
      } else if (Array.isArray(req.body?.activeAlerts)) {
        clientAlerts = req.body.activeAlerts as LiveReportRecord[];
      }

      const mergedAlerts = filterActiveReports(
        [...clientAlerts, ...getActiveSessionReports()],
        Date.now()
      );

      const activeTripSummary =
        typeof req.body?.activeTripSummary === 'string'
          ? req.body.activeTripSummary.trim().slice(0, 420)
          : undefined;

      const result = await analyzeSign({
        imageBase64,
        mimeType,
        signTextFallback,
        stationId,
        activeTripSummary,
        mode,
        lang,
        extraHelp,
        nightMode,
        activeAlerts: mergedAlerts,
      });

      return res.json({ guide: result });
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to analyze station sign.');
      console.error('[/api/sign] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 8. User-Sent Civic Complaint Drafter (Gemini 4 Hydrogen)
  app.post('/api/complaint', async (req, res) => {
    try {
      const lang = normalizeLang(req.body?.lang);
      const stationId = typeof req.body?.stationId === 'string' ? req.body.stationId.trim() : undefined;
      const matchedStation = stationId ? getStationById(stationId) : null;
      const station =
        typeof req.body?.station === 'string' && req.body.station.trim()
          ? req.body.station.trim().slice(0, 120)
          : matchedStation?.name.en || 'Hinjawadi Phase I';
      const exit =
        typeof req.body?.exit === 'string' && req.body.exit.trim()
          ? req.body.exit.trim().slice(0, 64)
          : matchedStation?.exits[0] || 'Exit 2';
      const problemType = (
        typeof req.body?.problemType === 'string' ? req.body.problemType : 'NO_AUTOS'
      ) as ProblemType;
      const count = Math.max(1, Math.min(500, Number(req.body?.count) || 2));
      const timeWindow =
        typeof req.body?.timeWindow === 'string' && req.body.timeWindow.trim()
          ? req.body.timeWindow.trim().slice(0, 80)
          : 'Last 30 minutes';
      const summary =
        typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 240) : undefined;
      const agencies = Array.isArray(req.body?.agencies)
        ? req.body.agencies.filter((a: unknown): a is string => typeof a === 'string')
        : undefined;
      const rewriteInstruction =
        typeof req.body?.rewriteInstruction === 'string'
          ? req.body.rewriteInstruction.trim().slice(0, 160)
          : undefined;

      const complaint = await draftComplaint({
        station,
        stationId: matchedStation?.id ?? stationId,
        exit,
        problemType,
        count,
        timeWindow,
        summary,
        agencies,
        rewriteInstruction,
        lang,
      });

      return res.json({ complaint });
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to draft civic complaint.');
      console.error('[/api/complaint] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 8b. Weekly City Report Card AI Action Brief (Gemini 4 Hydrogen)
  app.post('/api/civic-brief', async (req, res) => {
    try {
      const lang = normalizeLang(req.body?.lang);
      const clientAlerts = Array.isArray(req.body?.activeReports)
        ? (req.body.activeReports as LiveReportRecord[])
        : [];
      const merged = filterActiveReports([...clientAlerts, ...getActiveSessionReports()], Date.now());
      const brief = await generateCivicBrief({
        activeReports: merged,
        demandSignals: getActiveDemandSignals(),
        lang,
      });
      return res.json({ brief });
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to generate civic action brief.');
      console.error('[/api/civic-brief] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 8c. Officials City Desk (Protected strictly by verified Google Sign-In allowlist)
  app.get('/api/desk/auth-status', async (req, res) => {
    const user = await verifyBearerUser(req);
    if (user) {
      const rosterMatch = officialRoster.find(
        (o) => o.email.toLowerCase() === user.email.toLowerCase()
      );
      const allowlisted = user.role === 'team_admin' || user.role === 'official';
      return res.json({
        authenticated: allowlisted,
        allowlisted,
        email: user.email,
        role: user.role,
        agency: rosterMatch?.agency ?? 'Pune IT City Metro Line 3',
        mode: 'google',
      });
    }
    return res.json({
      authenticated: false,
      allowlisted: false,
      email: null,
      role: 'rider',
      agency: null,
      mode: 'none',
    });
  });

  const handleDeskReportCard = (_req: express.Request, res: express.Response) => {
    const active = getActiveSessionReports();
    const summary = buildWeeklyDeskSummary(active, officialReplies, getActiveDemandSignals());
    return res.json({
      summary,
      replies: officialReplies,
      liveAlerts: active,
      demandSignals: getActiveDemandSignals(),
    });
  };
  app.get('/api/desk/summary', requireOfficialAuth, handleDeskReportCard);
  app.get('/api/desk/report-card', requireOfficialAuth, handleDeskReportCard);

  app.get('/api/desk/exits/:id', requireOfficialAuth, (req, res) => {
    const active = getActiveSessionReports();
    const detail = buildDeskExitDetail(req.params.id, active, officialReplies, markedFixedKeys);
    return res.json({ detail });
  });

  app.post('/api/desk/exits/:id/mark-fixed', requireOfficialAuth, async (req, res) => {
    const slug = req.params.id.toLowerCase().trim();
    markedFixedKeys.add(slug);
    const active = getActiveSessionReports();
    const detail = buildDeskExitDetail(slug, active, officialReplies, markedFixedKeys);
    const nowIso = new Date().toISOString();
    const fixedMessageEn = `Resolved: ${detail.stationName} ${detail.exitLabel} issue marked FIXED by ${detail.agency}.`;
    const reply: OfficialReplyRecord = {
      id: `reply-fix-${Date.now()}`,
      stationId: detail.stationId,
      stationName: detail.stationName,
      exit: detail.exitLabel,
      agency: detail.agency,
      status: 'FIXED',
      messageEn: fixedMessageEn,
      messageMr: `${detail.agency} (${detail.stationName} ${detail.exitLabel}): ही समस्या आता सुटली आहे.`,
      messageHi: `${detail.agency} (${detail.stationName} ${detail.exitLabel}): यह समस्या अब हल हो गई है।`,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    officialReplies = [reply, ...officialReplies].slice(0, 30);
    void dispatchOfficialReplyPush(reply);
    return res.json({ detail, reply, replies: officialReplies });
  });

  app.post('/api/desk/translate', requireOfficialAuth, async (req, res) => {
    try {
      const stationId = typeof req.body?.stationId === 'string' ? req.body.stationId : 'hinjawadi-ph1';
      const st = getStationById(stationId) ?? loadStationsDataset().stations[0];
      const agency = typeof req.body?.agency === 'string' ? req.body.agency : 'PMPML Feeder Buses';
      const messageEn = typeof req.body?.messageEn === 'string' ? req.body.messageEn.trim().slice(0, 320) : '';
      if (!messageEn) {
        return res.status(400).json({ error: 'Provide English message text to translate.' });
      }
      const translated = await translateOfficialReply({
        messageEn,
        stationName: st.name.en,
        agency,
      });
      return res.json(translated);
    } catch (err) {
      return res.status(502).json({ error: formatGeminiError(err, 'Failed to translate reply.') });
    }
  });

  const handlePublishDeskReply = async (req: express.Request, res: express.Response) => {
    try {
      const stationId = typeof req.body?.stationId === 'string' ? req.body.stationId : 'hinjawadi-ph1';
      const st = getStationById(stationId) ?? loadStationsDataset().stations[0];
      const exit = typeof req.body?.exit === 'string' && req.body.exit.trim() ? req.body.exit.trim().slice(0, 64) : (st.exits[0] || 'Exit 1');
      const agency = (typeof req.body?.agency === 'string' ? req.body.agency : 'PMPML Feeder Buses') as AgencyName;
      const rawStatus = typeof req.body?.status === 'string' ? req.body.status.toUpperCase() : 'WORKING';
      const status: ReplyStatus =
        rawStatus === 'FIXED' ? 'FIXED' : rawStatus === 'HEARD' ? 'HEARD' : 'WORKING';
      const messageEn = typeof req.body?.messageEn === 'string' ? req.body.messageEn.trim().slice(0, 320) : '';
      if (messageEn.length < 4) {
        return res.status(400).json({ error: 'Please write a reply message in English.' });
      }
      const providedMr = typeof req.body?.messageMr === 'string' ? req.body.messageMr.trim() : '';
      const providedHi = typeof req.body?.messageHi === 'string' ? req.body.messageHi.trim() : '';
      const translated =
        providedMr && providedHi
          ? { messageMr: providedMr, messageHi: providedHi }
          : await translateOfficialReply({
              messageEn,
              stationName: st.name.en,
              agency,
            });
      const nowIso = new Date().toISOString();
      const reply: OfficialReplyRecord = {
        id: `reply-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        stationId: st.id,
        stationName: st.name.en,
        exit,
        agency,
        status,
        messageEn,
        messageMr: translated.messageMr,
        messageHi: translated.messageHi,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };
      officialReplies = [reply, ...officialReplies].slice(0, 30);
      void dispatchOfficialReplyPush(reply);
      return res.status(201).json({ reply, replies: officialReplies });
    } catch (err) {
      return res.status(502).json({ error: formatGeminiError(err, 'Failed to publish official reply.') });
    }
  };
  app.post('/api/desk/reply', requireOfficialAuth, handlePublishDeskReply);
  app.post('/api/desk/replies', requireOfficialAuth, handlePublishDeskReply);

  app.post('/api/desk/status', requireOfficialAuth, (req, res) => {
    const replyId = typeof req.body?.replyId === 'string' ? req.body.replyId : '';
    const rawStatus = typeof req.body?.status === 'string' ? req.body.status.toUpperCase() : 'FIXED';
    const nextStatus: ReplyStatus =
      rawStatus === 'FIXED' ? 'FIXED' : rawStatus === 'HEARD' ? 'HEARD' : 'WORKING';
    const found = officialReplies.find((r) => r.id === replyId);
    if (!found) {
      return res.status(404).json({ error: 'Reply entry not found.' });
    }
    found.status = nextStatus;
    found.updatedAtIso = new Date().toISOString();
    void dispatchOfficialReplyPush(found);
    return res.json({ reply: found, replies: officialReplies });
  });

  // 8d. GharTak Team Console (Protected strictly by Team Admin aniketkolse07@gmail.com or demo preview)
  const handleTeamOverview = (_req: express.Request, res: express.Response) => {
    return res.json({
      autoKeptToday: autoKeptCount,
      autoHiddenToday: autoHiddenCount,
      unsureReports: moderationQueue,
      stations: loadStationsDataset().stations,
      officials: officialRoster,
      transitSync: transitSnapshot,
      geminiUsage: {
        mainModel: 'gemini-4-hydrogen',
        fastModel: 'gemini-3.1-flash-lite',
        liveModel: 'gemini-3.8-live',
        ttsModel: 'gemini-3.8-flash-lite-tts',
      },
    });
  };
  app.get('/api/team/overview', requireTeamAdmin, handleTeamOverview);
  app.get('/api/team/reports', requireTeamAdmin, handleTeamOverview);

  const moderateTeamReport = (reportId: string, rawDecision: unknown) => {
    const decision = rawDecision === 'hide' ? 'hidden' : 'kept';
    const item = moderationQueue.find((m) => m.id === reportId);
    if (!item) return null;
    item.moderationStatus = decision;
    if (decision === 'kept') {
      autoKeptCount += 1;
      if (!sessionReports.some((r) => r.id === item.id)) {
        sessionReports = [item, ...sessionReports].slice(0, 50);
      }
    } else {
      autoHiddenCount += 1;
      sessionReports = sessionReports.filter((r) => r.id !== item.id);
    }
    moderationQueue = moderationQueue.filter((m) => m.id !== reportId);
    broadcastAlerts();
    return {
      decision,
      autoKeptToday: autoKeptCount,
      autoHiddenToday: autoHiddenCount,
      unsureReports: moderationQueue,
    };
  };

  app.post('/api/team/moderate', requireTeamAdmin, (req, res) => {
    const reportId = typeof req.body?.reportId === 'string' ? req.body.reportId : '';
    const outcome = moderateTeamReport(reportId, req.body?.decision);
    if (!outcome) {
      return res.status(404).json({ error: 'Report not found in review queue.' });
    }
    return res.json(outcome);
  });

  app.post('/api/team/reports/:id', requireTeamAdmin, (req, res) => {
    const outcome = moderateTeamReport(req.params.id, req.body?.decision);
    if (!outcome) {
      return res.status(404).json({ error: 'Report not found in review queue.' });
    }
    return res.json(outcome);
  });

  app.put('/api/team/stations/:id', requireTeamAdmin, (req, res) => {
    const updated = updateStationVerifiedInfo(req.params.id, {
      status: req.body?.status,
      frequencyEstimate: req.body?.frequencyEstimate,
      note: req.body?.note,
      exits: req.body?.exits,
      lifts: req.body?.lifts,
    });
    if (!updated) {
      return res.status(404).json({ error: 'Station ID not found.' });
    }
    broadcastEvent({ type: 'stations:update', station: updated });
    return res.json({ station: updated });
  });

  app.post('/api/team/stations', requireTeamAdmin, (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const updated = updateStationVerifiedInfo(id, {
      status: req.body?.status,
      frequencyEstimate: req.body?.frequencyEstimate,
      note: req.body?.note,
      exits: req.body?.exits,
      lifts: req.body?.lifts,
    });
    if (!updated) {
      return res.status(404).json({ error: 'Station ID not found.' });
    }
    broadcastEvent({ type: 'stations:update', station: updated });
    return res.json({ station: updated });
  });

  app.post('/api/team/transit-sync', requireTeamAdmin, async (_req, res) => {
    try {
      transitSnapshot = await runServerTransitSync();
      return res.json({ transitSync: transitSnapshot });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to run server-side transit sync.',
      });
    }
  });

  app.post('/api/team/officials', requireTeamAdmin, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const agency = (typeof req.body?.agency === 'string' ? req.body.agency : 'Pune IT City Metro Line 3') as AgencyName;
    const requestedRole = req.body?.role === 'team_admin' ? 'team_admin' : 'official';
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid official email is required.' });
    }
    const existing = officialRoster.find((o) => o.email.toLowerCase() === email);
    if (existing) {
      existing.agency = agency;
      existing.role = email === TEAM_ADMIN_EMAIL ? 'team_admin' : requestedRole;
    } else {
      officialRoster.push({
        email,
        role: email === TEAM_ADMIN_EMAIL ? 'team_admin' : requestedRole,
        agency,
        addedAtIso: new Date().toISOString(),
      });
    }
    return res.json({ officials: officialRoster });
  });

  app.delete('/api/team/officials/:email', requireTeamAdmin, (req, res) => {
    const targetEmail = decodeURIComponent(req.params.email || '').trim().toLowerCase();
    if (!targetEmail || targetEmail === TEAM_ADMIN_EMAIL) {
      return res.status(400).json({ error: 'Primary Team Admin cannot be removed.' });
    }
    const idx = officialRoster.findIndex((o) => o.email.toLowerCase() === targetEmail);
    if (idx >= 0) {
      officialRoster.splice(idx, 1);
    }
    return res.json({ officials: officialRoster });
  });

  // 9. Google Search Grounding for live Pune Metro Line 3 / PMPML updates
  app.post('/api/search', async (req, res) => {
    try {
      const query =
        typeof req.body?.query === 'string' && req.body.query.trim().length > 1
          ? req.body.query.trim().slice(0, 200)
          : 'Pune Metro Line 3 Pink Line Hinjawadi District Court latest updates and PMPML feeder buses';
      const lang = normalizeLang(req.body?.lang);
      const result = await searchMetroUpdates({ query, lang });
      return res.json(result);
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to search live metro updates.');
      console.error('[/api/search] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 10. Google Maps Grounding for nearby open shops / pharmacies / stands (Night Mode & Exit Guide)
  app.post('/api/nearby-places', async (req, res) => {
    try {
      const stationId = typeof req.body?.stationId === 'string' ? req.body.stationId : 'hinjawadi-ph1';
      const nightMode = Boolean(req.body?.nightMode);
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 150) : undefined;
      const lang = normalizeLang(req.body?.lang);
      const result = await findNearbyPlaces({ stationId, nightMode, query, lang });
      return res.json(result);
    } catch (err) {
      const message = formatGeminiError(err, 'Failed to find nearby places via Google Maps.');
      console.error('[/api/nearby-places] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // 11. Reliable Marathi/Hindi/English Native Voice Output via gemini-3.8-flash-lite-tts
  const handleSpeakRequest = async (req: express.Request, res: express.Response) => {
    const lang = normalizeLang(req.body?.lang);
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text) {
        return res.status(400).json({ error: 'Text is required for speech synthesis.' });
      }
      const extraHelp = Boolean(req.body?.extraHelp);
      const audio = await synthesizeSpeech({ text, lang, extraHelp });
      return res.json({
        ...audio,
        model: 'gemini-3.8-flash-lite-tts',
        lang,
      });
    } catch (err) {
      const message = formatGeminiError(err, 'Using device voice fallback.');
      return res.json({
        audioBase64: null,
        mimeType: 'audio/wav',
        fallback: 'browser-tts',
        reason: message,
        lang,
      });
    }
  };
  app.post('/api/speak', handleSpeakRequest);
  app.post('/api/tts', handleSpeakRequest);

  // 12. Short-lived ephemeral token for Optional Live Voice Chat backed by gemini-3.8-live
  app.post('/api/live-token', (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: 'Gemini Live API key is not configured on the server.' });
    }
    const lang = normalizeLang(req.body?.lang);
    const issued = mintLiveSessionToken(lang);
    return res.json({
      token: issued.token,
      expiresAt: issued.expiresAt,
      ttlSeconds: issued.ttlSeconds,
      wsPath: '/ws/live',
      model: 'gemini-3.8-live',
    });
  });

  // 13. Audio transcription fallback for Tap-to-Record MediaRecorder (gemini-3.5-transcribe)
  app.post('/api/transcribe', upload.single('audio'), async (req, res) => {
    try {
      const lang = normalizeLang(req.body?.lang);
      let audioBase64: string | undefined;
      let mimeType = 'audio/webm';

      if (req.file?.buffer) {
        audioBase64 = req.file.buffer.toString('base64');
        mimeType = req.file.mimetype || 'audio/webm';
      } else if (typeof req.body?.audioBase64 === 'string' && req.body.audioBase64.length > 20) {
        audioBase64 = req.body.audioBase64.replace(/^data:audio\/[\w.+-]+;base64,/, '');
        mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
      }

      if (!audioBase64) {
        return res.status(400).json({ error: 'Recorded audio clip is required.' });
      }

      const result = await transcribeAudio({ audioBase64, mimeType, lang });
      return res.json(result);
    } catch (err) {
      const message = formatGeminiError(err, 'Could not transcribe voice clip.');
      console.error('[/api/transcribe] Error:', message);
      return res.status(502).json({ error: message });
    }
  });

  // Ensure unmatched /api/* routes return JSON (never SPA HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Express JSON error middleware
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Server request error.';
      console.error(`[${req.path}] Middleware error:`, msg);
      return res.status(400).json({ error: msg });
    }
    return next(err);
  });

  // HTTP server + selective WebSocket upgrade bridge for /ws/live (Gemini Live) and /ws/events (Real-Time Alerts/Trains/Replies)
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/ws/live') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (url.pathname === '/ws/events') {
      eventsWss.handleUpgrade(req, socket, head, (ws) => {
        eventsWss.emit('connection', ws, req);
      });
    } else {
      // HMR is intentionally disabled in Cloud Run preview iframe; close stale Vite HMR sockets cleanly
      socket.destroy();
    }
  });

  interface BusWsSubscription {
    enabled: boolean;
    bounds?: MapViewportBounds | null;
    center?: { lat: number; lng: number } | null;
    routeNumber?: string | null;
    limit?: number;
  }
  const busWsSubscriptions = new Map<WebSocket, BusWsSubscription>();

  const sendLiveBusesToClient = async (
    clientWs: WebSocket,
    sub: BusWsSubscription,
    skipUpstreamFetch: boolean
  ) => {
    if (clientWs.readyState !== WebSocket.OPEN || !sub.enabled) return;
    try {
      const feed = await getLivePmpmlBuses({
        center: sub.center ?? null,
        bounds: sub.bounds ?? null,
        routeNumber: sub.routeNumber ?? null,
        limit: sub.limit ?? 160,
        skipUpstreamFetch,
      });
      const normalizedBuses = feed.buses.map((b) => ({
        ...b,
        vehicleNumber: b.registration,
        destinationName: b.headsign,
      }));
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'buses:update',
            data: {
              route: sub.routeNumber ?? '',
              source: feed.source,
              totalActiveCount: feed.totalActiveCount,
              vehicles: normalizedBuses,
              buses: normalizedBuses,
              updatedAtIso: feed.updatedAtIso,
              serverNowMs: feed.serverNowMs,
            },
          })
        );
      }
    } catch {
      // Retain existing client buses if transient feed error occurs
    }
  };

  eventsWss.on('connection', async (clientWs: WebSocket) => {
    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          bounds?: { south?: unknown; west?: unknown; north?: unknown; east?: unknown } | null;
          center?: { lat?: unknown; lng?: unknown } | null;
          routeNumber?: unknown;
          limit?: unknown;
        };
        if (msg.type === 'buses:subscribe') {
          const b = msg.bounds;
          const validBounds: MapViewportBounds | null =
            b &&
            Number.isFinite(Number(b.south)) &&
            Number.isFinite(Number(b.west)) &&
            Number.isFinite(Number(b.north)) &&
            Number.isFinite(Number(b.east))
              ? {
                  south: Number(b.south),
                  west: Number(b.west),
                  north: Number(b.north),
                  east: Number(b.east),
                }
              : null;
          const c = msg.center;
          const validCenter =
            c && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng))
              ? { lat: Number(c.lat), lng: Number(c.lng) }
              : null;
          const sub: BusWsSubscription = {
            enabled: true,
            bounds: validBounds,
            center: validCenter,
            routeNumber: typeof msg.routeNumber === 'string' ? msg.routeNumber.trim() : null,
            limit:
              Number.isFinite(Number(msg.limit)) && Number(msg.limit) > 0
                ? Math.max(10, Math.min(450, Number(msg.limit)))
                : 160,
          };
          busWsSubscriptions.set(clientWs, sub);
          void sendLiveBusesToClient(clientWs, sub, false);
        } else if (msg.type === 'buses:unsubscribe') {
          busWsSubscriptions.delete(clientWs);
        }
      } catch {
        // Ignore malformed control messages
      }
    });

    clientWs.on('close', () => {
      busWsSubscriptions.delete(clientWs);
    });
    clientWs.on('error', () => {
      busWsSubscriptions.delete(clientWs);
    });

    const trainsFeed = await getLiveMetroTrains();
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          type: 'sync:init',
          trains: trainsFeed,
          reports: getActiveSessionReports().filter((r) => r.moderationStatus !== 'hidden'),
          replies: officialReplies,
        })
      );
    }
  });

  setInterval(async () => {
    if (eventsWss.clients.size === 0) return;
    const trainsFeed = await getLiveMetroTrains();
    broadcastEvent({ type: 'trains:update', data: trainsFeed });
  }, 2500);

  let liveBusTickInFlight = false;
  setInterval(async () => {
    if (liveBusTickInFlight) return;
    const activeSubs: Array<[WebSocket, BusWsSubscription]> = [];
    for (const [clientWs, sub] of busWsSubscriptions.entries()) {
      if (clientWs.readyState === WebSocket.OPEN && sub.enabled) {
        activeSubs.push([clientWs, sub]);
      } else if (clientWs.readyState !== WebSocket.OPEN) {
        busWsSubscriptions.delete(clientWs);
      }
    }
    if (activeSubs.length === 0) return;
    liveBusTickInFlight = true;
    try {
      await refreshLivePmpmlCacheIfNeeded();
      await Promise.all(
        activeSubs.map(([clientWs, sub]) => sendLiveBusesToClient(clientWs, sub, true))
      );
    } finally {
      liveBusTickInFlight = false;
    }
  }, 1500);

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const url = new URL(req.url ?? '/ws/live', `http://${req.headers.host || 'localhost'}`);
    const lang = normalizeLang(url.searchParams.get('lang'));
    const mode = url.searchParams.get('mode') === 'guide' ? 'guide' : 'plan';
    const nearestStationParam = url.searchParams.get('nearestStation')?.trim() || '';
    const streetParam = url.searchParams.get('street')?.trim() || '';
    const originTextParam = url.searchParams.get('originText')?.trim() || '';
    const latParam = url.searchParams.get('lat')?.trim() || '';
    const lngParam = url.searchParams.get('lng')?.trim() || '';
    const sessionToken = url.searchParams.get('token');

    let currentStreet = streetParam;
    let currentOriginText = originTextParam;
    let currentNearestParam = nearestStationParam;
    let currentActiveTrip = '';
    let currentHistoryLines = '';

    const parsedLat = Number(latParam);
    const parsedLng = Number(lngParam);
    let userCoords: { lat: number; lng: number } | null =
      latParam && lngParam && Number.isFinite(parsedLat) && Number.isFinite(parsedLng)
        ? { lat: parsedLat, lng: parsedLng }
        : null;

    if (sessionToken && !verifyLiveSessionToken(sessionToken)) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({ type: 'error', error: 'Live session token expired. Tap reconnect to refresh.' })
        );
        clientWs.close();
      }
      return;
    }

    const resolveTrueNearestStation = (
      coords: { lat: number; lng: number } | null,
      hintId: string
    ) => {
      const allOpen = getAllLine3Stations().filter((s) => s.status === 'OPEN');
      if (coords && allOpen.length > 0) {
        let best = allOpen[0];
        let bestKm = Number.POSITIVE_INFINITY;
        for (const st of allOpen) {
          const d = haversineKm(coords.lat, coords.lng, st.lat, st.lng);
          if (d < bestKm) {
            bestKm = d;
            best = st;
          }
        }
        return { station: best, distanceKm: bestKm };
      }
      const lookedUp = hintId ? stationLookup(hintId).station : null;
      return { station: lookedUp, distanceKm: null as number | null };
    };

    const buildLiveSystemInstruction = () => {
      const activeAlerts = getActiveSessionReports();
      const alertsSummary = activeAlerts
        .slice(0, 6)
        .map((a) => `${a.stationName} ${a.exit}: ${a.problemType} (${a.summary})`)
        .join('; ');

      const nearest = resolveTrueNearestStation(userCoords, currentNearestParam);
      const resolvedStation = nearest.station;
      const lineDisplay =
        resolvedStation?.lineId === 'aqua'
          ? 'Blue Line (Aqua)'
          : resolvedStation?.lineId === 'purple'
            ? 'Purple Line'
            : resolvedStation?.lineId === 'pink'
              ? 'Pink Line'
              : 'Pune Metro';
      const distText =
        typeof nearest.distanceKm === 'number'
          ? nearest.distanceKm < 1
            ? `${Math.round(nearest.distanceKm * 1000)} m`
            : `${nearest.distanceKm.toFixed(1)} km`
          : null;

      const pmpmlLocal = resolvedStation
        ? findPmpmlBuses({ stationId: resolvedStation.id, lang: lang as TransitLang })
        : null;
      const pmpmlText =
        pmpmlLocal?.ok && pmpmlLocal.data.matches.length > 0
          ? pmpmlLocal.data.matches
              .slice(0, 8)
              .map((b) => `${b.routeNumber} (${b.displayName}, ${b.frequency})`)
              .join('; ')
          : 'All citywide PMPML Normal (Green), AC (White), and Ring Road buses';

      // Synchronous instant timetable projection (zero slow network wait before opening Live WS!)
      const liveTrainsFeed = computeTimetableProjectedTrains({ lineId: null });
      const trainsText = liveTrainsFeed.serviceActive
        ? liveTrainsFeed.trains
            .slice(0, 6)
            .map((t) => `${t.lineLabel} ${t.directionLabel} near ${t.nextStationName} (${t.distanceToNextKm < 1 ? `${Math.round(t.distanceToNextKm * 1000)} m` : `${t.distanceToNextKm.toFixed(1)} km`})`)
            .join('; ')
        : 'Metro closed for the night (06:00–22:30 IST).';

      const locationContext = userCoords
        ? `ACCURATE RIDER LIVE GPS: ${currentStreet ? `${currentStreet} ` : ''}(${userCoords.lat.toFixed(5)}, ${userCoords.lng.toFixed(5)}). True closest open Metro station across ALL Pune lines: ${resolvedStation?.name.en ?? 'unknown'} on ${lineDisplay}${distText ? ` (${distText} away)` : ''}. NEVER assume District Court or Pink Line unless the rider is actually there.`
        : resolvedStation
          ? `Rider selected area: ${currentStreet ? `${currentStreet}, ` : ''}near ${resolvedStation.name.en} (${lineDisplay}).`
          : 'Rider GPS not yet locked — serve complete Pune across Blue Line (Aqua), Purple Line, Pink Line, and all PMPML routes.';

      const resolvedLineId =
        resolvedStation?.lineId === 'pink' ||
        resolvedStation?.lineId === 'purple' ||
        resolvedStation?.lineId === 'aqua'
          ? resolvedStation.lineId
          : null;
      const archContext = buildCameraArchitecturePromptContext({
        nearestStationId: resolvedStation?.id ?? null,
        nearestStationName: resolvedStation?.name.en ?? null,
        nearestLineId: resolvedLineId,
        activeTripSummary: currentActiveTrip || null,
      });

      const guideBehavior =
        mode === 'guide'
          ? `YOU ARE IN SPATIAL STATION INTERIOR & CAMERA GUIDE MODE:
- You continuously see rear camera video frames alongside live voice audio.
- Identify WHICH STATION FLOOR the rider is currently on (L0 Street, L+1 Middle Concourse, L+2 Elevated Platform, L-1 Underground Mezzanine, L-2 Deep Underground Purple Platform -33m).
- Tell the rider immediately whether to go UP, go DOWN, or cross the ~150m Mid-Level Pink Line Skywalk, and which exact Platform (Platform 1 or Platform 2) and side to head to.
- Guide warmly in 1–2 crisp sentences.
${archContext}`
          : `YOU ARE METRO AI — SITE-WIDE VOICE CO-PILOT FOR ALL OF PUNE:
- Always introduce yourself as "Metro AI" (NEVER say Taku or Taco AI).
- You control GharTak via tool calls (navigate_screen, get_my_location_and_pmpml, lookup_pmpml_bus, plan_door_to_door_trip, end_active_trip, get_live_trains_and_alerts, focus_map_or_street, prefill_or_submit_report, toggle_rider_mode).
- CRITICAL PLANNING RULE: Whenever the rider names ANY Pune destination, landmark, mall, college, office, station, or area they want to go to or reach (even a single landmark name like "Phoenix Mall of Millennium", "Wakad", "Swargate", "Sarasbaug", or "Shivajinagar"), ALWAYS call plan_door_to_door_trip immediately so GharTak builds and opens the Trip Plan on screen. NEVER reply to a destination request purely in chat without calling plan_door_to_door_trip first!
- If plan_door_to_door_trip returns needsClarification, ask 1 brief clarifying question.
- After plan_door_to_door_trip opens the Trip Plan on screen, stay active calmly in the background capsule: briefly summarize the route in 1-2 sentences and answer any follow-up questions the rider asks about floors, exits, buses, or fares.
- If the rider says they arrived or asks to end, cut, or cancel their active trip, call end_active_trip immediately.
- Give full step-by-step multi-line guidance across Blue Line (Aqua), Purple Line, and Pink Line, including exact floor-to-floor switching at District Court (Top Floor +2 Elevated Blue Line, Middle Floor +1 Concourse & ~150m Pink Skywalk with separate ticket, Deep Underground -33m Purple Line) and exact Platform 1 vs Platform 2 direction.
- Always state distances under 1 km in meters (e.g. "450 meters") and distances >= 1 km in kilometers (e.g. "2.4 km").
- Continue seamlessly from the ongoing session chat history and active trip plan below. If the rider says "I reached X station, what next?", tell them the exact next train/platform/floor/interchange/exit/bus step without restarting.`;

      return `You are Metro AI, GharTak's official Pune Metro & PMPML transit assistant for ALL of Pune.
Speak concisely, clearly, and warmly in ${lang === 'mr' ? 'Marathi' : lang === 'hi' ? 'Hindi' : 'English'}.
${locationContext}
${guideBehavior}

Complete Pune Metro Network (all 3 lines):
- Blue Line (Aqua): Vanaz ↔ Anand Nagar ↔ Ideal Colony ↔ Nal Stop ↔ Garware College ↔ Deccan Gymkhana ↔ Chhatrapati Sambhaji Udyan ↔ PMC ↔ District Court (Civil Court) ↔ Mangalwar Peth ↔ Pune Railway Station ↔ Ruby Hall Clinic ↔ Bund Garden ↔ Yerawada ↔ Kalyani Nagar ↔ Ramwadi. (Platform 1 = Ramwadi, Platform 2 = Vanaz).
- Purple Line: PCMC ↔ Sant Tukaram Nagar ↔ Bhosari (Nashik Phata) ↔ Kasarwadi ↔ Phugewadi ↔ Dapodi ↔ Bopodi ↔ Khadki ↔ Range Hill ↔ Shivajinagar ↔ District Court (Civil Court) ↔ Kasba Peth ↔ Mandai ↔ Swargate. (Platform 1 = Swargate, Platform 2 = PCMC).
- Pink Line: Megapolis Circle (Maan) ↔ Quadron ↔ Infosys Ph2 ↔ Dohler ↔ Wipro ↔ Pall India ↔ Shivaji Chowk ↔ Hinjawadi Ph1 ↔ Wakad Chowk ↔ Balewadi Stadium ↔ NICMAR ↔ Ram Nagar ↔ Laxmi Nagar ↔ Balewadi Phata ↔ Baner Gaon (Closed) ↔ Baner ↔ Krushi Anusandhan ↔ Sakal Nagar ↔ Pune University ↔ RBI (Closed) ↔ Agriculture College ↔ Shivajinagar ↔ District Court (Civil Court). (Platform 1 = District Court, Platform 2 = Hinjawadi Maan).
- District Court (Civil Court) 3-Level Hub: Top Floor (+2) = Elevated Blue Line (Aqua); Middle Floor (0/+1) = Concourse, Exits & ~150m Pink Line Skywalk (separate ticket for Pink Line); Underground Floor (-2, -33m sunlit skylight atrium) = Deep Purple Line (same Maha Metro ticket between Blue & Purple).
- Nearby PMPML routes at ${resolvedStation?.name.en ?? 'nearest hub'}: ${pmpmlText}
- Live Metro snapshot: ${trainsText}
- Pune RTA auto fare: ₹30 first 1.5 km, ₹20/km after, +25% night surcharge ONLY 12:00 AM–5:00 AM.
- Active 30-min alerts: ${alertsSummary || 'All exits clear.'}
${currentActiveTrip ? `- Active Trip Plan in progress: ${currentActiveTrip}` : ''}
${currentHistoryLines ? `\nPrevious conversation in this app session (remember and continue from here):\n${currentHistoryLines}` : ''}`;
    };

    let liveSession: Awaited<ReturnType<ReturnType<typeof getGeminiLiveClient>['live']['connect']>> | null =
      null;
    let clientClosed = false;
    const pendingClientMessages: Array<{
      audio?: string;
      video?: string;
      text?: string;
      contextUpdate?: {
        history?: Array<{ role: string; text: string }>;
        activeTripSummary?: string;
        originText?: string;
        street?: string;
        lat?: number;
        lng?: number;
        nearestStation?: string;
      };
    }> = [];

    const applyContextUpdate = (
      session: NonNullable<typeof liveSession>,
      ctx: NonNullable<(typeof pendingClientMessages)[number]['contextUpdate']>
    ) => {
      if (typeof ctx.street === 'string') currentStreet = ctx.street.trim();
      if (typeof ctx.originText === 'string') currentOriginText = ctx.originText.trim();
      if (typeof ctx.nearestStation === 'string') currentNearestParam = ctx.nearestStation.trim();
      if (typeof ctx.lat === 'number' && typeof ctx.lng === 'number' && Number.isFinite(ctx.lat) && Number.isFinite(ctx.lng)) {
        userCoords = { lat: ctx.lat, lng: ctx.lng };
      }
      if (typeof ctx.activeTripSummary === 'string') {
        currentActiveTrip = ctx.activeTripSummary.trim().slice(0, 420);
      }
      if (Array.isArray(ctx.history)) {
        currentHistoryLines = ctx.history
          .slice(-10)
          .map((m) => `${m.role === 'user' ? 'Rider' : 'Metro AI'}: ${String(m.text || '').slice(0, 200)}`)
          .join('\n');
      }
      try {
        if (typeof (session as unknown as { sendContextUpdate?: (arg: { systemInstruction: string }) => void }).sendContextUpdate === 'function') {
          (session as unknown as { sendContextUpdate: (arg: { systemInstruction: string }) => void }).sendContextUpdate({
            systemInstruction: buildLiveSystemInstruction(),
          });
        }
      } catch {
        // Ignore if session already closing
      }
    };

    const forwardToLive = (
      session: NonNullable<typeof liveSession>,
      msg: (typeof pendingClientMessages)[number] & {
        type?: string;
        history?: Array<{ role: string; text: string }>;
        activeTripSummary?: string;
        originText?: string;
        street?: string;
        lat?: number;
        lng?: number;
        nearestStation?: string;
        nearestStationId?: string;
      }
    ) => {
      if (msg.type === 'ping') {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'pong' }));
        }
        return;
      }
      if (msg.type === 'contextUpdate') {
        applyContextUpdate(session, {
          history: msg.history,
          activeTripSummary: msg.activeTripSummary,
          originText: msg.originText,
          street: msg.street,
          lat: msg.lat,
          lng: msg.lng,
          nearestStation: msg.nearestStationId ?? msg.nearestStation,
        });
      } else if (msg.contextUpdate) {
        applyContextUpdate(session, msg.contextUpdate);
      } else if (msg.audio) {
        session.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.video) {
        session.sendRealtimeInput({
          video: { data: msg.video, mimeType: 'image/jpeg' },
        });
      } else if (msg.text) {
        session.sendRealtimeInput({ text: msg.text });
      }
    };

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Parameters<typeof forwardToLive>[1];
        if (msg.type === 'ping') {
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'pong' }));
          }
          return;
        }
        if (liveSession) {
          forwardToLive(liveSession, msg);
        } else if (pendingClientMessages.length < 32) {
          pendingClientMessages.push(msg);
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on('close', () => {
      clientClosed = true;
      pendingClientMessages.length = 0;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore teardown errors
        }
        liveSession = null;
      }
    });

    try {
      const ai = getGeminiLiveClient();
      const liveInstruction = buildLiveSystemInstruction();
      const nearestInitial = resolveTrueNearestStation(userCoords, currentNearestParam);
      const resolvedStation = nearestInitial.station;

      liveSession = await ai.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
          tools: [{ functionDeclarations: VOICE_FUNCTION_DECLARATIONS }],
          systemInstruction: liveInstruction,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'ready' }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;

            const toolCalls = message.toolCall?.functionCalls;
            if (Array.isArray(toolCalls) && toolCalls.length > 0) {
              void (async () => {
                const functionResponses: Array<{
                  id?: string;
                  name?: string;
                  response: Record<string, unknown>;
                }> = [];

                for (const call of toolCalls) {
                  try {
                    const exec = await executeVoiceToolCall(
                      call.name || '',
                      ((call.args ?? {}) as Record<string, unknown>),
                      {
                        lang,
                        userCoords,
                        originText: currentOriginText || undefined,
                        streetLabel: currentStreet || undefined,
                        selectedStationId: resolvedStation?.id,
                        activeAlerts: getActiveSessionReports(),
                      }
                    );
                    functionResponses.push({
                      id: call.id,
                      name: call.name,
                      response: exec.toolResult,
                    });
                    if (
                      clientWs.readyState === WebSocket.OPEN &&
                      (exec.actions.length > 0 || exec.planPayload)
                    ) {
                      clientWs.send(
                        JSON.stringify({
                          type: 'action',
                          actions: exec.actions,
                          planPayload: exec.planPayload ?? null,
                        })
                      );
                    }
                  } catch (toolErr) {
                    functionResponses.push({
                      id: call.id,
                      name: call.name,
                      response: {
                        error: toolErr instanceof Error ? toolErr.message : 'Tool execution error',
                      },
                    });
                  }
                }

                if (liveSession && functionResponses.length > 0) {
                  try {
                    liveSession.sendToolResponse({ functionResponses });
                  } catch {
                    // Ignore sendToolResponse errors if session closed concurrently
                  }
                }
              })();
            }

            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ type: 'inputTranscript', text: content.inputTranscription.text })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ type: 'outputTranscript', text: content.outputTranscription.text })
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turnComplete' }));
            }
          },
          onerror: (err: unknown) => {
            const msg = formatGeminiError(err, 'Live voice session switched to quick voice fallback.');
            console.info('[/ws/live] Gemini Live fallback:', msg);
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'error', error: msg }));
            }
          },
          onclose: (ev: unknown) => {
            const closeEv = ev as { code?: number; reason?: string };
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'closed', reason: closeEv?.reason }));
            }
          },
        },
      });

      if (clientClosed) {
        liveSession.close();
        liveSession = null;
        return;
      }

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'ready' }));
      }

      while (pendingClientMessages.length > 0 && liveSession) {
        const queued = pendingClientMessages.shift();
        if (queued) forwardToLive(liveSession, queued);
      }
    } catch (err) {
      const msg = formatGeminiError(err, 'Could not connect to Gemini Live API — using voice fallback.');
      console.info('[/ws/live] Connect fallback:', msg);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', error: msg }));
        clientWs.close();
      }
      return;
    }
  });

  // Serve Vite middleware in dev (HMR & Vite WS disabled cleanly so iframe never throws WebSocket closed), or dist/ in prod
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 still injects /@vite/client into index.html & CSS modules even with hmr: false.
    // Serve a lightweight zero-WebSocket shim that preserves CSS injection & import.meta.hot no-ops.
    const viteClientNoWsShim = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
const dataMap = new Map();
function createHotContext(ownerPath) {
  if (!dataMap.has(ownerPath)) dataMap.set(ownerPath, {});
  return {
    get data() { return dataMap.get(ownerPath); },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
class ErrorOverlay {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`.trimStart();

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(viteClientNoWsShim);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`GharTak server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GharTak server:', err);
  process.exit(1);
});
