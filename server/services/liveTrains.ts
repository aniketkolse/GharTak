/**
 * Pluggable GTFS-RT + Honest Timetable-Projected Live Metro Train Tracker
 *
 * - If GTFS_RT_FEED_URL is set and reachable, ingests real GTFS-RT vehicle positions (`source: 'gtfs-rt'`).
 * - Otherwise projects live interpolated positions from verified Pune Metro timetables
 *   and station coordinates (`source: 'timetable-projected'`).
 * - Outside IST service hours, returns 0 active trains (honesty rule).
 */
import { getLine, getMapPayload, type TransitLineId } from './transitEngine';
import { haversineKm } from './geo';
import { minutesOfHhMm, nowISTParts } from './ist';

export type LiveTrainSource = 'gtfs-rt' | 'timetable-projected';

export interface LiveTrainVehicle {
  id: string;
  lineId: TransitLineId;
  lineLabel: string;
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
  distanceToNextKm: number;
  distanceTraveledKm: number;
  remainingRouteKm: number;
  totalRouteKm: number;
  speedKmh: number;
  status: 'IN_TRANSIT_TO' | 'STOPPED_AT';
  source: LiveTrainSource;
  updatedAtIso: string;
}

export interface LiveTrainsFeedResponse {
  trains: LiveTrainVehicle[];
  source: LiveTrainSource;
  feedConfigured: boolean;
  serviceActive: boolean;
  realServiceActive?: boolean;
  previewMode?: boolean;
  note: string;
  updatedAtIso: string;
}

function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}

function isPeakTime(minutesOfDay: number, peakWindows: string[]): boolean {
  for (const w of peakWindows) {
    const [startRaw, endRaw] = w.split('-');
    const s = minutesOfHhMm(startRaw);
    const e = minutesOfHhMm(endRaw);
    if (s !== null && e !== null && minutesOfDay >= s && minutesOfDay < e) return true;
  }
  return false;
}

function findClosestPathIdx(
  pathPts: Array<{ lat: number; lng: number }>,
  target: { lat: number; lng: number },
  minIdx = 0
): number {
  let bestIdx = minIdx;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = minIdx; i < pathPts.length; i += 1) {
    const d = (pathPts[i].lat - target.lat) ** 2 + (pathPts[i].lng - target.lng) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function interpolateAlongCorridor(
  pts: Array<{ lat: number; lng: number }>,
  frac: number
): { lat: number; lng: number; bearingDeg: number } {
  if (pts.length <= 1) {
    return { lat: pts[0]?.lat ?? 18.5269, lng: pts[0]?.lng ?? 73.858, bearingDeg: 0 };
  }
  if (pts.length === 2) {
    const a = pts[0];
    const b = pts[1];
    return {
      lat: Number((a.lat + (b.lat - a.lat) * frac).toFixed(6)),
      lng: Number((a.lng + (b.lng - a.lng) * frac).toFixed(6)),
      bearingDeg: computeBearingDeg(a.lat, a.lng, b.lat, b.lng),
    };
  }
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + haversineKm(pts[i - 1], pts[i]));
  }
  const total = cum[cum.length - 1];
  if (total <= 0) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    return {
      lat: Number(a.lat.toFixed(6)),
      lng: Number(a.lng.toFixed(6)),
      bearingDeg: computeBearingDeg(a.lat, a.lng, b.lat, b.lng),
    };
  }
  const targetKm = Math.min(total, Math.max(0, frac * total));
  let seg = 0;
  while (seg < cum.length - 2 && cum[seg + 1] < targetKm) {
    seg += 1;
  }
  const segLen = Math.max(1e-6, cum[seg + 1] - cum[seg]);
  const localFrac = Math.min(1, Math.max(0, (targetKm - cum[seg]) / segLen));
  const a = pts[seg];
  const b = pts[seg + 1];
  return {
    lat: Number((a.lat + (b.lat - a.lat) * localFrac).toFixed(6)),
    lng: Number((a.lng + (b.lng - a.lng) * localFrac).toFixed(6)),
    bearingDeg: computeBearingDeg(a.lat, a.lng, b.lat, b.lng),
  };
}

