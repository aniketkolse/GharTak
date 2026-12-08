/**
 * Deterministic Pune transit engine.
 *
 * This module is the ONLY place that computes a metro schedule, a bus match, an
 * auto fare or a live-alert summary. Gemini may phrase the output, but it never
 * originates a schedule, bus number or fare.
 *
 * Data: server/data/pune_metro_network.json + server/data/pmpml_routes.json
 * Clock: always IST (see ./ist.ts)
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  formatMinutes,
  isLateEveningNoSurcharge,
  isNightWindowIST,
  minutesOfHhMm,
  nowISTParts,
} from './ist';
import { geocodePune, haversineKm, roadRoute, type GeoPoint } from './geo';
import {
  loadGtfsBusData,
  loadGtfsMetroData,
  resolveBusRouteIdsByNumber,
  type GtfsBusDataset,
  type GtfsBusRoute,
} from './gtfsData';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type Lang = 'en' | 'mr' | 'hi';
export interface LocalizedText {
  en: string;
  mr: string;
  hi: string;
}
export type TransitLineId = 'pink' | 'purple' | 'aqua';
export type StationStatus = 'OPEN' | 'CLOSED';
export type DistanceSource = 'user' | 'google_routes' | 'osrm' | 'haversine';
export type ErrorCode = 'BAD_REQUEST' | 'NOT_FOUND' | 'UPSTREAM_TIMEOUT' | 'INTERNAL';

export type EngineResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; error: string };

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
  routeId?: string;
  routeNumber: string;
  displayName: string;
  direction?: 'UP' | 'DOWN';
  headsign?: string;
  kind: 'metro-feeder' | 'city';
  origin: string;
  destination: string;
  viaStops: string[];
  stops?: Array<{ id: string; name: string; lat: number; lng: number }>;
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
    routeId?: string | null;
  };
  matches: PmpmlRoute[];
  fallbackUsed: boolean;
  generatedAtIso: string;
}

export interface AutoFareResponse {
  mode: 'distance' | 'point-to-point';
  distanceKm: number;
  distanceSource: DistanceSource;
  baseFareInr: 30;
  baseDistanceKm: 1.5;
  extraDistanceKm: number;
  extraFareInr: number;
  dayFareInr: number;
  isNightWindow: boolean;
  nightWindow: '00:00-05:00';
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

export interface ReportLike {
  id: string;
  stationId: string;
  stationName?: string;
  station?: string;
  exit?: string;
  problemType?: string;
  type?: string;
  expiresAtMs: number;
  confirmations?: number;
}

// ---------------------------------------------------------------------------
// Dataset
// ---------------------------------------------------------------------------

interface NetworkStation {
  id: string;
  name: LocalizedText;
  aliases: string[];
  type: 'elevated' | 'underground';
  lat: number;
  lng: number;
  facilitiesVerified: boolean;
  exits: string[];
  lifts: string[];
  singleStaircaseWarning: boolean;
  frequencyEstimate: string;
  feederBuses: Array<{ route: string; to: string; frequency: string; lastBus: string }>;
  seniorNote: string;
  lastTrainTowardsDistrictCourt?: string;
  lastTrainTowardsMaan?: string;
  feederBusLastTime?: string;
  interchange?: string[];
  interchangeNote?: string;
  note?: string;
}

interface Membership {
  stationId: string;
  code: string;
  sequence: number;
  status: StationStatus;
  redirectStationId: string | null;
}

interface FareSlab {
  maxKm: number | null;
  fareInr: number;
}

interface NetworkLine {
  id: TransitLineId;
  legacyId: string;
  name: LocalizedText;
  operator: string;
  route: string;
  colorVar: string;
  firstTrain: string;
  lastTrain: string;
  lastTrainNote?: string;
  headwayMinutes: { peak: number; offPeak: number };
  peakWindows: string[];
  minutesPerStop: number;
  routeDistanceKm: number;
  corridorPath?: Array<[number, number]>;
  membership: Membership[];
}

interface AutoFareRules {
  baseFareInr: number;
  baseDistanceKm: number;
  perKmInr: number;
  nightSurchargePercent: number;
  nightWindow: string;
  ruleSummary: LocalizedText;
}

interface NetworkFile {
  lastUpdated: string;
  stations: Record<string, NetworkStation>;
  lines: NetworkLine[];
  metroFare: Record<TransitLineId, { slabs: FareSlab[]; operator: string; note: string }>;
  autoFare: AutoFareRules;
}

interface PmpmlFile {
  routes: PmpmlRoute[];
}

function readJson<T>(relativePath: string): T {
  const absolute = path.resolve(process.cwd(), relativePath);
  return JSON.parse(fs.readFileSync(absolute, 'utf8')) as T;
}

let networkCache: NetworkFile | null = null;
let pmpmlCache: PmpmlFile | null = null;
const distanceFactorCache = new Map<TransitLineId, number>();

export function getNetwork(): NetworkFile {
  if (!networkCache) networkCache = readJson<NetworkFile>('server/data/pune_metro_network.json');
  return networkCache;
}

export function getPmpmlRoutes(): PmpmlRoute[] {
  if (!pmpmlCache) pmpmlCache = readJson<PmpmlFile>('server/data/pmpml_routes.json');
  return pmpmlCache.routes;
}

export function getLine(lineId: TransitLineId): NetworkLine {
  const line = getNetwork().lines.find((l) => l.id === lineId);
  if (!line) throw new Error(`unknown transit line "${lineId}"`);
  return line;
}

export function getStationRecord(stationId: string): NetworkStation | null {
  return getNetwork().stations[stationId] ?? null;
}

/** Multiplier that scales straight-line distance to published route length. */
export function getDistanceFactor(lineId: TransitLineId): number {
  if (distanceFactorCache.has(lineId)) return distanceFactorCache.get(lineId)!;
  const line = getLine(lineId);
  let straight = 0;
  for (let i = 1; i < line.membership.length; i += 1) {
    straight += haversineKm(
      getStationRecord(line.membership[i - 1].stationId) as GeoPoint,
      getStationRecord(line.membership[i].stationId) as GeoPoint
    );
  }
  const factor = straight > 0 ? line.routeDistanceKm / straight : 1;
  distanceFactorCache.set(lineId, factor);
  return factor;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function pick(lang: Lang, en: string, mr: string, hi: string): string {
  if (lang === 'mr') return mr;
  if (lang === 'hi') return hi;
  return en;
}

// ---------------------------------------------------------------------------
// Station resolution
// ---------------------------------------------------------------------------

interface StationEntry {
  line: NetworkLine;
  member: Membership;
  station: NetworkStation;
}

function normalize(value: string): string {
  // Keep combining marks (\p{M}) so Devanagari matras survive normalisation.
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchScore(query: string, entry: StationEntry): number {
  const q = normalize(query);
  if (!q) return 0;
  const names = [
    entry.member.stationId,
    entry.member.code,
    entry.station.name.en,
    entry.station.name.mr,
    entry.station.name.hi,
    ...(entry.station.aliases ?? []),
  ].map(normalize);

  if (names.some((n) => n === q)) return 100;
  if (names.some((n) => n.length > 2 && (n.includes(q) || q.includes(n)))) return 60;
  return 0;
}

export function resolveStation(
  query: string,
  preferredLineId?: TransitLineId
): StationEntry | null {
  const network = getNetwork();
  const candidates: Array<{ entry: StationEntry; score: number }> = [];

  for (const line of network.lines) {
    for (const member of line.membership) {
      const station = network.stations[member.stationId];
      if (!station) continue;
      const entry: StationEntry = { line, member, station };
      const score = matchScore(query, entry);
      if (score > 0) candidates.push({ entry, score });
    }
  }
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aPreferred = preferredLineId && a.entry.line.id === preferredLineId ? 1 : 0;
    const bPreferred = preferredLineId && b.entry.line.id === preferredLineId ? 1 : 0;
    if (bPreferred !== aPreferred) return bPreferred - aPreferred;
    const aOpen = a.entry.member.status === 'OPEN' ? 1 : 0;
    const bOpen = b.entry.member.status === 'OPEN' ? 1 : 0;
    if (bOpen !== aOpen) return bOpen - aOpen;
    return a.entry.line.membership.indexOf(a.entry.member) - b.entry.line.membership.indexOf(b.entry.member);
  });

  return candidates[0].entry;
}

