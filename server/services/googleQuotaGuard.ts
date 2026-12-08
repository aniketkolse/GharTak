import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Server-side zero-billing safety guard for Google Maps Platform Routes API
 * (Essentials SKU — 10,000 free calls/month, resets midnight America/Los_Angeles).
 *
 * Safeguards:
 * 1. US Pacific timezone daily boundary (`America/Los_Angeles`) so month-boundary
 *    UTC/IST offsets can never push monthly volume past the 10,000 free tier.
 * 2. Strict 275 calls/day hard cap (275 × 31 = 8,525 < 10,000/month) checked
 *    atomically BEFORE any outbound HTTP request to `routes.googleapis.com`.
 * 3. Synchronized in-memory + atomic container-disk persistence (`/tmp`) so
 *    container restarts do not reset daily usage, without requiring Admin SDK.
 * 4. Immediate circuit breaker on HTTP 429 / 403 / 400 (zero automatic retries).
 * 5. In-flight request coalescing only (no persistent or long-lived caching of
 *    Google Transit responses, preserving GMP ToS §3.2.3 compliance).
 */

export const GOOGLE_ROUTES_DAILY_CAP = 275;

export const GOOGLE_ROUTES_ESSENTIALS_FIELD_MASK =
  'routes.distanceMeters,routes.duration,routes.legs.steps.distanceMeters,routes.legs.steps.transitDetails';

export const GOOGLE_ROUTES_CIRCUIT_BREAKER_MS = 15 * 60 * 1000;

export interface GoogleRoutesQuotaStatus {
  pacificDate: string;
  usedToday: number;
  dailyCap: number;
  remaining: number;
}

export interface QuotaConsumptionResult {
  allowed: boolean;
  reason?: 'daily_cap_reached' | 'circuit_open';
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

const inFlightRequests = new Map<string, Promise<unknown>>();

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
 * Atomically checks the 275/day US Pacific cap and circuit breaker BEFORE any
 * outbound Google Routes HTTP call is made. Increments the counter only when allowed.
 */
export function consumeGoogleRoutesTransitQuota(
  nowMs: number = Date.now()
): QuotaConsumptionResult {
  const pacificDate = syncForDate(nowMs);

  if (circuitOpenUntilMs > nowMs) {
    return {
      allowed: false,
      reason: 'circuit_open',
      status: getGoogleRoutesQuotaStatus(nowMs),
    };
  }

  if (memoryUsed >= GOOGLE_ROUTES_DAILY_CAP) {
    return {
      allowed: false,
      reason: 'daily_cap_reached',
      status: getGoogleRoutesQuotaStatus(nowMs),
    };
  }

  memoryUsed += 1;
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
 * Test-only helper to reset quota state and isolate persistence from /tmp.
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
}
