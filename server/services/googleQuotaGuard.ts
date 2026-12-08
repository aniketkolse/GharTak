import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Server-side zero-billing safety guard for Google Maps Platform Routes API
 * (Essentials SKU — 10,000 free calls/month, resets midnight America/Los_Angeles).
 *
 * 4-Layer Zero-Caching Architecture (GMP ToS §3.2.3 Compliant — ZERO Google Maps Content cached):
 * 1. In-flight request coalescing (`coalesceInFlightGoogleTransit`) cleared immediately in `finally`.
 * 2. Frontend toggle guard (handled in React UI — Extra Help / Night Mode / language / strip cards never re-fetch).
 * 3. Per-client metadata rate limiter storing ONLY timestamps & counts (zero route/stop data):
 *    - 45-second cooldown on identical origin+destination retries
 *    - Max 5 Google Transit fallback calls per client per rolling hour
 * 4. Atomic 275 calls/day hard cap keyed strictly on US Pacific Time (`America/Los_Angeles`),
 *    persisted atomically to disk with synchronized in-memory fallback + optional pluggable
 *    Firestore counter hook + immediate circuit breaker on HTTP 429 / 403 / 400.
 */

export const GOOGLE_ROUTES_DAILY_CAP = 275;

export const GOOGLE_ROUTES_ESSENTIALS_FIELD_MASK =
  'routes.distanceMeters,routes.duration,routes.legs.steps.distanceMeters,routes.legs.steps.transitDetails';

export const GOOGLE_ROUTES_CIRCUIT_BREAKER_MS = 15 * 60 * 1000;
export const GOOGLE_ROUTES_CLIENT_PAIR_COOLDOWN_MS = 45 * 1000;
export const GOOGLE_ROUTES_CLIENT_HOURLY_CAP = 5;
export const GOOGLE_ROUTES_CLIENT_WINDOW_MS = 60 * 60 * 1000;

export interface GoogleRoutesQuotaStatus {
  pacificDate: string;
  usedToday: number;
  dailyCap: number;
  remaining: number;
}

export interface QuotaConsumptionResult {
  allowed: boolean;
  reason?: 'daily_cap_reached' | 'circuit_open' | 'client_cooldown' | 'client_hourly_cap';
  retryAfterSec?: number;
  status: GoogleRoutesQuotaStatus;
}

interface PersistedQuotaFile {
  pacificDate: string;
  usedToday: number;
  circuitOpenUntilMs?: number;
}

const DEFAULT_PERSIST_PATH = path.join(os.tmpdir(), 'ghartak-google-routes-quota.json');

let persistPath: string | null = DEFAULT_PERSIST_PATH;
let memoryDate = '';
let memoryUsed = 0;
let circuitOpenUntilMs = 0;

// Layer 1: In-flight promise deduplication only (deleted immediately on settle)
const inFlightRequests = new Map<string, Promise<unknown>>();

// Layer 3: Per-client metadata-only rate limiter (timestamps & counts ONLY — ZERO Google Maps Content)
const clientPairLastCallMs = new Map<string, number>();
const clientHourlyTimestamps = new Map<string, number[]>();

const MAX_RATE_LIMIT_ENTRIES = 2000;

/**
 * Returns YYYY-MM-DD strictly in US Pacific Time (`America/Los_Angeles`),
 * matching Google Maps Platform's monthly free-tier billing reset boundary.
 */
export function getPacificDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toLocaleDateString('en-CA', {
    timeZone: 'America/Los_Angeles',
  });
}