function toStationRef(entry: StationEntry): StationRef {
  return {
    id: entry.member.stationId,
    code: entry.member.code,
    sequence: entry.member.sequence,
    lineId: entry.line.id,
    name: entry.station.name,
    status: entry.member.status,
    redirectStationId: entry.member.redirectStationId,
  };
}

function followRedirect(entry: StationEntry): { entry: StationEntry; changed: boolean } {
  let current = entry;
  let changed = false;
  const seen = new Set<string>();

  while (current.member.status === 'CLOSED') {
    if (seen.has(current.member.stationId)) break;
    seen.add(current.member.stationId);
    const nextId = current.member.redirectStationId;
    if (!nextId) break;
    const nextMember = current.line.membership.find((m) => m.stationId === nextId);
    if (!nextMember) break;
    const nextStation = getNetwork().stations[nextMember.stationId];
    if (!nextStation) break;
    current = { line: current.line, member: nextMember, station: nextStation };
    changed = true;
  }
  return { entry: current, changed };
}

function findEntry(lineId: TransitLineId, stationId: string): StationEntry | null {
  const line = getLine(lineId);
  const member = line.membership.find((m) => m.stationId === stationId);
  if (!member) return null;
  const station = getNetwork().stations[stationId];
  if (!station) return null;
  return { line, member, station };
}

// ---------------------------------------------------------------------------
// Fare helpers
// ---------------------------------------------------------------------------

export function fareForDistance(lineId: TransitLineId, distanceKm: number): number {
  const slabs = getNetwork().metroFare[lineId].slabs;
  for (const slab of slabs) {
    if (slab.maxKm === null || distanceKm <= slab.maxKm) return slab.fareInr;
  }
  return slabs[slabs.length - 1].fareInr;
}