export function computeTimetableProjectedTrains(params?: {
  nowMs?: number;
  timeIST?: string | null;
  lineId?: TransitLineId | null;
  preview?: boolean;
}): LiveTrainsFeedResponse {
  const nowMs = params?.nowMs ?? Date.now();
  const istOverrideMin = minutesOfHhMm(params?.timeIST ?? null);
  const ist = nowISTParts(new Date(nowMs));
  const subMinuteSec = (nowMs % 60_000) / 1000;
  const realMinutesFloat =
    istOverrideMin !== null
      ? istOverrideMin
      : ist.minutesOfDay + subMinuteSec / 60;

  const mapPayload = getMapPayload();
  const realServiceActive = realMinutesFloat >= 6 * 60 && realMinutesFloat <= 22 * 60 + 30;
  const previewActive = Boolean(params?.preview && !realServiceActive);
  // Smoothly advancing peak-hour virtual clock (09:15 -> 10:00 IST) when previewing after hours
  const nowMinutesFloat = previewActive
    ? 9 * 60 + 15 + ((nowMs / 60_000) % 45)
    : realMinutesFloat;

  const trains: LiveTrainVehicle[] = [];
  let anyServiceActive = false;

  for (const linePayload of mapPayload.lines) {
    if (params?.lineId && linePayload.id !== params.lineId) continue;
    const lineMeta = getLine(linePayload.id);
    const firstMin = minutesOfHhMm(lineMeta.firstTrain) ?? 6 * 60;
    const lastMin = minutesOfHhMm(lineMeta.lastTrain) ?? 22 * 60 + 30;
    const stations = linePayload.stations;
    if (stations.length < 2) continue;

    const lineDisplayLabel =
      linePayload.id === 'aqua'
        ? 'Blue Line (Aqua)'
        : linePayload.id === 'purple'
          ? 'Purple Line'
          : 'Pink Line';

    const totalRouteKm = Math.max(
      1,
      Math.round((lineMeta.routeDistanceKm || 15) * 10) / 10
    );

    if (nowMinutesFloat < firstMin || nowMinutesFloat > lastMin) {
      const startSt = stations[0];
      const secondSt = stations[1];
      const endSt = stations[stations.length - 1];
      const prevEndSt = stations[stations.length - 2];

      trains.push(
        {
          id: `${linePayload.id}-PARK-START`,
          lineId: linePayload.id,
          lineLabel: lineDisplayLabel,
          direction: 'forward',
          directionLabel: `Parked at ${startSt.name.en} · Resumes 6:00 AM`,
          lat: startSt.lat,
          lng: startSt.lng,
          bearingDeg: computeBearingDeg(startSt.lat, startSt.lng, secondSt.lat, secondSt.lng),
          fromStationId: startSt.id,
          fromStationName: startSt.name.en,
          nextStationId: startSt.id,
          nextStationName: startSt.name.en,
          etaMinutes: 0,
          distanceToNextKm: 0,
          distanceTraveledKm: 0,
          remainingRouteKm: totalRouteKm,
          totalRouteKm,
          speedKmh: 0,
          status: 'STOPPED_AT',
          source: 'timetable-projected',
          updatedAtIso: new Date(nowMs).toISOString(),
        },
        {
          id: `${linePayload.id}-PARK-END`,
          lineId: linePayload.id,
          lineLabel: lineDisplayLabel,
          direction: 'reverse',
          directionLabel: `Parked at ${endSt.name.en} · Resumes 6:00 AM`,
          lat: endSt.lat,
          lng: endSt.lng,
          bearingDeg: computeBearingDeg(endSt.lat, endSt.lng, prevEndSt.lat, prevEndSt.lng),
          fromStationId: endSt.id,
          fromStationName: endSt.name.en,
          nextStationId: endSt.id,
          nextStationName: endSt.name.en,
          etaMinutes: 0,
          distanceToNextKm: 0,
          distanceTraveledKm: totalRouteKm,
          remainingRouteKm: 0,
          totalRouteKm,
          speedKmh: 0,
          status: 'STOPPED_AT',
          source: 'timetable-projected',
          updatedAtIso: new Date(nowMs).toISOString(),
        }
      );
      continue;
    }

    anyServiceActive = true;
    const headwayMin = isPeakTime(nowMinutesFloat, lineMeta.peakWindows)
      ? lineMeta.headwayMinutes.peak
      : lineMeta.headwayMinutes.offPeak;
    const secPerStop = Math.max(1.5, lineMeta.minutesPerStop);
    const totalSegments = stations.length - 1;
    const totalTripMin = totalSegments * secPerStop;

    const forwardCorridor =
      linePayload.corridorPath && linePayload.corridorPath.length >= stations.length
        ? linePayload.corridorPath
        : stations.map((s) => ({ lat: s.lat, lng: s.lng }));

    for (const direction of ['forward', 'reverse'] as const) {
      const ordered = direction === 'forward' ? stations : stations.slice().reverse();
      const orderedCorridor =
        direction === 'forward' ? forwardCorridor : forwardCorridor.slice().reverse();

      const stationCorridorIndices: number[] = [];
      let searchFrom = 0;
      for (const st of ordered) {
        const foundIdx = findClosestPathIdx(orderedCorridor, st, searchFrom);
        stationCorridorIndices.push(foundIdx);
        searchFrom = foundIdx;
      }

      const terminalName = ordered[ordered.length - 1].name.en;
      const offsetShift = direction === 'forward' ? 0 : headwayMin / 2;

      const cumulativeKm: number[] = [0];
      for (let idx = 1; idx < ordered.length; idx += 1) {
        const segKm = haversineKm(
          { lat: ordered[idx - 1].lat, lng: ordered[idx - 1].lng },
          { lat: ordered[idx].lat, lng: ordered[idx].lng }
        );
        cumulativeKm.push(cumulativeKm[idx - 1] + segKm);
      }
      const totalRouteKm = Math.max(
        1,
        Math.round((lineMeta.routeDistanceKm || cumulativeKm[cumulativeKm.length - 1] || 15) * 10) / 10
      );
      const rawTotalKm = Math.max(0.5, cumulativeKm[cumulativeKm.length - 1]);
      const scaleFactor = totalRouteKm / rawTotalKm;

      const earliestDeparture = Math.max(firstMin, nowMinutesFloat - totalTripMin);
      const latestDeparture = Math.min(lastMin, nowMinutesFloat);

      const firstSlot = Math.ceil((earliestDeparture - firstMin - offsetShift) / headwayMin);
      const lastSlot = Math.floor((latestDeparture - firstMin - offsetShift) / headwayMin);

      for (let slot = Math.max(0, firstSlot); slot <= lastSlot; slot += 1) {
        const departMin = firstMin + offsetShift + slot * headwayMin;
        const elapsedMin = nowMinutesFloat - departMin;
        if (elapsedMin < 0 || elapsedMin > totalTripMin) continue;

        const exactSegmentFloat = elapsedMin / secPerStop;
        const segIdx = Math.min(totalSegments - 1, Math.max(0, Math.floor(exactSegmentFloat)));
        const frac = Math.min(1, Math.max(0, exactSegmentFloat - segIdx));

        const fromSt = ordered[segIdx];
        const nextSt = ordered[segIdx + 1];
        const pathStart = stationCorridorIndices[segIdx] ?? segIdx;
        const pathEnd = Math.max(pathStart, stationCorridorIndices[segIdx + 1] ?? segIdx + 1);
        const subPolyline = [
          { lat: fromSt.lat, lng: fromSt.lng },
          ...orderedCorridor.slice(pathStart + 1, pathEnd),
          { lat: nextSt.lat, lng: nextSt.lng },
        ];
        const interp = interpolateAlongCorridor(subPolyline, frac);
        const lat = interp.lat;
        const lng = interp.lng;
        const etaMinutes = Math.max(0, Math.round((1 - frac) * secPerStop * 10) / 10);
        const status = frac < 0.08 || frac > 0.94 ? 'STOPPED_AT' : 'IN_TRANSIT_TO';

        const traveledRawKm =
          cumulativeKm[segIdx] + (cumulativeKm[segIdx + 1] - cumulativeKm[segIdx]) * frac;
        const distanceTraveledKm = Math.min(
          totalRouteKm,
          Math.max(0, Math.round(traveledRawKm * scaleFactor * 10) / 10)
        );
        const remainingRouteKm = Math.max(
          0,
          Math.round((totalRouteKm - distanceTraveledKm) * 10) / 10
        );
        const distanceToNextKm = Math.max(
          0.1,
          Math.round(haversineKm({ lat, lng }, { lat: nextSt.lat, lng: nextSt.lng }) * 10) / 10
        );

        trains.push({
          id: `${linePayload.id}-${direction === 'forward' ? 'F' : 'R'}-${slot}`,
          lineId: linePayload.id,
          lineLabel: lineDisplayLabel,
          direction,
          directionLabel: `Towards ${terminalName}`,
          lat,
          lng,
          bearingDeg: interp.bearingDeg,
          fromStationId: fromSt.id,
          fromStationName: fromSt.name.en,
          nextStationId: nextSt.id,
          nextStationName: nextSt.name.en,
          etaMinutes,
          distanceToNextKm,
          distanceTraveledKm,
          remainingRouteKm,
          totalRouteKm,
          speedKmh: status === 'STOPPED_AT' ? 0 : 34,
          status,
          source: 'timetable-projected',
          updatedAtIso: new Date(nowMs).toISOString(),
        });
      }
    }
  }

  return {
    trains,
    source: 'timetable-projected',
    feedConfigured: Boolean(process.env.GTFS_RT_FEED_URL?.trim()),
    serviceActive: anyServiceActive,
    realServiceActive,
    previewMode: previewActive,
    note: previewActive
      ? 'Preview Mode: Pune Metro real service is closed (10:30 PM – 6:00 AM IST). Showing peak-hour preview trains.'
      : anyServiceActive
        ? 'Timetable-projected live tracker along Pune Metro corridors (plug GTFS_RT_FEED_URL for live GPS telemetry).'
        : 'Metro service is closed for the night (10:30 PM – 6:00 AM IST); first train resumes at 06:00 AM.',
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

let cachedGtfsFeed: { expiresAtMs: number; payload: LiveTrainsFeedResponse } | null = null;

function mapRouteToLineId(routeRaw: string): TransitLineId {
  const lower = routeRaw.toLowerCase();
  if (lower.includes('purple') || lower.includes('line1') || lower.includes('l1')) return 'purple';
  if (lower.includes('aqua') || lower.includes('line2') || lower.includes('l2')) return 'aqua';
  return 'pink';
}

export async function getLiveMetroTrains(params?: {
  lineId?: TransitLineId | null;
  timeIST?: string | null;
  preview?: boolean;
}): Promise<LiveTrainsFeedResponse> {
  const feedUrl = process.env.GTFS_RT_FEED_URL?.trim();
  if (feedUrl && !params?.timeIST && !params?.preview) {
    if (cachedGtfsFeed && cachedGtfsFeed.expiresAtMs > Date.now()) {
      return params?.lineId
        ? {
            ...cachedGtfsFeed.payload,
            trains: cachedGtfsFeed.payload.trains.filter((t) => t.lineId === params.lineId),
          }
        : cachedGtfsFeed.payload;
    }

    try {
      const headers: Record<string, string> = {
        'User-Agent': 'GharTak/1.0 (Pune Metro Tracker)',
      };
      if (process.env.GTFS_RT_API_KEY?.trim()) {
        headers.Authorization = `Bearer ${process.env.GTFS_RT_API_KEY.trim()}`;
      }
      const res = await fetch(feedUrl, {
        headers,
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          entity?: Array<{
            id?: string;
            vehicle?: {
              position?: { latitude?: number; longitude?: number; bearing?: number; speed?: number };
              trip?: { route_id?: string; routeId?: string; direction_id?: number };
              stop_id?: string;
              current_status?: string;
            };
          }>;
        };
        const entities = Array.isArray(json.entity) ? json.entity : [];
        const gtfsTrains: LiveTrainVehicle[] = [];
        for (const ent of entities) {
          const v = ent.vehicle;
          const lat = Number(v?.position?.latitude);
          const lng = Number(v?.position?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const routeId = String(v?.trip?.route_id ?? v?.trip?.routeId ?? 'pink');
          const lineId = mapRouteToLineId(routeId);
          const dir = v?.trip?.direction_id === 1 ? 'reverse' : 'forward';
          const stopId = String(v?.stop_id ?? 'district-court');
          gtfsTrains.push({
            id: String(ent.id ?? `gtfs-${gtfsTrains.length + 1}`),
            lineId,
            lineLabel:
              lineId === 'aqua' ? 'Blue Line (Aqua)' : lineId === 'purple' ? 'Purple Line' : 'Pink Line',
            direction: dir,
            directionLabel:
              lineId === 'pink'
                ? dir === 'forward'
                  ? 'Towards District Court'
                  : 'Towards Maan'
                : lineId === 'purple'
                  ? dir === 'forward'
                    ? 'Towards Swargate'
                    : 'Towards PCMC'
                  : dir === 'forward'
                    ? 'Towards Ramwadi'
                    : 'Towards Vanaz',
            lat,
            lng,
            bearingDeg: Number(v?.position?.bearing ?? 0),
            fromStationId: stopId,
            fromStationName: stopId,
            nextStationId: stopId,
            nextStationName: stopId,
            etaMinutes: 2,
            distanceToNextKm: 0.8,
            distanceTraveledKm: 5.0,
            remainingRouteKm: 11.0,
            totalRouteKm: 16.0,
            speedKmh: Math.round((Number(v?.position?.speed ?? 9.5) || 9.5) * 3.6),
            status: v?.current_status === 'STOPPED_AT' ? 'STOPPED_AT' : 'IN_TRANSIT_TO',
            source: 'gtfs-rt',
            updatedAtIso: new Date().toISOString(),
          });
        }
        if (gtfsTrains.length > 0) {
          const payload: LiveTrainsFeedResponse = {
            trains: gtfsTrains,
            source: 'gtfs-rt',
            feedConfigured: true,
            serviceActive: true,
            note: 'Live GTFS-RT train telemetry active.',
            updatedAtIso: new Date().toISOString(),
          };
          cachedGtfsFeed = { expiresAtMs: Date.now() + 4000, payload };
          return params?.lineId
            ? { ...payload, trains: gtfsTrains.filter((t) => t.lineId === params.lineId) }
            : payload;
        }
      }
    } catch (err) {
      console.warn('[liveTrains] GTFS-RT upstream unavailable, falling back to timetable tracker:', err instanceof Error ? err.message : err);
    }
  }

  return computeTimetableProjectedTrains({
    timeIST: params?.timeIST ?? null,
    lineId: params?.lineId ?? null,
    preview: Boolean(params?.preview),
  });
}
