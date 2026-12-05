import fs from 'node:fs';
import path from 'node:path';

export interface WeeklyHotspot {
  station: string;
  stationId: string;
  exit: string;
  issue: ProblemType;
  peakWindow: string;
  count: number;
  agency: string;
}

export interface LocalizedText {
  en: string;
  mr: string;
  hi: string;
}

export interface FeederBus {
  route: string;
  to: string;
  frequency: string;
  lastBus: string;
}

export interface StationRecord {
  id: string;
  code: string;
  lineId: string;
  lines?: string[];
  name: LocalizedText;
  aliases: string[];
  type: 'elevated' | 'underground';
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
  feederBuses: FeederBus[];
  seniorNote: string;
}

export interface RtaAutoFareRules {
  baseFareInr: number;
  baseDistanceKm: number;
  perKmInr: number;
  nightSurchargePercent: number;
  nightWindow: string;
  ruleSummary: LocalizedText;
}

export type ProblemType =
  | 'NO_AUTOS'
  | 'LIFT_BROKEN'
  | 'BUS_LATE'
  | 'OVERCHARGING'
  | 'DARK_EXIT'
  | 'WATER_LOGGING'
  | 'CROWDED'
  | 'SIGN_UNCLEAR'
  | 'OTHER';

export interface StationsDataset {
  network: string;
  primaryLine: string;
  lastUpdated: string;
  rtaAutoFare: RtaAutoFareRules;
  stations: StationRecord[];
  otherLinesSummary: Record<
    string,
    {
      name: LocalizedText;
      operator: string;
      route: string;
      stations: string[];
    }
  >;
  weeklyHotspotsSeed?: WeeklyHotspot[];
}

export type AgencyName =
  | 'Pune IT City Metro Line 3'
  | 'PMPML Feeder Buses'
  | 'PMC / PMRDA'
  | 'Hinjawadi Companies';

export const CIVIC_AGENCIES: AgencyName[] = [
  'Pune IT City Metro Line 3',
  'PMPML Feeder Buses',
  'PMC / PMRDA',
  'Hinjawadi Companies',
];

export interface DemandSignalRecord {
  stationId: string;
  stationName: string;
  hourBucket: string;
  queryCount: number;
  highDemand: boolean;
  updatedAtMs: number;
}

export interface LiveReportRecord {
  id: string;
  stationId: string;
  stationName: string;
  station?: string;
  exit: string;
  problemType: ProblemType;
  type?: ProblemType;
  summary: string;
  text?: string;
  waitMinutes?: number;
  moderationStatus?: 'kept' | 'unsure' | 'hidden';
  distanceMeters?: number;
  geminiCheckNote?: string;
  lang?: 'en' | 'mr' | 'hi';
  confirmations: number;
  createdAtMs: number;
  expiresAtMs: number;
  lat: number;
  lng: number;
  verifiedProximity: boolean;
  source?: 'firestore' | 'session';
}

export type ReplyStatus = 'HEARD' | 'WORKING' | 'FIXED';