function fareSlabLabel(lineId: TransitLineId, distanceKm: number, lang: Lang): string {
  const slabs = getNetwork().metroFare[lineId].slabs;
  let previous = 0;
  for (const slab of slabs) {
    if (slab.maxKm === null || distanceKm <= slab.maxKm) {
      if (slab.maxKm === null) return pick(lang, `Over ${previous} km`, `${previous} किमी पेक्षा जास्त`, `${previous} किमी से अधिक`);
      return pick(lang, `${previous}–${slab.maxKm} km`, `${previous}–${slab.maxKm} किमी`, `${previous}–${slab.maxKm} किमी`);
    }
    previous = slab.maxKm;
  }
  return '';
}

function legDistanceKm(line: NetworkLine, fromSeq: number, toSeq: number): number {
  const start = Math.min(fromSeq, toSeq);
  const end = Math.max(fromSeq, toSeq);
  let straight = 0;
  for (let seq = start; seq < end; seq += 1) {
    const a = line.membership.find((m) => m.sequence === seq);
    const b = line.membership.find((m) => m.sequence === seq + 1);
    if (!a || !b) continue;
    const stationA = getNetwork().stations[a.stationId];
    const stationB = getNetwork().stations[b.stationId];
    if (!stationA || !stationB) continue;
    straight += haversineKm(stationA, stationB);
  }
  return round1(straight * getDistanceFactor(line.id));
}

// ---------------------------------------------------------------------------
// Timetable
// ---------------------------------------------------------------------------

function isPeak(minutes: number, line: NetworkLine): boolean {
  for (const window of line.peakWindows) {
    const [startRaw, endRaw] = window.split('-');
    const start = minutesOfHhMm(startRaw);
    const end = minutesOfHhMm(endRaw);
    if (start !== null && end !== null && minutes >= start && minutes < end) return true;
  }
  return false;
}

function lastTrainFor(entry: StationEntry, forward: boolean, lang: Lang): string {
  const line = entry.line;
  if (line.id === 'pink') {
    const value = forward
      ? entry.station.lastTrainTowardsDistrictCourt
      : entry.station.lastTrainTowardsMaan;
    if (value) return value;
  }
  return line.lastTrain;
}

function computeDepartures(
  line: NetworkLine,
  lastTrain: string,
  timeIST: string | null,
  lang: Lang
): { departures: Departure[]; serviceEnded: boolean; lastTrainWarning: string | null } {
  const nowMinutes = minutesOfHhMm(timeIST) ?? nowISTParts().minutesOfDay;
  const firstMinutes = minutesOfHhMm(line.firstTrain) ?? 6 * 60;
  const lastMinutes = minutesOfHhMm(lastTrain) ?? 23 * 60;

  if (nowMinutes > lastMinutes) {
    return {
      departures: [],
      serviceEnded: true,
      lastTrainWarning: pick(
        lang,
        `Service has ended for today. Last train was at ${lastTrain}.`,
        `आजची सेवा संपली आहे. शेवटची गाडी ${lastTrain} वाजता होती.`,
        `आज की सेवा समाप्त हो गई है। अंतिम ट्रेन ${lastTrain} बजे थी।`
      ),
    };
  }

  const headway = isPeak(nowMinutes, line) ? line.headwayMinutes.peak : line.headwayMinutes.offPeak;
  const base = Math.max(nowMinutes, firstMinutes);
  const step = Math.max(0, Math.ceil((base - firstMinutes) / headway));
  let cursor = firstMinutes + step * headway;

  const departures: Departure[] = [];
  while (departures.length < 3 && cursor <= lastMinutes) {
    departures.push({
      estimatedAt: formatMinutes(cursor),
      minutesFromNow: cursor - nowMinutes,
      basis: 'timetable',
    });
    cursor += headway;
  }

  const remaining = lastMinutes - nowMinutes;
  const lastTrainWarning =
    remaining >= 0 && remaining <= 45
      ? pick(
          lang,
          `Last train at ${lastTrain} (${remaining} min left).`,
          `शेवटची गाडी ${lastTrain} वाजता (${remaining} मिनिटे शिल्लक).`,
          `अंतिम ट्रेन ${lastTrain} बजे (${remaining} मिनट शेष)।`
        )
      : null;

  return { departures, serviceEnded: departures.length === 0, lastTrainWarning };
}

// ---------------------------------------------------------------------------
// Metro schedule
// ---------------------------------------------------------------------------

export interface MetroScheduleParams {
  from: string;
  to: string;
  lang?: Lang;
  timeIST?: string | null;
}

function buildLeg(
  line: NetworkLine,
  fromEntry: StationEntry,
  toEntry: StationEntry,
  timeIST: string | null,
  lang: Lang
): MetroLeg {
  const forward = toEntry.member.sequence > fromEntry.member.sequence;
  const stops = Math.abs(toEntry.member.sequence - fromEntry.member.sequence);
  const distanceKm = legDistanceKm(line, fromEntry.member.sequence, toEntry.member.sequence);
  const travelMinutes = Math.max(2, Math.round(stops * line.minutesPerStop));
  const lastTrain = lastTrainFor(fromEntry, forward, lang);
  const { departures, serviceEnded, lastTrainWarning } = computeDepartures(
    line,
    lastTrain,
    timeIST,
    lang
  );
  const terminal = forward
    ? line.membership[line.membership.length - 1]
    : line.membership[0];
  const terminalName = getNetwork().stations[terminal.stationId]?.name ?? line.name;

  return {
    lineId: line.id,
    lineName: line.name,
    colorVar: line.colorVar,
    from: toStationRef(fromEntry),
    to: toStationRef(toEntry),
    direction: pick(
      lang,
      `Towards ${terminalName.en}`,
      `${terminalName.mr} दिशेने`,
      `${terminalName.hi} की ओर`
    ),
    stops,
    distanceKm,
    travelMinutes,
    fareInr: fareForDistance(line.id, distanceKm),
    fareSlab: fareSlabLabel(line.id, distanceKm, lang),
    firstTrain: line.firstTrain,
    lastTrain,
    nextDepartures: departures,
    serviceEnded,
    lastTrainWarning,
  };
}

