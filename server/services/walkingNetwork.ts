/**
 * Pedestrian walking network client for GharTak (Phase 2 — §8).
 *
 * Provides batched walking-time tables (`walkTable`), full pedestrian route
 * geometries (`walkRoute`), and GPS-to-footpath snapping (`snapToNetwork`)
 * backed by OSRM foot routing with strict caching, concurrency capping,
 * hard 3.5 s timeouts, and deterministic `estimated` fallback (never throws).
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export type WalkSource = 'osrm' | 'google_routes' | 'estimated';

export interface WalkLeg {
  distanceKm: number;
  durationMin: number;
  /** [lat, lng] pairs. Never exactly 2 points for >100m unless source === 'estimated'. */
  geometry: [number, number][];
  source: WalkSource;
}

export interface WalkTableEntry {
  index: number;
  durationMin: number;
  distanceKm: number;
  source: WalkSource;
}

export interface SnapToNetworkResult {
  coords: LatLng;
  offNetworkMeters: number;
  source: WalkSource;
}

const OSRM_FOOT_BASE = 'https://routing.openstreetmap.de/routed-foot';
const USER_AGENT = 'GharTak-Pune-Transit/3.0 (civic-transit-planner)';
const TIMEOUT_MS = 3_500;
const TABLE_CHUNK_SIZE = 90;
const MAX_CONCURRENT_REQUESTS = 4;
const WALK_SPEED_KMH = 4.8;
const FALLBACK_DETOUR_FACTOR = 1.25;
const CACHE_TTL_TABLE_ROUTE_MS = 24 * 60 * 60 * 1000;
const CACHE_TTL_NEAREST_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 4_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const tableCache = new Map<string, CacheEntry<WalkTableEntry>>();
const routeCache = new Map<string, CacheEntry<WalkLeg>>();
const nearestCache = new Map<string, CacheEntry<SnapToNetworkResult>>();

const OSRM_CIRCUIT_BREAKER_THRESHOLD = 3;
const OSRM_CIRCUIT_BREAKER_COOLDOWN_MS = 60_000;

let inFlightRequests = 0;
let consecutiveOsrmFailures = 0;
let osrmCooldownUntilMs = 0;

function isOsrmAvailable(nowMs: number): boolean {
  return nowMs >= osrmCooldownUntilMs;
}

function recordOsrmSuccess(): void {
  consecutiveOsrmFailures = 0;
  osrmCooldownUntilMs = 0;
}

function recordOsrmFailure(nowMs: number): void {
  consecutiveOsrmFailures += 1;
  if (consecutiveOsrmFailures >= OSRM_CIRCUIT_BREAKER_THRESHOLD) {
    osrmCooldownUntilMs = nowMs + OSRM_CIRCUIT_BREAKER_COOLDOWN_MS;
  }
}

function acquireSlot(): boolean {
  if (inFlightRequests >= MAX_CONCURRENT_REQUESTS) {
    return false;
  }
  inFlightRequests += 1;
  return true;
}

function releaseSlot(): void {
  inFlightRequests = Math.max(0, inFlightRequests - 1);
}

function round5(n: number): string {
  return (Math.round(n * 1e5) / 1e5).toFixed(5);
}

function coordKey(p: LatLng): string {
  return `${round5(p.lat)},${round5(p.lng)}`;
}

function pairKey(a: LatLng, b: LatLng): string {
  return `${coordKey(a)}->${coordKey(b)}`;
}

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string, nowMs: number): T | null {
  const hit = map.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= nowMs) {
    map.delete(key);
    return null;
  }
  return hit.value;
}

function setCached<T>(
  map: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
  nowMs: number
): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    let removed = 0;
    for (const [k, entry] of map.entries()) {
      if (entry.expiresAt <= nowMs || removed < 250) {
        map.delete(k);
        removed += 1;
      }
      if (removed >= 400) break;
    }
  }
  map.set(key, { value, expiresAt: nowMs + ttlMs });
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function estimatedWalkMetrics(from: LatLng, to: LatLng): { distanceKm: number; durationMin: number } {
  const meters = haversineMeters(from, to) * FALLBACK_DETOUR_FACTOR;
  const distanceKm = Math.round((meters / 1000) * 1000) / 1000;
  const durationMin =
    meters < 10 ? 0 : Math.max(1, Math.round((distanceKm / WALK_SPEED_KMH) * 60));
  return { distanceKm, durationMin };
}

function estimatedWalkLeg(from: LatLng, to: LatLng): WalkLeg {
  const { distanceKm, durationMin } = estimatedWalkMetrics(from, to);
  return {
    distanceKm,
    durationMin,
    geometry: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    source: 'estimated',
  };
}

