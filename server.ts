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
import { isNightWindowIST } from './server/services/ist';
import { answerTransitQuery } from './server/services/transitAgent';
import { loadMetroStations, loadPmpmlIndex } from './server/services/doorToDoorEngine';
import {
  geocodePune,
  reverseGeocodePune,
  placesAutocompletePune,
  placeDetailsPune,
} from './server/services/geo';
import { getLivePmpmlBuses, getPmpmlRouteDetail } from './server/services/pmpmlLive';
import { getLiveMetroTrains } from './server/services/liveTrains';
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
  if (req.headers['x-demo-official'] === 'true') {
    (req as express.Request & { authUser?: VerifiedFirebaseUser }).authUser = {
      uid: 'demo-official-preview',
      email: 'ops@punerimetro.in',
      emailVerified: true,
      role: 'official',
    };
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
  if (req.headers['x-demo-official'] === 'true') {
    (req as express.Request & { authUser?: VerifiedFirebaseUser }).authUser = {
      uid: 'demo-team-admin-preview',
      email: TEAM_ADMIN_EMAIL,
      emailVerified: true,
      role: 'team_admin',
    };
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
  app.use(express.json({ limit: '6mb' }));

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
      });
    }
  });

  // 4d-2. Official PMPML GTFS route shape + ordered stops
  app.get('/api/pmpml/route/:routeNumber', (req, res) => {
    const detail = getPmpmlRouteDetail(req.params.routeNumber);
    if (!detail) {
      return res.status(404).json({ error: `PMPML route ${req.params.routeNumber} not found in GTFS dataset.` });
    }
    return res.json({
      ...detail,
      frequencyText: detail.frequencyMin ? `Every ~${detail.frequencyMin} min` : undefined,
      polyline: detail.shape.map(([lat, lng]) => ({ lat, lng })),
    });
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
    const result = await placesAutocompletePune(q, center);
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
    const feed = await getLiveMetroTrains({ lineId, timeIST });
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
      const originText =
        typeof req.body?.originText === 'string' && req.body.originText.trim().length > 0
          ? req.body.originText.trim()
          : undefined;
      const luggageCount =
        typeof req.body?.luggageCount === 'number' && Number.isFinite(req.body.luggageCount)
          ? req.body.luggageCount
          : undefined;

      const { plan, replyText, structuredPlan } = await handleChatPlan({
        query,
        lang,
        userCoords,
        originText,
        luggageCount,
        extraHelp,
        nightMode,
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
      const streetLabel = typeof req.body?.streetLabel === 'string' ? req.body.streetLabel.trim() : undefined;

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
      });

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
      const verifiedProximity = Boolean(req.body?.verifiedProximity);
      const distanceMeters = verifiedProximity ? 65 : 1800;

      const moderationStatus: LiveReportRecord['moderationStatus'] = !parsed.plausible
        ? 'hidden'
        : verifiedProximity
          ? 'kept'
          : 'unsure';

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
    const active = getActiveSessionReports();
    const target = active.find((r) => r.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Report not found or already expired.' });
    }
    target.confirmations = Math.min(500, target.confirmations + 1);
    serverHelperActionsCount += 1;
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
    const active = getActiveSessionReports();
    const target = active.find((r) => r.id === id);
    serverHelperActionsCount += 1;
    if (target) {
      sessionReports = sessionReports.filter((r) => r.id !== id);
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

      const result = await analyzeSign({
        imageBase64,
        mimeType,
        signTextFallback,
        stationId,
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

  // 8c. Officials City Desk (Protected by Verified Google Sign-In allowlist or Demo Official preview mode)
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
    if (req.headers['x-demo-official'] === 'true') {
      return res.json({
        authenticated: true,
        allowlisted: true,
        email: 'ops@punerimetro.in',
        role: 'official',
        agency: 'Pune IT City Metro Line 3',
        mode: 'demo',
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

  eventsWss.on('connection', async (clientWs: WebSocket) => {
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
  }, 5000);

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const url = new URL(req.url ?? '/ws/live', `http://${req.headers.host || 'localhost'}`);
    const lang = normalizeLang(url.searchParams.get('lang'));
    const extraHelp = url.searchParams.get('extraHelp') === 'true';
    const nightMode = url.searchParams.get('nightMode') === 'true';
    const mode = url.searchParams.get('mode') === 'guide' ? 'guide' : 'plan';
    const nearestStationParam = url.searchParams.get('nearestStation')?.trim() || '';
    const streetParam = url.searchParams.get('street')?.trim() || '';
    const latParam = url.searchParams.get('lat')?.trim() || '';
    const lngParam = url.searchParams.get('lng')?.trim() || '';
    const sessionToken = url.searchParams.get('token');

    const parsedLat = Number(latParam);
    const parsedLng = Number(lngParam);
    const userCoords =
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

    let liveSession: Awaited<ReturnType<ReturnType<typeof getGeminiLiveClient>['live']['connect']>> | null =
      null;
    let clientClosed = false;
    const pendingClientMessages: Array<{ audio?: string; video?: string; text?: string }> = [];

    const forwardToLive = (
      session: NonNullable<typeof liveSession>,
      msg: { audio?: string; video?: string; text?: string }
    ) => {
      if (msg.audio) {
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
        const msg = JSON.parse(raw.toString()) as {
          audio?: string;
          video?: string;
          text?: string;
        };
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
      const activeAlerts = getActiveSessionReports();
      const alertsSummary = activeAlerts
        .slice(0, 6)
        .map((a) => `${a.stationName} ${a.exit}: ${a.problemType} (${a.summary})`)
        .join('; ');

      const resolvedStation = nearestStationParam
        ? stationLookup(nearestStationParam).station
        : getStationById('hinjawadi-ph1');
      const pmpmlLocal = resolvedStation
        ? findPmpmlBuses({ stationId: resolvedStation.id, lang: lang as TransitLang })
        : null;
      const pmpmlText =
        pmpmlLocal?.ok && pmpmlLocal.data.matches.length > 0
          ? pmpmlLocal.data.matches
              .map((b) => `${b.routeNumber} (${b.displayName}, ${b.frequency})`)
              .join('; ')
          : 'PMPML Feeder H1-F1, W1-F1, MS-53';

      const [liveTrainsFeed, nearbyBusesFeed] = await Promise.all([
        getLiveMetroTrains({ lineId: null }),
        getLivePmpmlBuses({
          center: userCoords ?? (resolvedStation ? { lat: resolvedStation.lat, lng: resolvedStation.lng } : null),
          limit: 16,
        }),
      ]);
      const trainsText = liveTrainsFeed.serviceActive
        ? liveTrainsFeed.trains
            .slice(0, 6)
            .map((t) => `${t.lineId.toUpperCase()} ${t.directionLabel} near ${t.nextStationName} (${t.etaMinutes} min)`)
            .join('; ')
        : 'Metro closed for the night (06:00–22:30 IST).';

      const liveBusesNearbyText =
        nearbyBusesFeed.buses.length > 0
          ? nearbyBusesFeed.buses
              .slice(0, 10)
              .map((b) => `Bus ${b.routeNumber} (${b.headsign}, next ${b.nextStopName} in ~${Math.max(1, Math.round(b.etaNextStopSec / 60))} min)`)
              .join('; ')
          : 'Live PMPML fleet active across Pune.';

      const locationContext = nearestStationParam
        ? `Rider GPS location: ${streetParam ? `${streetParam}, ` : ''}nearest open Pink Line station ${nearestStationParam}${userCoords ? ` (${userCoords.lat.toFixed(4)}, ${userCoords.lng.toFixed(4)})` : ''}.`
        : 'Rider location: along Pune Metro Line 3 (Pink Line).';

      const guideBehavior =
        mode === 'guide'
          ? `YOU ARE IN BACKGROUND HANDS-FREE CAMERA GUIDE MODE:
- You continuously see rear camera video frames alongside live voice audio.
- Read EVERYTHING visible in the frame — not only printed signs: stairs, escalators, lifts, AFC gates, ticket machines, direction arrows, footbridges, platforms, bus stops, auto stands, and crowds.
- Guide immediately like an attentive companion walking beside the rider: e.g., "Take these stairs down" or "Use the lift on the left".
- DISTRICT COURT INTERCHANGE RULE: Pink Line 3 (Hinjawadi ↔ District Court) is ELEVATED (go UP stairs/escalator/lift across the ~0.15 km footbridge). Purple Line (PCMC ↔ Swargate) and Aqua Line (Vanaz ↔ Ramwadi) are UNDERGROUND (go DOWN stairs/escalator/lift). Remind about the separate ticket between Pink Line and Purple/Aqua Lines.
- When you receive an [AUTO-SCAN] prompt, look closely at the latest frame and give a brief 1-2 sentence spoken orientation update ONLY if clear objects, signs, stairs, or turns need guidance; keep answers crisp and instant whenever the rider speaks.`
          : `YOU ARE IN SITE-WIDE OMNIPRESENT METRO AI VOICE MODE:
- You control the entire GharTak website via tool calls (navigate_screen, get_my_location_and_pmpml, lookup_pmpml_bus, plan_door_to_door_trip, get_live_trains_and_alerts, focus_map_or_street, prefill_or_submit_report, toggle_rider_mode).
- Whenever the rider asks for PMPML buses, ALWAYS mention ALL matching bus numbers from tool results (never just 1-2) and live approaching bus positions.
- Whenever the rider chooses transport, intelligently compare paying more for an auto vs waiting for a PMPML bus vs walking (in km), factoring in live NO_AUTOS exit alerts.
- Whenever the rider asks to navigate, filter the map, inspect buses/trains/rickshaw alerts, open Camera Guide, or plan a trip, ALWAYS call the corresponding tool immediately while speaking concisely.`;

      const liveInstruction = `You are Taku (GharTak Metro AI) for Pune Metro (Pink Line 3, Purple Line 1, Aqua Line 2) and ALL Pune PMPML buses.
Speak concisely and warmly in ${lang === 'mr' ? 'Marathi' : lang === 'hi' ? 'Hindi' : 'English'}.
${locationContext}
${guideBehavior}
Key verified facts & live feeds:
- Nearby PMPML routes at ${resolvedStation?.name.en ?? 'Pink Line'}: ${pmpmlText}
- Live approaching PMPML buses right now (${nearbyBusesFeed.source}): ${liveBusesNearbyText}
- Live Metro tracker (${liveTrainsFeed.source}): ${trainsText}
- Baner Gaon, Baner Pashan Link Road, Bhosalenagar-RBI are CLOSED until ~Jan 2027 (redirect to Balewadi Phata, Aundh, or Pune University).
- Pune RTA auto fare: ₹30 for first 1.5 km, ₹20/km after, +25% night surcharge ONLY 12:00 AM–5:00 AM.
- District Court interchange: Pink Line 3 is ELEVATED (UP) across ~0.15 km footbridge; Purple/Aqua Lines are UNDERGROUND (DOWN); separate ticket required.
- Active 30-min alerts (autos/lifts/buses) right now: ${alertsSummary || 'All exits clear.'}`;

      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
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
                        streetLabel: streetParam || undefined,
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