export function getMetroSchedule(params: MetroScheduleParams): EngineResult<MetroScheduleResponse> {
  const lang: Lang = params.lang ?? 'en';
  const fromQuery = String(params.from ?? '').trim();
  const toQuery = String(params.to ?? '').trim();
  if (!fromQuery || !toQuery) {
    return { ok: false, code: 'BAD_REQUEST', error: 'Both "from" and "to" are required.' };
  }

  const fromResolved = resolveStation(fromQuery);
  if (!fromResolved) {
    return { ok: false, code: 'NOT_FOUND', error: `Unknown origin station "${fromQuery}".` };
  }
  const toResolved = resolveStation(toQuery, fromResolved.line.id);
  if (!toResolved) {
    return { ok: false, code: 'NOT_FOUND', error: `Unknown destination station "${toQuery}".` };
  }

  let fromFollow = followRedirect(fromResolved);
  let toFollow = followRedirect(toResolved);

  // If one endpoint is District Court, put it on the other endpoint's line so a
  // cross-line query does not produce a zero-stop first leg.
  if (fromFollow.entry.member.stationId === 'district-court' && toFollow.entry.line.id !== fromFollow.entry.line.id) {
    const reentry = findEntry(toFollow.entry.line.id, 'district-court');
    if (reentry) fromFollow = { entry: reentry, changed: fromFollow.changed };
  }
  if (toFollow.entry.member.stationId === 'district-court' && fromFollow.entry.line.id !== toFollow.entry.line.id) {
    const reentry = findEntry(fromFollow.entry.line.id, 'district-court');
    if (reentry) toFollow = { entry: reentry, changed: toFollow.changed };
  }

  if (fromFollow.entry.member.stationId === toFollow.entry.member.stationId) {
    return {
      ok: false,
      code: 'BAD_REQUEST',
      error: 'Origin and destination resolve to the same station.',
    };
  }

  const legs: MetroLeg[] = [];
  const fromLine = fromFollow.entry.line;
  const toLine = toFollow.entry.line;

  if (fromLine.id === toLine.id) {
    legs.push(buildLeg(fromLine, fromFollow.entry, toFollow.entry, params.timeIST ?? null, lang));
  } else {
    const transferOnFrom = findEntry(fromLine.id, 'district-court');
    const transferOnTo = findEntry(toLine.id, 'district-court');
    if (!transferOnFrom || !transferOnTo) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: 'No verified interchange connects these two lines.',
      };
    }
    legs.push(buildLeg(fromLine, fromFollow.entry, transferOnFrom, params.timeIST ?? null, lang));
    legs.push(buildLeg(toLine, transferOnTo, toFollow.entry, params.timeIST ?? null, lang));
  }

  const separateTicket = legs.length > 1 && legs.some((l) => l.lineId === 'pink');

  const tickets: TicketGroup[] = [];
  if (legs.length === 1) {
    tickets.push({
      operator: legs[0].lineId === 'pink' ? 'pink' : 'maha',
      lines: [legs[0].lineId],
      fareInr: legs[0].fareInr,
    });
  } else if (separateTicket) {
    for (const leg of legs) {
      const operator: 'pink' | 'maha' = leg.lineId === 'pink' ? 'pink' : 'maha';
      const existing = tickets.find((t) => t.operator === operator);
      if (existing) {
        existing.lines.push(leg.lineId);
        existing.fareInr += leg.fareInr;
      } else {
        tickets.push({ operator, lines: [leg.lineId], fareInr: leg.fareInr });
      }
    }
  } else {
    // Maha Metro: one ticket covers Purple <-> Aqua at District Court.
    const totalDistance = legs.reduce((sum, leg) => sum + leg.distanceKm, 0);
    tickets.push({ operator: 'maha', lines: legs.map((l) => l.lineId), fareInr: fareForDistance('purple', totalDistance) });
  }

  const totalDistanceKm = round1(legs.reduce((sum, leg) => sum + leg.distanceKm, 0));
  const totalFareInr = tickets.reduce((sum, t) => sum + t.fareInr, 0);
  const totalTravelMinutes =
    legs.reduce((sum, leg) => sum + leg.travelMinutes, 0) + (legs.length > 1 ? 6 : 0);

  const interchange: InterchangeInfo = {
    required: legs.length > 1,
    at: legs.length > 1 ? 'district-court' : null,
    lines: legs.map((l) => l.lineId),
    separateTicket,
    footbridgeMeters: legs.length > 1 ? 150 : null,
    walkMinutes: legs.length > 1 ? 6 : 0,
    note:
      legs.length > 1
        ? separateTicket
          ? pick(
              lang,
              'Change at District Court via the ~150 m footbridge. Pink Line and Maha Metro are separate operators, so buy a second ticket.',
              'जिल्हा न्यायालयात सुमारे १५० मीटरच्या फूटब्रिजने बदला करा. गुलाबी मार्गिका व महा मेट्रो वेगळे ऑपरेटर असल्याने दुसरे तिकीट घ्या.',
              'जिला न्यायालय में लगभग 150 मीटर के फुटब्रिज से बदलें। पिंक लाइन और महा मेट्रो अलग ऑपरेटर हैं, इसलिए दूसरा टिकट लें।'
            )
          : pick(
              lang,
              'Change at District Court via the ~150 m footbridge. One Maha Metro ticket covers both legs.',
              'जिल्हा न्यायालयात सुमारे १५० मीटरच्या फूटब्रिजने बदला करा. एकाच महा मेट्रो तिकिटात दोन्ही टप्पे समाविष्ट आहेत.',
              'जिला न्यायालय में लगभग 150 मीटर के फुटब्रिज से बदलें। एक महा मेट्रो टिकट दोनों चरणों को कवर करता है।'
            )
        : null,
  };

  let notice: string | null = null;
  if (fromFollow.changed || toFollow.changed) {
    const parts: string[] = [];
    if (fromFollow.changed) {
      parts.push(
        pick(
          lang,
          `Origin redirected to ${fromFollow.entry.station.name.en} (closed station).`,
          `प्रारंभ स्थानक बंद असल्याने ${fromFollow.entry.station.name.mr} वर पुनर्निर्देशित केले.`,
          `प्रारंभ स्टेशन बंद होने के कारण ${fromFollow.entry.station.name.hi} पर पुनर्निर्देशित किया गया।`
        )
      );
    }
    if (toFollow.changed) {
      parts.push(
        pick(
          lang,
          `Destination redirected to ${toFollow.entry.station.name.en} (closed station).`,
          `गंतव्य स्थानक बंद असल्याने ${toFollow.entry.station.name.mr} वर पुनर्निर्देशित केले.`,
          `गंतव्य स्टेशन बंद होने के कारण ${toFollow.entry.station.name.hi} पर पुनर्निर्देशित किया गया।`
        )
      );
    }
    notice = parts.join(' ');
  }

  return {
    ok: true,
    data: {
      from: toStationRef(fromFollow.entry),
      to: toStationRef(toFollow.entry),
      legs,
      interchange,
      tickets,
      totalTravelMinutes,
      totalFareInr,
      totalDistanceKm,
      redirect: {
        fromChanged: fromFollow.changed,
        toChanged: toFollow.changed,
        notice,
      },
      estimated: true,
      generatedAtIso: new Date().toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// PMPML buses
// ---------------------------------------------------------------------------

export interface PmpmlSearchParams {
  stationId?: string | null;
  originText?: string | null;
  destinationText?: string | null;
  busNumber?: string | null;
  routeId?: string | null;
  lang?: Lang;
}

function normalizeRouteNumber(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bbus\b/g, '')
    .replace(/^ms[-_\s]?/, '')
    .replace(/\s+/g, '')
    .trim();
}

function textMatches(haystack: string, needle: string): boolean {
  const h = normalize(haystack);
  const n = normalize(needle);
  if (!n) return false;
  return h.includes(n) || n.includes(h);
}

function formatMinToHhMm(totalMinutes: number): string {
  const mins = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function gtfsRouteToPmpmlRoute(route: GtfsBusRoute, gtfsBus: GtfsBusDataset): PmpmlRoute {
  const stops = route.stopIds
    .map((sid) => gtfsBus.stops[sid])
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng }));
  const firstStop = stops[0]?.name ?? route.longName;
  const lastStop = stops[stops.length - 1]?.name ?? route.headsign ?? route.longName;
  const viaStops = stops.slice(1, Math.max(1, stops.length - 1)).map((s) => s.name);
  const deps = route.departuresMin;
  const firstDep = deps.length > 0 ? formatMinToHhMm(deps[0]) : '06:00';
  const lastDep = deps.length > 0 ? formatMinToHhMm(deps[deps.length - 1]) : '22:00';

  return {
    routeId: route.routeId,
    routeNumber: route.routeNumber,
    displayName: `${route.routeNumber} (${route.direction}) — ${firstStop} → ${lastStop}`,
    direction: route.direction,
    headsign: route.headsign || lastStop,
    kind: route.isMetroFeeder ? 'metro-feeder' : 'city',
    origin: firstStop,
    destination: lastStop,
    viaStops,
    stops,
    connectedStationIds: [],
    boardingPoint: firstStop,
    frequency: `Every ~${route.frequencyMin} min (PMPML GTFS)`,
    tripsPerDay: deps.length || null,
    operatingWindow: { first: firstDep, last: lastDep },
    source: 'gtfs',
    sourceRef: `gtfs:route:${route.routeId}`,
  };
}