function anchorEndpoints(
  rawPoints: [number, number][],
  from: LatLng,
  to: LatLng
): [number, number][] {
  const pts: [number, number][] = rawPoints.map(([lat, lng]) => [lat, lng]);
  if (pts.length === 0) {
    return [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ];
  }
  const startGapM = haversineMeters({ lat: pts[0][0], lng: pts[0][1] }, from);
  if (startGapM > 4 && startGapM <= 28) {
    pts.unshift([from.lat, from.lng]);
  }
  const last = pts[pts.length - 1];
  const endGapM = haversineMeters({ lat: last[0], lng: last[1] }, to);
  if (endGapM > 4 && endGapM <= 28) {
    pts.push([to.lat, to.lng]);
  }
  return pts.length >= 2
    ? pts
    : [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ];
}

interface OsrmTableResponse {
  code?: string;
  durations?: Array<Array<number | null>>;
  distances?: Array<Array<number | null>>;
}

interface OsrmRouteResponse {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      type?: string;
      coordinates?: [number, number][];
    };
  }>;
}

interface OsrmNearestResponse {
  code?: string;
  waypoints?: Array<{
    distance?: number;
    location?: [number, number];
  }>;
}

/**
 * Walking durations and distances from one origin to many candidates in batched
 * OSRM table requests (chunked at 90 coordinates, cached 24 h at 5 dp).
 * Never throws — falls back per-candidate to haversine * 1.25 at 4.8 km/h.
 */
export async function walkTable(
  from: LatLng,
  to: LatLng[],
  opts?: { maxMinutes?: number }
): Promise<WalkTableEntry[]> {
  if (!to.length) return [];
  const nowMs = Date.now();
  const results = new Array<WalkTableEntry>(to.length);
  const missingIndices: number[] = [];

  for (let i = 0; i < to.length; i += 1) {
    const target = to[i];
    const key = pairKey(from, target);
    const cached = getCached(tableCache, key, nowMs);
    if (cached) {
      results[i] = { ...cached, index: i };
    } else {
      missingIndices.push(i);
    }
  }

  for (let offset = 0; offset < missingIndices.length; offset += TABLE_CHUNK_SIZE) {
    const chunkIndices = missingIndices.slice(offset, offset + TABLE_CHUNK_SIZE);
    let fetched = false;

    if (isOsrmAvailable(nowMs) && acquireSlot()) {
      try {
        const coords = [
          `${from.lng},${from.lat}`,
          ...chunkIndices.map((idx) => `${to[idx].lng},${to[idx].lat}`),
        ].join(';');
        const destIndices = chunkIndices.map((_, k) => k + 1).join(';');
        const url = `${OSRM_FOOT_BASE}/table/v1/foot/${coords}?sources=0&destinations=${destIndices}&annotations=duration,distance`;

        const response = await fetch(url, {
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        });
        if (response.ok) {
          const data = (await response.json()) as OsrmTableResponse;
          const durationsRow = data.durations?.[0];
          const distancesRow = data.distances?.[0];
          if (
            data.code === 'Ok' &&
            Array.isArray(durationsRow) &&
            Array.isArray(distancesRow) &&
            durationsRow.length === chunkIndices.length
          ) {
            recordOsrmSuccess();
            for (let k = 0; k < chunkIndices.length; k += 1) {
              const idx = chunkIndices[k];
              const rawDur = durationsRow[k];
              const rawDist = distancesRow[k];
              if (
                typeof rawDur === 'number' &&
                Number.isFinite(rawDur) &&
                typeof rawDist === 'number' &&
                Number.isFinite(rawDist)
              ) {
                const distanceKm = Math.round((rawDist / 1000) * 1000) / 1000;
                const durationMin =
                  rawDist < 10 ? 0 : Math.max(1, Math.round(rawDur / 60));
                const entry: WalkTableEntry = {
                  index: idx,
                  distanceKm,
                  durationMin,
                  source: 'osrm',
                };
                results[idx] = entry;
                setCached(tableCache, pairKey(from, to[idx]), entry, CACHE_TTL_TABLE_ROUTE_MS, nowMs);
              } else {
                const est = estimatedWalkMetrics(from, to[idx]);
                results[idx] = { index: idx, ...est, source: 'estimated' };
              }
            }
            fetched = true;
          } else {
            recordOsrmFailure(Date.now());
          }
        } else {
          recordOsrmFailure(Date.now());
        }
      } catch {
        recordOsrmFailure(Date.now());
        // Fall through to deterministic estimated fallback
      } finally {
        releaseSlot();
      }
    }

    if (!fetched) {
      for (const idx of chunkIndices) {
        const est = estimatedWalkMetrics(from, to[idx]);
        results[idx] = { index: idx, ...est, source: 'estimated' };
      }
    }
  }

  if (typeof opts?.maxMinutes === 'number' && Number.isFinite(opts.maxMinutes)) {
    const cap = opts.maxMinutes;
    return results.filter((entry) => entry.durationMin <= cap);
  }
  return results;
}