export interface OfficialReplyRecord {
  id: string;
  stationId: string;
  stationName: string;
  exit: string;
  agency: AgencyName;
  status: ReplyStatus;
  messageEn: string;
  messageMr: string;
  messageHi: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface WeeklyDeskSummary {
  weekLabel: string;
  totalReports: number;
  deltaPercentVsLastWeek: number;
  ridersWarned: number;
  topProblemType: ProblemType;
  topProblemSharePercent: number;
  fixedPlacesCount: number;
  topExitHotspots: Array<{
    stationId: string;
    station: string;
    exit: string;
    issue: ProblemType;
    peakWindow: string;
    count: number;
    agency: AgencyName;
  }>;
  heatmap: Array<{
    day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';
    slots: Array<{ hourLabel: string; intensity: number; count: number }>;
  }>;
  hourlyDistribution: Array<{ hourLabel: string; noAutos: number; busLate: number }>;
}

export interface HelperStatsSummary {
  points: number;
  level: 'New Helper' | 'Commute Buddy' | 'Exit Hero' | 'Line Legend';
  nextLevelLabel: string;
  pointsToNextLevel: number;
  streakDays: number;
  topHelpingStations: Array<{ stationId: string; stationName: string; tips: number }>;
}

export interface FareCalculationResult {
  distanceKm: number;
  baseFareInr: number;
  extraDistanceKm: number;
  extraFareInr: number;
  nightSurchargeInr: number;
  estimatedInr: number;
  isAfterMidnight: boolean;
  ruleNote: string;
}

export interface StationLookupResult {
  found: boolean;
  query: string;
  station: StationRecord | null;
  redirectStation: StationRecord | null;
  interchangeLineHint?: string;
  warning: string | null;
}

const STATIONS_PATH = path.resolve(process.cwd(), 'server', 'stations.json');
const METRO_NETWORK_PATH = path.resolve(process.cwd(), 'server', 'data', 'pune_metro_network.json');
let cachedDataset: StationsDataset | null = null;

interface RawNetworkFile {
  lines?: Array<{
    id: string;
    legacyId?: string;
    name: LocalizedText;
    operator: string;
    route: string;
    firstTrain: string;
    lastTrain: string;
    membership: Array<{
      stationId: string;
      code: string;
      sequence: number;
      status: 'OPEN' | 'CLOSED';
      redirectStationId: string | null;
    }>;
  }>;
  stations?: Record<
    string,
    {
      id: string;
      name: LocalizedText;
      aliases?: string[];
      type?: 'elevated' | 'underground';
      lat: number;
      lng: number;
      exits?: string[];
      lifts?: string[];
      singleStaircaseWarning?: boolean;
      interchange?: string[];
      interchangeNote?: string;
      seniorNote?: string;
      note?: string;
      feederBusLastTime?: string;
      lastTrainTowardsDistrictCourt?: string;
      lastTrainTowardsMaan?: string;
    }
  >;
}

export function loadStationsDataset(): StationsDataset {
  if (!cachedDataset) {
    const raw = fs.readFileSync(STATIONS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as StationsDataset;
    parsed.primaryLine = 'Pune Metro (Blue, Purple & Pink Lines)';

    // Enrich with all 50 Pune Metro stations across Blue Line (Aqua), Purple Line, and Pink Line
    if (fs.existsSync(METRO_NETWORK_PATH)) {
      try {
        const netRaw = JSON.parse(fs.readFileSync(METRO_NETWORK_PATH, 'utf-8')) as RawNetworkFile;
        const byId = new Map<string, StationRecord>();
        for (const st of parsed.stations) {
          byId.set(st.id, {
            ...st,
            lineId: st.lineId === 'line-3-pink' ? 'pink' : st.lineId,
            lines: [st.lineId === 'line-3-pink' ? 'pink' : st.lineId],
          });
        }

        const stationDict = netRaw.stations ?? {};
        for (const line of netRaw.lines ?? []) {
          for (const member of line.membership) {
            const meta = stationDict[member.stationId];
            if (!meta) continue;
            const existing = byId.get(member.stationId);
            if (existing) {
              const lineSet = new Set([...(existing.lines ?? []), line.id]);
              existing.lines = Array.from(lineSet);
              // Shivajinagar Purple Line platform is active & OPEN even though Pink Line PMR-22 isn't open yet
              if (member.stationId === 'shivajinagar' && line.id === 'purple' && member.status === 'OPEN') {
                existing.status = 'OPEN';
                existing.lineId = 'purple';
              }
              continue;
            }
            const lineLabel =
              line.id === 'aqua' ? 'Blue Line (Aqua)' : line.id === 'purple' ? 'Purple Line' : 'Pink Line';
            byId.set(member.stationId, {
              id: meta.id,
              code: member.code,
              lineId: line.id,
              lines: [line.id],
              name: meta.name,
              aliases: Array.from(new Set([...(meta.aliases ?? []), lineLabel])),
              type: meta.type ?? 'elevated',
              status: member.status,
              redirectStationId: member.redirectStationId ?? undefined,
              note: meta.note,
              lat: meta.lat,
              lng: meta.lng,
              frequencyEstimate: 'About every 7–10 min',
              lastTrainTowardsDistrictCourt: meta.lastTrainTowardsDistrictCourt || line.lastTrain || '23:00',
              lastTrainTowardsMaan: meta.lastTrainTowardsMaan || line.lastTrain || '23:00',
              feederBusLastTime: meta.feederBusLastTime || '22:45',
              exits: meta.exits?.length ? meta.exits : ['Exit 1 (Main Road)', 'Exit 2 (Feeder Side)'],
              lifts: meta.lifts?.length ? meta.lifts : ['Main Concourse Lift'],
              singleStaircaseWarning: Boolean(meta.singleStaircaseWarning),
              interchange: meta.interchange ?? [],
              interchangeNote: meta.interchangeNote,
              feederBuses: [],
              seniorNote:
                meta.seniorNote ||
                `${meta.name.en} (${lineLabel}) — lift and step-free access available at main concourse.`,
            });
          }
        }
        parsed.stations = Array.from(byId.values());
      } catch (err) {
        console.warn('[tools] Could not merge multi-line stations:', err);
      }
    }

    cachedDataset = parsed;
  }
  return cachedDataset;
}

export function getAllLine3Stations(): StationRecord[] {
  return loadStationsDataset().stations;
}

export function getStationById(stationId: string): StationRecord | null {
  const normalized = stationId.trim().toLowerCase();
  return loadStationsDataset().stations.find((s) => s.id === normalized) ?? null;
}

export function updateStationVerifiedInfo(
  stationId: string,
  patch: Partial<Pick<StationRecord, 'status' | 'frequencyEstimate' | 'note' | 'exits' | 'lifts'>>
): StationRecord | null {
  const dataset = loadStationsDataset();
  const idx = dataset.stations.findIndex((s) => s.id === stationId.trim().toLowerCase());
  if (idx < 0) return null;
  const current = dataset.stations[idx];
  const updated: StationRecord = {
    ...current,
    status: patch.status === 'CLOSED' ? 'CLOSED' : patch.status === 'OPEN' ? 'OPEN' : current.status,
    frequencyEstimate:
      typeof patch.frequencyEstimate === 'string' && patch.frequencyEstimate.trim().length > 1
        ? patch.frequencyEstimate.trim().slice(0, 120)
        : current.frequencyEstimate,
    note: typeof patch.note === 'string' ? patch.note.trim().slice(0, 260) : current.note,
    exits: Array.isArray(patch.exits) && patch.exits.length > 0 ? patch.exits.slice(0, 10) : current.exits,
    lifts: Array.isArray(patch.lifts) ? patch.lifts.slice(0, 10) : current.lifts,
  };
  dataset.stations[idx] = updated;
  dataset.lastUpdated = new Date().toISOString().slice(0, 10);
  return updated;
}

function normalizeQuery(input: string): string {
  return input
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stationLookup(query: string): StationLookupResult {
  const dataset = loadStationsDataset();
  const q = normalizeQuery(query);
  if (!q) {
    return {
      found: false,
      query,
      station: null,
      redirectStation: null,
      warning: 'Please provide a Pune Metro station or locality name.',
    };
  }

  let bestStation: StationRecord | null = null;
  let bestScore = 0;

  for (const station of dataset.stations) {
    const candidates = [
      station.id.replace(/-/g, ' '),
      station.name.en,
      station.name.mr,
      station.name.hi,
      ...station.aliases,
    ].map(normalizeQuery);

    for (const candidate of candidates) {
      if (!candidate) continue;
      if (candidate === q) {
        bestStation = station;
        bestScore = 100;
        break;
      }
      if (q.includes(candidate) && candidate.length >= 4) {
        const score = 70 + Math.min(25, candidate.length);
        if (score > bestScore) {
          bestScore = score;
          bestStation = station;
        }
      } else if (candidate.includes(q) && q.length >= 3) {
        const score = 60 + Math.min(20, q.length);
        if (score > bestScore) {
          bestScore = score;
          bestStation = station;
        }
      } else {
        const qTokens = q.split(' ').filter((t) => t.length >= 3);
        const cTokens = candidate.split(' ').filter((t) => t.length >= 3);
        const matches = qTokens.filter((t) => cTokens.includes(t)).length;
        if (matches > 0) {
          const score = matches * 25;
          if (score > bestScore) {
            bestScore = score;
            bestStation = station;
          }
        }
      }
    }
    if (bestScore === 100) break;
  }

  if (bestStation) {
    const redirectStation = bestStation.redirectStationId
      ? getStationById(bestStation.redirectStationId)
      : null;

    let warning: string | null = null;
    if (bestStation.status === 'CLOSED') {
      const redirectName = redirectStation?.name.en ?? 'the nearest open station';
      const base = `${bestStation.name.en} is currently closed. Redirect to ${redirectName}.`;
      warning = bestStation.note ? `${base} ${bestStation.note}` : base;
    } else if (bestStation.interchangeNote) {
      warning = bestStation.interchangeNote;
    } else if (bestStation.singleStaircaseWarning) {
      warning = `${bestStation.name.en} has a single-staircase exit warning. Use lift gates: ${bestStation.lifts.join(', ')}.`;
    }

    return {
      found: true,
      query,
      station: bestStation,
      redirectStation,
      warning,
    };
  }

  for (const [, lineInfo] of Object.entries(dataset.otherLinesSummary)) {
    const matchedOther = lineInfo.stations.find((name) => {
      const n = normalizeQuery(name);
      return q.includes(n) || n.includes(q);
    });
    if (matchedOther) {
      const dc = getStationById('district-court');
      return {
        found: true,
        query,
        station: dc,
        redirectStation: null,
        interchangeLineHint: `${matchedOther} is on ${lineInfo.name.en} (${lineInfo.operator}). Interchange at District Court (separate ticket required, ~150m footbridge).`,
        warning: dc?.interchangeNote ?? null,
      };
    }
  }

  return {
    found: false,
    query,
    station: null,
    redirectStation: null,
    warning: `No exact Pune Metro Line 3 station matched "${query}". Try Baner Gaon, Balewadi Phata, Wakad Chowk, Hinjawadi Phase I/II, Aundh, or District Court.`,
  };
}

export function fareCalc(
  distanceKm: number,
  isAfterMidnight = false,
  lang: 'en' | 'mr' | 'hi' = 'en'
): FareCalculationResult {
  const rules = loadStationsDataset().rtaAutoFare;
  const clampedKm = Math.max(0.5, Math.min(35, Number.isFinite(distanceKm) ? distanceKm : 1.5));
  const roundedKm = Math.round(clampedKm * 10) / 10;

  const extraDistanceKm = Math.max(0, Math.round((roundedKm - rules.baseDistanceKm) * 10) / 10);
  const extraFareInr = Math.round(extraDistanceKm * rules.perKmInr);
  const subtotal = rules.baseFareInr + extraFareInr;
  const nightSurchargeInr = isAfterMidnight
    ? Math.round(subtotal * (rules.nightSurchargePercent / 100))
    : 0;
  const estimatedInr = subtotal + nightSurchargeInr;

  return {
    distanceKm: roundedKm,
    baseFareInr: rules.baseFareInr,
    extraDistanceKm,
    extraFareInr,
    nightSurchargeInr,
    estimatedInr,
    isAfterMidnight,
    ruleNote: rules.ruleSummary[lang] ?? rules.ruleSummary.en,
  };
}

export function feederRoutes(stationId: string): {
  found: boolean;
  stationId: string;
  stationName: string | null;
  status: 'OPEN' | 'CLOSED' | null;
  redirectStationId: string | null;
  exits: string[];
  lifts: string[];
  singleStaircaseWarning: boolean;
  frequencyEstimate: string | null;
  lastTrainTowardsDistrictCourt: string | null;
  lastTrainTowardsMaan: string | null;
  feederBusLastTime: string | null;
  interchangeNote: string | null;
  feederBuses: FeederBus[];
  seniorNote: string | null;
} {
  const station = getStationById(stationId) ?? stationLookup(stationId).station;
  if (!station) {
    return {
      found: false,
      stationId,
      stationName: null,
      status: null,
      redirectStationId: null,
      exits: [],
      lifts: [],
      singleStaircaseWarning: false,
      frequencyEstimate: null,
      lastTrainTowardsDistrictCourt: null,
      lastTrainTowardsMaan: null,
      feederBusLastTime: null,
      interchangeNote: null,
      feederBuses: [],
      seniorNote: null,
    };
  }

  return {
    found: true,
    stationId: station.id,
    stationName: station.name.en,
    status: station.status,
    redirectStationId: station.redirectStationId ?? null,
    exits: station.exits,
    lifts: station.lifts,
    singleStaircaseWarning: station.singleStaircaseWarning,
    frequencyEstimate: station.frequencyEstimate,
    lastTrainTowardsDistrictCourt: station.lastTrainTowardsDistrictCourt,
    lastTrainTowardsMaan: station.lastTrainTowardsMaan,
    feederBusLastTime: station.feederBusLastTime,
    interchangeNote: station.interchangeNote ?? null,
    feederBuses: station.feederBuses,
    seniorNote: station.seniorNote,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function estimateLastMileKm(destinationQuery: string): number {
  const q = normalizeQuery(destinationQuery);
  if (q.includes('wipro') || q.includes('infosys')) return 2.5;
  if (q.includes('baner gaon') || q.includes('baner')) return 1.8;
  if (q.includes('pashan') || q.includes('sus')) return 3.0;
  if (q.includes('blue ridge') || q.includes('marunji')) return 2.8;
  if (q.includes('wakad') || q.includes('pimple saudagar')) return 2.2;
  if (q.includes('aundh') || q.includes('parihar')) return 1.6;
  if (q.includes('university') || q.includes('senapati')) return 1.5;
  return 2.0;
}

export function filterActiveReports<T extends { expiresAtMs: number }>(
  reports: T[],
  nowMs: number = Date.now()
): T[] {
  return reports.filter((r) => r.expiresAtMs > nowMs);
}

export const THIRTY_MINUTES_MS = 30 * 60 * 1000;

export function mapProblemToAgency(problemType: ProblemType, stationId?: string): AgencyName {
  if (problemType === 'BUS_LATE') return 'PMPML Feeder Buses';
  if (problemType === 'NO_AUTOS') {
    if (stationId && (stationId.includes('hinjawadi-ph2') || stationId === 'maan-midc-circle')) {
      return 'Hinjawadi Companies';
    }
    return 'PMPML Feeder Buses';
  }
  if (problemType === 'LIFT_BROKEN' || problemType === 'OTHER') {
    return 'Pune IT City Metro Line 3';
  }
  return 'PMC / PMRDA';
}

export function getCurrentHourBucket(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}`;
}

export function createSeedDemandSignals(): DemandSignalRecord[] {
  return [];
}

export function createSeedReports(): LiveReportRecord[] {
  return [];
}

export function createSeedOfficialReplies(): OfficialReplyRecord[] {
  return [];
}

export function createSeedUnsureReports(): LiveReportRecord[] {
  return [];
}

export function buildWeeklyDeskSummary(
  activeReports: LiveReportRecord[],
  replies: OfficialReplyRecord[],
  demandSignals: DemandSignalRecord[] = []
): WeeklyDeskSummary {
  const visibleReports = activeReports.filter((r) => r.moderationStatus !== 'hidden');

  const combined = new Map<
    string,
    {
      stationId: string;
      station: string;
      exit: string;
      issue: ProblemType;
      peakWindow: string;
      count: number;
      agency: AgencyName;
    }
  >();

  const issueCounts = new Map<ProblemType, number>();
  let totalConfirmations = 0;

  for (const r of visibleReports) {
    const qty = Math.max(1, r.confirmations);
    totalConfirmations += qty;
    issueCounts.set(r.problemType, (issueCounts.get(r.problemType) ?? 0) + qty);

    const key = `${r.stationId}|${r.exit}|${r.problemType}`;
    const existing = combined.get(key);
    if (existing) {
      existing.count += qty;
    } else {
      combined.set(key, {
        stationId: r.stationId,
        station: r.stationName,
        exit: r.exit,
        issue: r.problemType,
        peakWindow: 'Live (30 min)',
        count: qty,
        agency: mapProblemToAgency(r.problemType, r.stationId),
      });
    }
  }

  const topExitHotspots = Array.from(combined.values()).sort((a, b) => b.count - a.count);

  let topProblemType: ProblemType = 'NO_AUTOS';
  let topIssueQty = 0;
  for (const [ptype, qty] of issueCounts.entries()) {
    if (qty > topIssueQty) {
      topIssueQty = qty;
      topProblemType = ptype;
    }
  }

  const topProblemSharePercent =
    totalConfirmations > 0 ? Math.round((topIssueQty / totalConfirmations) * 100) : 0;

  const days: Array<'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri'> = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const hours = ['7am', '8am', '9am', '5pm', '6pm', '7pm'];
  const todayDayIdx = Math.min(4, Math.max(0, new Date().getDay() - 1));

  const heatmap: WeeklyDeskSummary['heatmap'] = days.map((day, dIdx) => ({
    day,
    slots: hours.map((hourLabel) => {
      const count = dIdx === todayDayIdx ? visibleReports.filter((r) => {
        const h = new Date(r.createdAtMs).getHours();
        if (hourLabel === '7am') return h === 7;
        if (hourLabel === '8am') return h === 8;
        if (hourLabel === '9am') return h >= 9 && h <= 11;
        if (hourLabel === '5pm') return h >= 12 && h <= 17;
        if (hourLabel === '6pm') return h === 18;
        return h >= 19 || h <= 6;
      }).length : 0;
      return {
        hourLabel,
        intensity: count === 0 ? 0 : count >= 4 ? 4 : count >= 2 ? 3 : 1,
        count,
      };
    }),
  }));

  const hourlyBuckets = [
    { hourLabel: '6 AM', min: 5, max: 7 },
    { hourLabel: '8 AM', min: 8, max: 8 },
    { hourLabel: '9 AM', min: 9, max: 11 },
    { hourLabel: '12 PM', min: 12, max: 16 },
    { hourLabel: '6 PM', min: 17, max: 20 },
    { hourLabel: '11 PM', min: 21, max: 24 },
  ];

  const hourlyDistribution = hourlyBuckets.map((b) => {
    let noAutos = 0;
    let busLate = 0;
    for (const r of visibleReports) {
      const h = new Date(r.createdAtMs).getHours();
      if (h >= b.min && h <= b.max) {
        if (r.problemType === 'NO_AUTOS') noAutos += Math.max(1, r.confirmations);
        if (r.problemType === 'BUS_LATE') busLate += Math.max(1, r.confirmations);
      }
    }
    return { hourLabel: b.hourLabel, noAutos, busLate };
  });

  const demandBoost = demandSignals.reduce((acc, s) => acc + s.queryCount, 0);

  return {
    weekLabel: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
    totalReports: visibleReports.length,
    deltaPercentVsLastWeek: 0,
    ridersWarned: totalConfirmations + demandBoost,
    topProblemType,
    topProblemSharePercent,
    fixedPlacesCount: replies.filter((r) => r.status === 'FIXED').length,
    topExitHotspots,
    heatmap,
    hourlyDistribution,
  };
}

export function computeHelperStats(
  actionsCount: number,
  activeReports: LiveReportRecord[] = []
): HelperStatsSummary {
  const points = Math.max(0, actionsCount) * 10;
  let level: HelperStatsSummary['level'] = 'New Helper';
  let nextLevelLabel = 'Commute Buddy';
  let pointsToNextLevel = Math.max(0, 100 - points);

  if (points >= 400) {
    level = 'Line Legend';
    nextLevelLabel = 'Line Legend (Max)';
    pointsToNextLevel = 0;
  } else if (points >= 250) {
    level = 'Exit Hero';
    nextLevelLabel = 'Line Legend';
    pointsToNextLevel = 400 - points;
  } else if (points >= 100) {
    level = 'Commute Buddy';
    nextLevelLabel = 'Exit Hero';
    pointsToNextLevel = 250 - points;
  }

  const stationTallies = new Map<string, { stationId: string; stationName: string; tips: number }>();
  for (const r of activeReports) {
    if (r.moderationStatus === 'hidden') continue;
    const prev = stationTallies.get(r.stationId);
    const tips = Math.max(1, r.confirmations);
    if (prev) {
      prev.tips += tips;
    } else {
      stationTallies.set(r.stationId, {
        stationId: r.stationId,
        stationName: r.stationName,
        tips,
      });
    }
  }

  return {
    points,
    level,
    nextLevelLabel,
    pointsToNextLevel,
    streakDays: actionsCount > 0 ? 1 : 0,
    topHelpingStations: Array.from(stationTallies.values())
      .sort((a, b) => b.tips - a.tips)
      .slice(0, 5),
  };
}

export interface DeskExitDetail {
  exitKey: string;
  stationId: string;
  stationName: string;
  exitLabel: string;
  agency: AgencyName;
  weekLabel: string;
  status: ReplyStatus;
  reportsThisWeek: number;
  peakWindow: string;
  worstProblem: ProblemType;
  worstProblemSharePercent: number;
  fixedThisMonthCount: number;
  hourlyBreakdown: Array<{ hourLabel: string; count: number; problem: ProblemType }>;
  problemShares: Array<{ problemType: ProblemType; label: string; percent: number }>;
  riderQuotes: Array<{ quote: string; timeAgo: string }>;
  liveAlerts: LiveReportRecord[];
  auditTimeline: Array<{ timestamp: string; event: string; actor: string }>;
}

export function buildDeskExitDetail(
  exitSlug: string,
  activeReports: LiveReportRecord[],
  replies: OfficialReplyRecord[],
  markedFixedKeys: Set<string>
): DeskExitDetail {
  const normalizedSlug = exitSlug.toLowerCase().trim();
  const stations = getAllLine3Stations();
  const matchedStation =
    stations.find((s) => normalizedSlug === s.id || normalizedSlug.startsWith(`${s.id}-`)) ??
    stations[0];
  let exitLabel = matchedStation.exits[0] || 'Exit 1';
  const exitMatch = normalizedSlug.match(/exit-(\d+)|gate-([a-z])/i);
  if (exitMatch) {
    const token = exitMatch[1] ? `Exit ${exitMatch[1]}` : `Gate ${exitMatch[2].toUpperCase()}`;
    const foundExit = matchedStation.exits.find((ex) =>
      ex.toLowerCase().includes(token.toLowerCase())
    );
    exitLabel = foundExit || token;
  }

  const liveForStation = activeReports.filter(
    (r) => r.stationId === matchedStation.id && r.moderationStatus !== 'hidden'
  );
  const replyForStation = replies.find((rep) => rep.stationId === matchedStation.id);
  const status: ReplyStatus = markedFixedKeys.has(normalizedSlug)
    ? 'FIXED'
    : replyForStation?.status ?? 'HEARD';

  const totalConfirmations = liveForStation.reduce((acc, r) => acc + Math.max(1, r.confirmations), 0);
  const worstProblem: ProblemType = liveForStation[0]?.problemType ?? 'NO_AUTOS';

  const sharesMap = new Map<ProblemType, number>();
  for (const r of liveForStation) {
    sharesMap.set(r.problemType, (sharesMap.get(r.problemType) ?? 0) + Math.max(1, r.confirmations));
  }
  const problemLabels: Record<ProblemType, string> = {
    NO_AUTOS: 'No autos',
    LIFT_BROKEN: 'Lift broken',
    BUS_LATE: 'Bus delayed',
    OVERCHARGING: 'Overcharging',
    DARK_EXIT: 'Dark exit',
    WATER_LOGGING: 'Water logging',
    CROWDED: 'Too crowded',
    SIGN_UNCLEAR: 'Sign unclear',
    OTHER: 'Other issue',
  };

  const problemShares = Array.from(sharesMap.entries()).map(([ptype, qty]) => ({
    problemType: ptype,
    label: problemLabels[ptype],
    percent: totalConfirmations > 0 ? Math.round((qty / totalConfirmations) * 100) : 0,
  }));
  const topShare = problemShares.length > 0 ? Math.max(...problemShares.map((s) => s.percent)) : 0;

  const hourSlots = [
    { hourLabel: '6 AM', min: 5, max: 7 },
    { hourLabel: '8 AM', min: 8, max: 8 },
    { hourLabel: '9 AM', min: 9, max: 11 },
    { hourLabel: '12 PM', min: 12, max: 16 },
    { hourLabel: '6 PM', min: 17, max: 20 },
    { hourLabel: '11 PM', min: 21, max: 24 },
  ];

  const hourlyBreakdown = hourSlots.map((slot) => {
    const slotReports = liveForStation.filter((r) => {
      const h = new Date(r.createdAtMs).getHours();
      return h >= slot.min && h <= slot.max;
    });
    const count = slotReports.reduce((acc, r) => acc + Math.max(1, r.confirmations), 0);
    return {
      hourLabel: slot.hourLabel,
      count,
      problem: slotReports[0]?.problemType ?? worstProblem,
    };
  });

  const riderQuotes = liveForStation.slice(0, 5).map((r) => {
    const mins = Math.max(1, Math.round((Date.now() - r.createdAtMs) / 60000));
    return {
      quote: `"${r.summary}"`,
      timeAgo: `${mins} min ago`,
    };
  });

  const auditTimeline: Array<{ timestamp: string; event: string; actor: string }> = [];
  if (replyForStation) {
    auditTimeline.push({
      timestamp: new Date(replyForStation.updatedAtIso).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      event: `${replyForStation.agency} posted update (${replyForStation.status}): "${replyForStation.messageEn}"`,
      actor: replyForStation.agency,
    });
  }
  for (const r of liveForStation.slice(0, 3)) {
    auditTimeline.push({
      timestamp: new Date(r.createdAtMs).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      event: `Live rider report: ${r.summary} (${r.confirmations} riders)`,
      actor: 'Commuter Report',
    });
  }

  return {
    exitKey: normalizedSlug || `${matchedStation.id}-exit-1`,
    stationId: matchedStation.id,
    stationName: matchedStation.name.en,
    exitLabel,
    agency: mapProblemToAgency(worstProblem, matchedStation.id),
    weekLabel: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
    status,
    reportsThisWeek: totalConfirmations,
    peakWindow: liveForStation.length > 0 ? 'Live (last 30 min)' : 'No reports yet',
    worstProblem,
    worstProblemSharePercent: topShare,
    fixedThisMonthCount: replies.filter((r) => r.stationId === matchedStation.id && r.status === 'FIXED').length,
    hourlyBreakdown,
    problemShares,
    riderQuotes,
    liveAlerts: liveForStation,
    auditTimeline,
  };
}