export function findPmpmlBuses(params: PmpmlSearchParams): EngineResult<PmpmlSearchResponse> {
  const stationId = params.stationId?.trim() || null;
  const originText = params.originText?.trim() || null;
  const destinationText = params.destinationText?.trim() || null;
  const busNumber = params.busNumber?.trim() || null;
  const routeId = params.routeId?.trim() || null;

  if (!stationId && !originText && !destinationText && !busNumber && !routeId) {
    return {
      ok: false,
      code: 'BAD_REQUEST',
      error: 'Provide at least one of stationId, originText, destinationText, busNumber or routeId.',
    };
  }

  if (stationId && !getStationRecord(stationId) && !resolveStation(stationId)) {
    return { ok: false, code: 'NOT_FOUND', error: `Unknown station "${stationId}".` };
  }

  const gtfsBus = loadGtfsBusData();

  // Explicit GTFS routeId lookup
  if (routeId) {
    const exact = gtfsBus.routesById[routeId];
    if (!exact) {
      return { ok: false, code: 'NOT_FOUND', error: `Unknown GTFS routeId "${routeId}".` };
    }
    return {
      ok: true,
      data: {
        query: { stationId, originText, destinationText, busNumber, routeId },
        matches: [gtfsRouteToPmpmlRoute(exact, gtfsBus)],
        fallbackUsed: false,
        generatedAtIso: new Date().toISOString(),
      },
    };
  }

  const routes = getPmpmlRoutes();
  let curatedMatches = routes.filter((route) => {
    if (stationId && !route.connectedStationIds.includes(stationId)) return false;
    if (busNumber && normalizeRouteNumber(route.routeNumber) !== normalizeRouteNumber(busNumber)) return false;
    if (originText) {
      const haystack = [route.origin, route.destination, ...route.viaStops].join(' ');
      if (!textMatches(haystack, originText)) return false;
    }
    if (destinationText) {
      const haystack = [route.origin, route.destination, ...route.viaStops].join(' ');
      if (!textMatches(haystack, destinationText)) return false;
    }
    return true;
  });

  // Resolve GTFS bus routes when busNumber is given (returns UP & DOWN from routeNumberIndex!)
  const gtfsMatches: PmpmlRoute[] = [];
  if (busNumber) {
    const gtfsIds = resolveBusRouteIdsByNumber(busNumber);
    for (const rid of gtfsIds) {
      const r = gtfsBus.routesById[rid];
      if (!r) continue;
      const converted = gtfsRouteToPmpmlRoute(r, gtfsBus);
      if (originText) {
        const haystack = [converted.origin, converted.destination, ...converted.viaStops].join(' ');
        if (!textMatches(haystack, originText)) continue;
      }
      if (destinationText) {
        const haystack = [converted.origin, converted.destination, ...converted.viaStops].join(' ');
        if (!textMatches(haystack, destinationText)) continue;
      }
      gtfsMatches.push(converted);
    }
  } else if (!stationId && (originText || destinationText) && curatedMatches.length === 0) {
    // Allow searching full GTFS bus catalog by origin/destination stop names when curated feeders have 0 hits
    for (const r of Object.values(gtfsBus.routesById)) {
      const stopNames = r.stopIds.map((sid) => gtfsBus.stops[sid]?.name ?? '').join(' ');
      const haystack = `${r.routeNumber} ${r.longName} ${r.headsign} ${stopNames}`;
      if (originText && !textMatches(haystack, originText)) continue;
      if (destinationText && !textMatches(haystack, destinationText)) continue;
      gtfsMatches.push(gtfsRouteToPmpmlRoute(r, gtfsBus));
      if (gtfsMatches.length >= 16) break;
    }
  }

  // Merge: prefer curated MS-* feeders first for station/shuttle queries, plus all GTFS UP/DOWN matches
  let matches: PmpmlRoute[] = [];
  if (busNumber && gtfsMatches.length > 0) {
    // Include GTFS UP/DOWN matches AND any distinct curated MS-* shuttle (e.g. "bus 53" -> MS-53)
    const gtfsNums = new Set(gtfsMatches.map((m) => m.routeNumber.toUpperCase()));
    const extraCurated = curatedMatches.filter((c) => !gtfsNums.has(c.routeNumber.toUpperCase()));
    matches = [...extraCurated, ...gtfsMatches];
  } else {
    matches = curatedMatches.length > 0 ? curatedMatches : gtfsMatches;
  }

  let fallbackUsed = false;
  if (matches.length === 0 && stationId) {
    matches = routes.filter((route) => route.connectedStationIds.includes(stationId));
    fallbackUsed = matches.length > 0;
  }

  matches.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'metro-feeder' ? -1 : 1;
    const numCmp = a.routeNumber.localeCompare(b.routeNumber, 'en', { numeric: true });
    if (numCmp !== 0) return numCmp;
    return (a.direction ?? '').localeCompare(b.direction ?? '');
  });

  return {
    ok: true,
    data: {
      query: { stationId, originText, destinationText, busNumber, routeId },
      matches,
      fallbackUsed,
      generatedAtIso: new Date().toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Auto fare
// ---------------------------------------------------------------------------

export interface AutoFareParams {
  distanceKm?: number | null;
  fromStationId?: string | null;
  destinationText?: string | null;
  timeIST?: string | null;
  luggageCount?: number | null;
  lang?: Lang;
}

const LUGGAGE_FEE_PER_BAG_INR = 3;

export async function calculateAutoFare(
  params: AutoFareParams
): Promise<EngineResult<AutoFareResponse>> {
  const lang: Lang = params.lang ?? 'en';
  const rules = getNetwork().autoFare;
  const luggageCount = Math.max(
    0,
    Math.min(6, Math.trunc(Number(params.luggageCount ?? 0)) || 0)
  );

  const hasDistance = params.distanceKm !== undefined && params.distanceKm !== null;
  const hasPointToPoint = Boolean(params.fromStationId && params.destinationText);

  if (hasDistance === hasPointToPoint) {
    return {
      ok: false,
      code: 'BAD_REQUEST',
      error: 'Provide exactly one mode: distanceKm OR fromStationId + destinationText.',
    };
  }

  let mode: 'distance' | 'point-to-point';
  let rawDistanceKm: number;
  let distanceSource: DistanceSource;
  let routeGeometry: AutoFareResponse['routeGeometry'] = null;
  let resolvedPoints: AutoFareResponse['resolvedPoints'] = null;

  if (hasDistance) {
    const value = Number(params.distanceKm);
    if (!Number.isFinite(value) || value < 0.5 || value > 35) {
      return { ok: false, code: 'BAD_REQUEST', error: 'distanceKm must be between 0.5 and 35.' };
    }
    mode = 'distance';
    rawDistanceKm = value;
    distanceSource = 'user';
  } else {
    const station = resolveStation(String(params.fromStationId));
    if (!station) {
      return { ok: false, code: 'NOT_FOUND', error: `Unknown station "${params.fromStationId}".` };
    }
    const destinationText = String(params.destinationText ?? '').trim();
    if (destinationText.length < 2 || destinationText.length > 120) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        error: 'destinationText must be 2–120 characters.',
      };
    }
    const destination = await geocodePune(destinationText);
    if (!destination) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: `Could not locate "${destinationText}" inside the Pune area.`,
      };
    }
    const route = await roadRoute(station.station, destination);
    mode = 'point-to-point';
    rawDistanceKm = route.distanceKm;
    distanceSource = route.source;
    routeGeometry = route.geometry;
    resolvedPoints = {
      from: {
        lat: station.station.lat,
        lng: station.station.lng,
        label: station.station.name[lang] ?? station.station.name.en,
      },
      to: { lat: destination.lat, lng: destination.lng, label: destination.label },
    };
  }

  const distanceKm = round1(Math.max(0.5, Math.min(35, rawDistanceKm)));
  const dayFareInr =
    distanceKm <= rules.baseDistanceKm
      ? rules.baseFareInr
      : Math.round(rules.baseFareInr + (distanceKm - rules.baseDistanceKm) * rules.perKmInr);

  const isNightWindow = isNightWindowIST(params.timeIST ?? null);
  const nightSurchargeInr = isNightWindow
    ? Math.round(dayFareInr * (1 + rules.nightSurchargePercent / 100)) - dayFareInr
    : 0;

  const extraDistanceKm = Math.max(0, round1(distanceKm - rules.baseDistanceKm));
  const extraFareInr = Math.round(extraDistanceKm * rules.perKmInr);
  const luggageFeeInr = luggageCount * LUGGAGE_FEE_PER_BAG_INR;
  const finalFareInr = dayFareInr + nightSurchargeInr + luggageFeeInr;

  const noSurchargeNote =
    !isNightWindow && isLateEveningNoSurcharge(params.timeIST ?? null)
      ? pick(
          lang,
          'No night surcharge yet: the 25% RTA surcharge starts at 00:00, not 21:00.',
          'अजून रात्रीचा दर नाही: २५% RTA अधिभार रात्री १२:०० वाजल्यापासून लागू होतो, २१:०० पासून नाही.',
          'अभी नाइट सरचार्ज नहीं: 25% RTA सरचार्ज रात 12:00 बजे से लागू होता है, 21:00 से नहीं।'
        )
      : null;

  return {
    ok: true,
    data: {
      mode,
      distanceKm,
      distanceSource,
      baseFareInr: 30,
      baseDistanceKm: 1.5,
      extraDistanceKm,
      extraFareInr,
      dayFareInr,
      isNightWindow,
      nightWindow: '00:00-05:00',
      nightSurchargeInr,
      luggageCount,
      luggageFeeInr,
      luggageFeeNote:
        luggageCount > 0
          ? pick(
              lang,
              'Luggage charge is an app estimate (₹3 per large bag). Agree with the driver before boarding.',
              'सामानाचा दर अंदाजे आहे (मोठ्या बॅगेसाठी ₹३). बसण्यापूर्वी चालकाशी ठरवा.',
              'सामान का शुल्क अनुमानित है (बड़े बैग के लिए ₹3)। बैठने से पहले ड्राइवर से तय करें।'
            )
          : null,
      finalFareInr,
      ruleExplanation: rules.ruleSummary[lang] ?? rules.ruleSummary.en,
      noSurchargeNote,
      routeGeometry,
      resolvedPoints,
      generatedAtIso: new Date().toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Live alerts
// ---------------------------------------------------------------------------

const PROBLEM_LABELS: Record<string, LocalizedText> = {
  NO_AUTOS: { en: 'No autos at the stand', mr: 'स्टँडवर रिक्षा नाहीत', hi: 'स्टैंड पर ऑटो नहीं हैं' },
  LIFT_BROKEN: { en: 'Lift is broken', mr: 'लिफ्ट खराब आहे', hi: 'लिफ्ट खराब है' },
  BUS_LATE: { en: 'Feeder bus is late', mr: 'फीडर बस उशिरा आहे', hi: 'फीडर बस देर से है' },
  OVERCHARGING: { en: 'Auto overcharging', mr: 'रिक्षा जादा पैसे मागते', hi: 'ऑटो अधिक किराया मांग रहा है' },
  DARK_EXIT: { en: 'Exit is dark', mr: 'एक्झिट अंधारी आहे', hi: 'एग्ज़िट अंधेरी है' },
  WATER_LOGGING: { en: 'Water logging', mr: 'पाणी साचले आहे', hi: 'पानी भरा है' },
  CROWDED: { en: 'Very crowded', mr: 'खूप गर्दी आहे', hi: 'बहुत भीड़ है' },
  SIGN_UNCLEAR: { en: 'Signboard unclear', mr: 'बोर्ड अस्पष्ट आहे', hi: 'साइनबोर्ड अस्पष्ट है' },
  OTHER: { en: 'Other issue', mr: 'इतर समस्या', hi: 'अन्य समस्या' },
};

export function getLiveAlerts(
  params: { stationId?: string | null; exitNumber?: string | null; nowMs?: number; lang?: Lang },
  reports: ReportLike[]
): LiveAlert[] {
  const nowMs = params.nowMs ?? Date.now();
  const lang: Lang = params.lang ?? 'en';
  const stationId = params.stationId?.trim() || null;
  const exitNumber = params.exitNumber?.replace(/[^\d]/g, '') || null;

  return reports
    .filter((report) => report.expiresAtMs > nowMs)
    .filter((report) => (stationId ? report.stationId === stationId : true))
    .filter((report) => {
      if (!exitNumber) return true;
      const exit = String(report.exit ?? '');
      return exit.includes(exitNumber);
    })
    .map((report) => {
      const problemType = String(report.problemType ?? report.type ?? 'OTHER');
      const label = PROBLEM_LABELS[problemType] ?? PROBLEM_LABELS.OTHER;
      return {
        reportId: report.id,
        stationId: report.stationId,
        stationName: report.stationName ?? report.station ?? report.stationId,
        exit: String(report.exit ?? ''),
        problemType,
        summary: label[lang] ?? label.en,
        confirmations: Number(report.confirmations ?? 0),
        expiresAtMs: report.expiresAtMs,
      };
    })
    .sort((a, b) => b.confirmations - a.confirmations);
}

// ---------------------------------------------------------------------------
// Map helpers
// ---------------------------------------------------------------------------

export interface MapLinePayload {
  id: TransitLineId;
  name: LocalizedText;
  colorVar: string;
  operator: string;
  corridorPath?: Array<{ lat: number; lng: number }>;
  stations: Array<StationRef & { lat: number; lng: number; facilitiesVerified: boolean }>;
}

export function getMapPayload(): { lines: MapLinePayload[]; generatedAtIso: string } {
  const network = getNetwork();
  const gtfsMetro = loadGtfsMetroData();
  return {
    lines: network.lines.map((line) => {
      const stations = line.membership
        .slice()
        .sort((a, b) => a.sequence - b.sequence)
        .map((member) => {
          const station = network.stations[member.stationId];
          return {
            id: member.stationId,
            code: member.code,
            sequence: member.sequence,
            lineId: line.id,
            name: station.name,
            status: member.status,
            redirectStationId: member.redirectStationId,
            lat: station.lat,
            lng: station.lng,
            facilitiesVerified: station.facilitiesVerified,
          };
        });
      const gtfsShapesForLine = gtfsMetro.routes
        .filter((r) => r.lineId === line.id && Array.isArray(r.shape) && r.shape.length >= 2)
        .sort((a, b) => b.shape.length - a.shape.length);
      const bestGtfsShape = gtfsShapesForLine[0]?.shape;
      const corridorPath =
        bestGtfsShape && bestGtfsShape.length >= 2
          ? bestGtfsShape.map(([lat, lng]) => ({ lat, lng }))
          : Array.isArray(line.corridorPath) && line.corridorPath.length >= 2
            ? line.corridorPath.map(([lat, lng]) => ({ lat, lng }))
            : stations.map((s) => ({ lat: s.lat, lng: s.lng }));
      return {
        id: line.id,
        name: line.name,
        colorVar: line.colorVar,
        operator: line.operator,
        corridorPath,
        stations,
      };
    }),
    generatedAtIso: new Date().toISOString(),
  };
}

/** Stations that belong to a line, for station-sheet lookups. */
export function getStationLines(stationId: string): TransitLineId[] {
  return getNetwork()
    .lines.filter((line) => line.membership.some((m) => m.stationId === stationId))
    .map((line) => line.id);
}