/**
 * Full pedestrian route with street geometry, cached 24 h at 5 dp.
 * Guarantees non-`estimated` legs never collapse to a 2-point straight line when >100 m.
 * Never throws.
 */
export async function walkRoute(from: LatLng, to: LatLng): Promise<WalkLeg> {
  const straightMeters = haversineMeters(from, to);
  if (straightMeters < 5) {
    return {
      distanceKm: 0,
      durationMin: 0,
      geometry: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
      source: 'estimated',
    };
  }

  const nowMs = Date.now();
  const key = pairKey(from, to);
  const cached = getCached(routeCache, key, nowMs);
  if (cached) return cached;

  if (isOsrmAvailable(nowMs) && acquireSlot()) {
    const footServers = [
      `${OSRM_FOOT_BASE}/route/v1/foot`,
      'https://router.project-osrm.org/route/v1/foot',
    ];
    try {
      for (const baseUrl of footServers) {
        try {
          const url = `${baseUrl}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
          const response = await fetch(url, {
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
          });
          if (!response.ok) continue;
          const data = (await response.json()) as OsrmRouteResponse;
          const route = data.routes?.[0];
          const coords = route?.geometry?.coordinates;
          if (
            data.code === 'Ok' &&
            route &&
            typeof route.distance === 'number' &&
            typeof route.duration === 'number' &&
            Array.isArray(coords) &&
            coords.length >= 2
          ) {
            recordOsrmSuccess();
            const latLngPts: [number, number][] = coords.map(([lng, lat]) => [lat, lng]);
            const anchored = anchorEndpoints(latLngPts, from, to);
            const distanceKm = Math.round((route.distance / 1000) * 1000) / 1000;
            const durationMin = Math.max(1, Math.round(route.duration / 60));

            // Enforce §8.2 #6: never label a 2-point straight line as non-estimated when > 100 m
            const source: WalkSource =
              anchored.length <= 2 && straightMeters > 100 ? 'estimated' : 'osrm';

            const leg: WalkLeg = {
              distanceKm,
              durationMin,
              geometry: anchored,
              source,
            };
            setCached(routeCache, key, leg, CACHE_TTL_TABLE_ROUTE_MS, nowMs);
            return leg;
          }
        } catch {
          // Try next OSRM foot mirror
        }
      }
      recordOsrmFailure(Date.now());
    } finally {
      releaseSlot();
    }
  }

  return estimatedWalkLeg(from, to);
}

/**
 * Snaps a GPS point onto the nearest pedestrian network segment, cached 6 h at 5 dp.
 * Never throws — returns the input coordinate with `source: 'estimated'` on failure.
 */
export async function snapToNetwork(p: LatLng): Promise<SnapToNetworkResult> {
  const nowMs = Date.now();
  const key = coordKey(p);
  const cached = getCached(nearestCache, key, nowMs);
  if (cached) return cached;

  if (isOsrmAvailable(nowMs) && acquireSlot()) {
    try {
      const url = `${OSRM_FOOT_BASE}/nearest/v1/foot/${p.lng},${p.lat}?number=1`;
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      if (response.ok) {
        const data = (await response.json()) as OsrmNearestResponse;
        const wp = data.waypoints?.[0];
        if (
          data.code === 'Ok' &&
          wp &&
          Array.isArray(wp.location) &&
          wp.location.length >= 2 &&
          Number.isFinite(wp.location[0]) &&
          Number.isFinite(wp.location[1])
        ) {
          recordOsrmSuccess();
          const snapped: LatLng = { lat: wp.location[1], lng: wp.location[0] };
          const offNetworkMeters =
            typeof wp.distance === 'number' && Number.isFinite(wp.distance)
              ? Math.round(wp.distance)
              : Math.round(haversineMeters(p, snapped));
          const result: SnapToNetworkResult = {
            coords: snapped,
            offNetworkMeters,
            source: 'osrm',
          };
          setCached(nearestCache, key, result, CACHE_TTL_NEAREST_MS, nowMs);
          return result;
        }
        recordOsrmFailure(Date.now());
      } else {
        recordOsrmFailure(Date.now());
      }
    } catch {
      recordOsrmFailure(Date.now());
      // Fall back cleanly below
    } finally {
      releaseSlot();
    }
  }

  return { coords: p, offNetworkMeters: 0, source: 'estimated' };
}

export function clearWalkingNetworkCache(): void {
  tableCache.clear();
  routeCache.clear();
  nearestCache.clear();
  consecutiveOsrmFailures = 0;
  osrmCooldownUntilMs = 0;
}
