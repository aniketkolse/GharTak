/**
 * Free-Tier Budget Guard & ToS-Compliant Ephemeral Cache Utilities
 *
 * Ensures GharTak stays strictly within Google Maps Platform monthly free SKU caps
 * (10,000 Essentials / 5,000 Pro calls per month -> conservative daily soft ceilings)
 * and never caches Google Maps Content persistently or beyond transient session TTLs.
 */

export type GoogleMapsSkuBucket =
  | 'routes_essentials'
  | 'geocoding_essentials'
  | 'places_autocomplete_essentials'
  | 'places_details_essentials'
  | 'routes_transit';

interface BucketState {
  dayKey: string;
  used: number;
  haltedUntilMs: number;
}

/**
 * Conservative daily soft ceilings well below Google Maps Platform free monthly caps:
 * - Essentials SKUs get 10,000 free calls/month (~333/day) -> cap at 220/day (~6,600/month max)
 * - Transit/Pro-adjacent calls -> cap at 80/day (~2,400/month max)
 */
const DAILY_FREE_CAPS: Record<GoogleMapsSkuBucket, number> = {
  routes_essentials: 220,
  geocoding_essentials: 220,
  places_autocomplete_essentials: 220,
  places_details_essentials: 220,
  routes_transit: 80,
};

const buckets = new Map<GoogleMapsSkuBucket, BucketState>();

function currentUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getBucket(bucket: GoogleMapsSkuBucket): BucketState {
  const today = currentUtcDayKey();
  const existing = buckets.get(bucket);
  if (!existing || existing.dayKey !== today) {
    const fresh: BucketState = { dayKey: today, used: 0, haltedUntilMs: 0 };
    buckets.set(bucket, fresh);
    return fresh;
  }
  return existing;
}

/**
 * Returns true and increments the daily counter ONLY if the bucket is under its
 * conservative free-tier daily cap and not circuit-broken by a 429/403 response.
 */
export function consumeGoogleFreeTierSlot(bucket: GoogleMapsSkuBucket): boolean {
  const state = getBucket(bucket);
  if (Date.now() < state.haltedUntilMs) return false;
  const limit = DAILY_FREE_CAPS[bucket];
  if (state.used >= limit) return false;
  state.used += 1;
  return true;
}

/**
 * Immediately halts a bucket on HTTP 429 / 403 / OVER_QUERY_LIMIT so we never
 * retry rate-limited requests or risk overage charges.
 */
export function haltGoogleFreeTierBucket(
  bucket: GoogleMapsSkuBucket,
  durationMs = 15 * 60_000
): void {
  const state = getBucket(bucket);
  state.haltedUntilMs = Math.max(state.haltedUntilMs, Date.now() + durationMs);
}

/**
 * Bounded, short-TTL in-memory cache (default 15 min, max 200 entries).
 * Complies with Google Maps Platform Service Specific Terms (no persistent storage,
 * no long-term caching beyond permitted windows).
 */
export class BoundedTtlCache<V> {
  private readonly store = new Map<string, { value: V; expiresAtMs: number }>();

  constructor(
    private readonly maxEntries = 200,
    private readonly ttlMs = 15 * 60_000
  ) {}

  get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  set(key: string, value: V): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAtMs: Date.now() + this.ttlMs });
  }
}