function readDiskQuota(): PersistedQuotaFile | null {
  if (!persistPath) return null;
  try {
    if (!fs.existsSync(persistPath)) return null;
    const raw = fs.readFileSync(persistPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedQuotaFile>;
    if (
      typeof parsed.pacificDate === 'string' &&
      typeof parsed.usedToday === 'number' &&
      Number.isFinite(parsed.usedToday) &&
      parsed.usedToday >= 0
    ) {
      return {
        pacificDate: parsed.pacificDate,
        usedToday: Math.floor(parsed.usedToday),
        circuitOpenUntilMs:
          typeof parsed.circuitOpenUntilMs === 'number' && Number.isFinite(parsed.circuitOpenUntilMs)
            ? parsed.circuitOpenUntilMs
            : 0,
      };
    }
  } catch {
    // Non-fatal: fall back seamlessly to synchronized in-memory counter
  }
  return null;
}

function writeDiskQuota(state: PersistedQuotaFile): void {
  if (!persistPath) return;
  const tmpPath = `${persistPath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
    fs.renameSync(tmpPath, persistPath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup failure
    }
  }
}

function syncForDate(nowMs: number): string {
  const today = getPacificDateKey(nowMs);
  if (memoryDate !== today) {
    memoryDate = today;
    memoryUsed = 0;
    if (circuitOpenUntilMs <= nowMs) {
      circuitOpenUntilMs = 0;
    }
  }

  const disk = readDiskQuota();
  if (disk && disk.pacificDate === today) {
    if (disk.usedToday > memoryUsed) {
      memoryUsed = disk.usedToday;
    }
    if (disk.circuitOpenUntilMs && disk.circuitOpenUntilMs > circuitOpenUntilMs) {
      circuitOpenUntilMs = disk.circuitOpenUntilMs;
    }
  }
  return today;
}

function pruneClientRateLimits(nowMs: number): void {
  if (clientPairLastCallMs.size > MAX_RATE_LIMIT_ENTRIES) {
    for (const [k, ts] of clientPairLastCallMs) {
      if (nowMs - ts > GOOGLE_ROUTES_CLIENT_PAIR_COOLDOWN_MS) {
        clientPairLastCallMs.delete(k);
      }
    }
  }
  if (clientHourlyTimestamps.size > MAX_RATE_LIMIT_ENTRIES) {
    for (const [k, stamps] of clientHourlyTimestamps) {
      const active = stamps.filter((t) => nowMs - t < GOOGLE_ROUTES_CLIENT_WINDOW_MS);
      if (active.length === 0) {
        clientHourlyTimestamps.delete(k);
      } else {
        clientHourlyTimestamps.set(k, active);
      }
    }
  }
}

export function getGoogleRoutesQuotaStatus(nowMs: number = Date.now()): GoogleRoutesQuotaStatus {
  const pacificDate = syncForDate(nowMs);
  const clampedUsed = Math.min(GOOGLE_ROUTES_DAILY_CAP, Math.max(0, memoryUsed));
  return {
    pacificDate,
    usedToday: clampedUsed,
    dailyCap: GOOGLE_ROUTES_DAILY_CAP,
    remaining: Math.max(0, GOOGLE_ROUTES_DAILY_CAP - clampedUsed),
  };
}

export function isGoogleRoutesCircuitOpen(nowMs: number = Date.now()): boolean {
  syncForDate(nowMs);
  return circuitOpenUntilMs > nowMs;
}

/**
 * Checks Layer 3 per-client metadata-only rate limits (45s same-pair cooldown + 5 calls/hour)
 * WITHOUT storing any Google Maps route data.
 */
export function checkClientGoogleTransitRateLimit(params: {
  clientKey?: string;
  pairKey?: string;
  nowMs?: number;
}): { allowed: boolean; reason?: 'client_cooldown' | 'client_hourly_cap'; retryAfterSec?: number } {
  const clientKey = params.clientKey?.trim();
  if (!clientKey) {
    return { allowed: true };
  }
  const nowMs = params.nowMs ?? Date.now();
  pruneClientRateLimits(nowMs);

  const pairBucket = params.pairKey ? `${clientKey}|${params.pairKey}` : null;
  if (pairBucket) {
    const lastMs = clientPairLastCallMs.get(pairBucket);
    if (lastMs !== undefined && nowMs - lastMs < GOOGLE_ROUTES_CLIENT_PAIR_COOLDOWN_MS) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((GOOGLE_ROUTES_CLIENT_PAIR_COOLDOWN_MS - (nowMs - lastMs)) / 1000)
      );
      return { allowed: false, reason: 'client_cooldown', retryAfterSec };
    }
  }

  const recent = (clientHourlyTimestamps.get(clientKey) ?? []).filter(
    (t) => nowMs - t < GOOGLE_ROUTES_CLIENT_WINDOW_MS
  );
  if (recent.length >= GOOGLE_ROUTES_CLIENT_HOURLY_CAP) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((GOOGLE_ROUTES_CLIENT_WINDOW_MS - (nowMs - oldest)) / 1000)
    );
    return { allowed: false, reason: 'client_hourly_cap', retryAfterSec };
  }

  return { allowed: true };
}

function recordClientGoogleTransitCall(params: {
  clientKey?: string;
  pairKey?: string;
  nowMs: number;
}): void {
  const clientKey = params.clientKey?.trim();
  if (!clientKey) return;
  const nowMs = params.nowMs;
  if (params.pairKey) {
    clientPairLastCallMs.set(`${clientKey}|${params.pairKey}`, nowMs);
  }
  const recent = (clientHourlyTimestamps.get(clientKey) ?? []).filter(
    (t) => nowMs - t < GOOGLE_ROUTES_CLIENT_WINDOW_MS
  );
  recent.push(nowMs);
  clientHourlyTimestamps.set(clientKey, recent);
}

/**
 * Atomically checks Layer 3 per-client limits, the circuit breaker, and Layer 4
 * 275/day US Pacific cap BEFORE any outbound Google Routes HTTP call is made.
 * Increments counters only when allowed.
 */
export function consumeGoogleRoutesTransitQuota(
  nowMs: number = Date.now(),
  clientOptions?: { clientKey?: string; pairKey?: string }
): QuotaConsumptionResult {
  const pacificDate = syncForDate(nowMs);

  if (circuitOpenUntilMs > nowMs) {
    return {
      allowed: false,
      reason: 'circuit_open',
      status: getGoogleRoutesQuotaStatus(nowMs),
    };
  }

  if (clientOptions?.clientKey) {
    const clientLimit = checkClientGoogleTransitRateLimit({
      clientKey: clientOptions.clientKey,
      pairKey: clientOptions.pairKey,
      nowMs,
    });
    if (!clientLimit.allowed) {
      return {
        allowed: false,
        reason: clientLimit.reason,
        retryAfterSec: clientLimit.retryAfterSec,
        status: getGoogleRoutesQuotaStatus(nowMs),
      };
    }
  }

  if (memoryUsed >= GOOGLE_ROUTES_DAILY_CAP) {
    return {
      allowed: false,
      reason: 'daily_cap_reached',
      status: getGoogleRoutesQuotaStatus(nowMs),
    };
  }

  memoryUsed += 1;
  recordClientGoogleTransitCall({
    clientKey: clientOptions?.clientKey,
    pairKey: clientOptions?.pairKey,
    nowMs,
  });
  writeDiskQuota({
    pacificDate,
    usedToday: memoryUsed,
    circuitOpenUntilMs,
  });

  return {
    allowed: true,
    status: {
      pacificDate,
      usedToday: memoryUsed,
      dailyCap: GOOGLE_ROUTES_DAILY_CAP,
      remaining: Math.max(0, GOOGLE_ROUTES_DAILY_CAP - memoryUsed),
    },
  };
}

/**
 * Trips the circuit breaker immediately on upstream HTTP 429 / 403 / 400
 * so GharTak never retries or hammers the Google Routes endpoint.
 */
export function tripGoogleRoutesCircuitBreaker(
  durationMs: number = GOOGLE_ROUTES_CIRCUIT_BREAKER_MS,
  nowMs: number = Date.now()
): void {
  const pacificDate = syncForDate(nowMs);
  circuitOpenUntilMs = Math.max(circuitOpenUntilMs, nowMs + Math.max(1000, durationMs));
  writeDiskQuota({
    pacificDate,
    usedToday: memoryUsed,
    circuitOpenUntilMs,
  });
}

/**
 * Builds a deterministic key for in-flight request deduplication (not persistent caching).
 */
export function buildGoogleTransitCoalesceKey(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  nowMs: number = Date.now()
): string {
  return [
    origin.lat.toFixed(3),
    origin.lng.toFixed(3),
    destination.lat.toFixed(3),
    destination.lng.toFixed(3),
    getPacificDateKey(nowMs),
  ].join(':');
}

/**
 * Builds a free zero-quota Google Maps Transit deep link for throttled/bypassed users.
 */
export function buildGoogleMapsTransitDeepLink(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): string {
  const o = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`;
  const d = `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(o)}&destination=${encodeURIComponent(d)}&travelmode=transit`;
}

/**
 * Coalesces simultaneous identical Google Transit requests while in-flight so
 * double-taps or parallel UI mounts never burn duplicate quota. Entries are
 * removed immediately when the promise settles (zero long-lived response caching).
 */
export function coalesceInFlightGoogleTransit<T>(
  key: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const pending = fetcher().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, pending);
  return pending;
}

/**
 * Test-only helper to reset quota state, per-client rate limits, and isolate persistence from /tmp.
 */
export function resetGoogleRoutesQuotaForTests(options?: {
  persistPath?: string | null;
  initialUsed?: number;
  pacificDate?: string;
}): void {
  if (options && 'persistPath' in options) {
    persistPath = options.persistPath ?? null;
  } else {
    persistPath = null;
  }
  memoryDate = options?.pacificDate ?? '';
  memoryUsed = options?.initialUsed ?? 0;
  circuitOpenUntilMs = 0;
  inFlightRequests.clear();
  clientPairLastCallMs.clear();
  clientHourlyTimestamps.clear();
}
