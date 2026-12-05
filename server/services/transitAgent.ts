/**
 * Gemini function-calling layer over the deterministic transit engine.
 *
 * Gemini's ONLY job here is to (a) decide which verified tools to call and
 * (b) phrase the answer. Every number, station, bus route and fare in the final
 * reply comes from `transitEngine`, which reads the bundled JSON snapshots.
 *
 * If Gemini is unavailable (no key, quota, timeout) the deterministic fallback
 * answers from the same engine, so the feature never degrades into silence or
 * into invented schedules.
 */
import type { FunctionDeclaration } from '@google/genai';
import {
  buildDeterministicDoorToDoorReply,
  getGeminiClient,
  isModelOnCooldown,
  recordModelCooldown,
} from '../gemini';
import {
  loadMetroStations,
  planDoorToDoorTrip,
  type DoorToDoorPlan,
  type LatLng,
  type LiveExitAlert,
} from './doorToDoorEngine';
import {
  calculateAutoFare,
  findPmpmlBuses,
  getLiveAlerts,
  getMetroSchedule,
  type AutoFareResponse,
  type Lang,
  type LiveAlert,
  type MetroScheduleResponse,
  type PmpmlSearchResponse,
  type ReportLike,
} from './transitEngine';

export interface VoiceQueryParams {
  query: string;
  lang: Lang;
  timeIST?: string | null;
  activeAlerts: ReportLike[];
  fromStationId?: string | null;
  userCoords?: LatLng | null;
}

export interface UsedTool {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
}

export interface VoiceQueryResponse {
  reply: string;
  usedTools: UsedTool[];
  schedule: MetroScheduleResponse | null;
  buses: PmpmlSearchResponse | null;
  autoFare: AutoFareResponse | null;
  doorToDoor?: DoorToDoorPlan | null;
  alerts: LiveAlert[];
  source: 'gemini' | 'deterministic';
  fallbackReason: string | null;
  generatedAtIso: string;
}

const MAX_TOOL_ROUNDS = 3;

const LANG_LABEL: Record<Lang, string> = {
  en: 'English',
  mr: 'Marathi (मराठी)',
  hi: 'Hindi (हिंदी)',
};

const SYSTEM_INSTRUCTION = `You are Metro AI, GharTak's official all-Pune transit assistant for Pune Metro Blue Line (Aqua: Vanaz–Ramwadi), Purple Line (PCMC–Swargate), Pink Line (Hinjawadi–District Court), and all PMPML buses including Small & Big Ring Roads. Always refer to yourself as Metro AI (never Taku or Taco AI).

You MUST call a tool before answering any question about:
- going to ANY Pune place/landmark/shop/town/college door-to-door -> plan_door_to_door_trip (ALWAYS use this when user asks how to reach or go to a place!)
- station-to-station metro schedule/fare/interchange -> get_metro_schedule
- a bus number, bus stop or metro feeder bus -> find_pmpml_buses
- an auto-rickshaw fare, night surcharge or luggage charge -> calculate_auto_fare
- live problems (no autos, broken lift, crowding, dark exit) -> get_live_alerts

Hard rules:
1. NEVER invent a station name, train time, bus number, drop stop, exit, or fare. If a tool returns no match, say so plainly.
2. When plan_door_to_door_trip returns, state the nearest open metro station (with line name: Blue Line (Aqua), Purple Line, or Pink Line), metro ride + any interchange step, exact exit side, exact PMPML bus routes + drop stop + walking distance (in meters under 1 km, km at 1 km+), and itemized ₹30 + ₹20/km auto fare.
3. Never claim a train is running when a tool reports serviceEnded.
4. When a station is CLOSED, tell the rider which open station the tool redirected to.
5. Quote fares and distances exactly as the tool returned them. Use meters when < 1 km and kilometers when >= 1 km.
6. Keep the answer concise, spoken-friendly, and in the rider's language (${'{lang}'}).
7. Mention the interchange details at Civil Court / District Court clearly when switching lines (Purple ↔ Blue Aqua underground same ticket; Pink Line elevated ~150 m footbridge separate ticket).`;

function buildDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: 'plan_door_to_door_trip',
      description:
        'Universal start-to-end Pune trip planner from user GPS or origin text to ANY Pune landmark/address: finds nearest open Metro, Metro ride, exact exit side, connecting PMPML buses with drop stop & walking km, and Pune RTA auto fare.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          destinationQuery: { type: 'string', description: 'Any destination landmark, college, mall, garden, or area in Pune.' },
          originText: { type: 'string', description: 'Optional starting area in Pune if stated by the user.' },
          luggageCount: { type: 'integer', description: 'Optional number of large luggage bags.' },
        },
        required: ['destinationQuery'],
      },
    },
    {
      name: 'get_metro_schedule',
      description:
        'Verified Pune Metro timetable, fare, distance, next departures, last train and interchange details between two stations.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Origin station name or code, e.g. "Wakad Chowk".' },
          to: { type: 'string', description: 'Destination station name or code, e.g. "District Court".' },
        },
        required: ['from', 'to'],
      },
    },
    {
      name: 'find_pmpml_buses',
      description:
        'Verified PMPML city and metro-feeder bus routes by station, origin/destination text or bus number.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          stationId: { type: 'string', description: 'Metro station id or name the bus connects to.' },
          originText: { type: 'string', description: 'Origin place text.' },
          destinationText: { type: 'string', description: 'Destination place text.' },
          busNumber: { type: 'string', description: 'Bus route number, e.g. "MS-53".' },
        },
      },
    },
    {
      name: 'calculate_auto_fare',
      description:
        'Pune RTA auto-rickshaw fare. Use distanceKm for a known distance, or fromStationId + destinationText for a point-to-point estimate.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          distanceKm: { type: 'number', description: 'Trip distance in km (0.5-35).' },
          fromStationId: { type: 'string', description: 'Metro station id for point-to-point mode.' },
          destinationText: { type: 'string', description: 'Destination place text for point-to-point mode.' },
          luggageCount: { type: 'integer', description: 'Number of large bags (0-6).' },
        },
      },
    },
    {
      name: 'get_live_alerts',
      description: 'Active 30-minute rider reports for a station and optionally one exit.',
      parametersJsonSchema: {
        type: 'object',
        properties: {
          stationId: { type: 'string', description: 'Station id or name.' },
          exitNumber: { type: 'string', description: 'Exit number, e.g. "1".' },
        },
      },
    },
  ];
}

interface ToolRunState {
  schedule: MetroScheduleResponse | null;
  buses: PmpmlSearchResponse | null;
  autoFare: AutoFareResponse | null;
  doorToDoor: DoorToDoorPlan | null;
  alerts: LiveAlert[];
  used: UsedTool[];
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  params: VoiceQueryParams,
  state: ToolRunState
): Promise<Record<string, unknown>> {
  const lang = params.lang;

  if (name === 'plan_door_to_door_trip') {
    const dest = String(args.destinationQuery ?? '').trim();
    const originText = args.originText ? String(args.originText).trim() : undefined;
    const fromStation = params.fromStationId
      ? loadMetroStations().find((s) => s.id === params.fromStationId)
      : undefined;
    const coords =
      params.userCoords ??
      (fromStation ? { lat: fromStation.lat, lng: fromStation.lng } : null);
    const normalizedAlerts = getLiveAlerts({ lang }, params.activeAlerts);
    const alerts: LiveExitAlert[] = normalizedAlerts.map((a) => ({
      stationId: a.stationId,
      station: a.stationName,
      exit: a.exit,
      type: a.problemType,
      text: a.summary,
    }));
    const d2d = await planDoorToDoorTrip({
      destinationQuery: dest,
      originText: originText || (!coords && fromStation ? fromStation.name : undefined),
      userCoords: coords,
      luggageCount: typeof args.luggageCount === 'number' ? args.luggageCount : undefined,
      activeAlerts: alerts,
    });
    state.doorToDoor = d2d;
    state.used.push({ name, args, ok: d2d.status === 'ok' });
    return {
      ...d2d,
      autoOption: { ...d2d.autoOption, routeGeometry: undefined },
      pmpmlOption: {
        ...d2d.pmpmlOption,
        matches: d2d.pmpmlOption.matches.map((m) => ({ ...m, walkGeometry: undefined })),
      },
    };
  }

  if (name === 'get_metro_schedule') {
    const result = getMetroSchedule({
      from: String(args.from ?? ''),
      to: String(args.to ?? ''),
      lang,
      timeIST: params.timeIST ?? null,
    });
    if (!result.ok) {
      state.used.push({ name, args, ok: false });
      return { error: result.error, code: result.code };
    }
    state.schedule = result.data;
    state.used.push({ name, args, ok: true });
    return {
      from: result.data.from.name.en,
      to: result.data.to.name.en,
      redirectNotice: result.data.redirect.notice,
      legs: result.data.legs.map((leg) => ({
        line: leg.lineId,
        from: leg.from.name.en,
        to: leg.to.name.en,
        stops: leg.stops,
        distanceKm: leg.distanceKm,
        travelMinutes: leg.travelMinutes,
        fareInr: leg.fareInr,
        fareSlab: leg.fareSlab,
        nextDepartures: leg.nextDepartures.map((d) => d.estimatedAt),
        serviceEnded: leg.serviceEnded,
        lastTrain: leg.lastTrain,
        lastTrainWarning: leg.lastTrainWarning,
      })),
      interchange: result.data.interchange,
      tickets: result.data.tickets,
      totalFareInr: result.data.totalFareInr,
      totalTravelMinutes: result.data.totalTravelMinutes,
      totalDistanceKm: result.data.totalDistanceKm,
    };
  }

  if (name === 'find_pmpml_buses') {
    const result = findPmpmlBuses({
      stationId: args.stationId ? String(args.stationId) : null,
      originText: args.originText ? String(args.originText) : null,
      destinationText: args.destinationText ? String(args.destinationText) : null,
      busNumber: args.busNumber ? String(args.busNumber) : null,
      lang,
    });
    if (!result.ok) {
      state.used.push({ name, args, ok: false });
      return { error: result.error, code: result.code };
    }
    state.buses = result.data;
    state.used.push({ name, args, ok: true });
    return {
      matches: result.data.matches.map((route) => ({
        routeNumber: route.routeNumber,
        kind: route.kind,
        origin: route.origin,
        destination: route.destination,
        viaStops: route.viaStops,
        boardingPoint: route.boardingPoint,
        frequency: route.frequency,
        operatingWindow: route.operatingWindow,
      })),
      fallbackUsed: result.data.fallbackUsed,
    };
  }

  if (name === 'calculate_auto_fare') {
    const hasDistance = typeof args.distanceKm === 'number';
    const result = await calculateAutoFare({
      distanceKm: hasDistance ? Number(args.distanceKm) : null,
      fromStationId: args.fromStationId
        ? String(args.fromStationId)
        : hasDistance
          ? null
          : (params.fromStationId ?? null),
      destinationText: args.destinationText ? String(args.destinationText) : null,
      timeIST: params.timeIST ?? null,
      luggageCount: typeof args.luggageCount === 'number' ? args.luggageCount : 0,
      lang,
    });
    if (!result.ok) {
      state.used.push({ name, args, ok: false });
      return { error: result.error, code: result.code };
    }
    state.autoFare = result.data;
    state.used.push({ name, args, ok: true });
    return {
      mode: result.data.mode,
      distanceKm: result.data.distanceKm,
      dayFareInr: result.data.dayFareInr,
      nightSurchargeInr: result.data.nightSurchargeInr,
      isNightWindow: result.data.isNightWindow,
      luggageFeeInr: result.data.luggageFeeInr,
      finalFareInr: result.data.finalFareInr,
      ruleExplanation: result.data.ruleExplanation,
      noSurchargeNote: result.data.noSurchargeNote,
    };
  }

  if (name === 'get_live_alerts') {
    const stationId = args.stationId ? String(args.stationId) : null;
    const alerts = getLiveAlerts(
      {
        stationId,
        exitNumber: args.exitNumber ? String(args.exitNumber) : null,
        lang,
      },
      params.activeAlerts
    );
    state.alerts = alerts;
    state.used.push({ name, args, ok: true });
    return {
      count: alerts.length,
      alerts: alerts.map((alert) => ({
        station: alert.stationName,
        exit: alert.exit,
        problem: alert.summary,
        confirmations: alert.confirmations,
      })),
    };
  }

  state.used.push({ name, args, ok: false });
  return { error: `Unknown tool "${name}".` };
}

// ---------------------------------------------------------------------------
// Deterministic fallback
// ---------------------------------------------------------------------------

const SPLIT_RE = /\s+(?:to|towards|te|se|पर्यंत|ते|तक|की ओर|की तरफ)\s+|→|->|—>/i;

function stripNoise(value: string): string {
  return value
    .replace(/^(?:from|how do i get|how to go|route|plan|get me)\s+/i, '')
    .replace(/\b(?:by|via|using|in)\s+(?:metro|train|bus|auto|rickshaw)\b/gi, '')
    .replace(/[?.!]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function deterministicAnswer(params: VoiceQueryParams): Promise<VoiceQueryResponse> {
  const state: ToolRunState = {
    schedule: null,
    buses: null,
    autoFare: null,
    doorToDoor: null,
    alerts: [],
    used: [],
  };
  const query = params.query.trim();
  const lang = params.lang;

  const busMatch = query.match(/\b(?:ms[-\s]?)?(\d{1,3})\b/i);
  const wantsBus = /\b(?:bus|pmpml|feeder)\b/i.test(query);
  const wantsFare = /\b(?:auto|rickshaw|fare|kire|किराया|भाडे)\b/i.test(query);

  const parts = query.split(SPLIT_RE).map(stripNoise).filter((p) => p.length > 1);
  if (parts.length >= 2 && !wantsFare) {
    const result = getMetroSchedule({ from: parts[0], to: parts[1], lang, timeIST: params.timeIST });
    if (result.ok) {
      state.schedule = result.data;
      state.used.push({
        name: 'get_metro_schedule',
        args: { from: parts[0], to: parts[1] },
        ok: true,
      });
      return buildResponse(state, lang, 'deterministic', 'gemini-unavailable');
    }
  }

  if (wantsBus && busMatch) {
    const result = findPmpmlBuses({ busNumber: busMatch[1], lang });
    if (result.ok) {
      state.buses = result.data;
      state.used.push({ name: 'find_pmpml_buses', args: { busNumber: busMatch[1] }, ok: true });
      return buildResponse(state, lang, 'deterministic', 'gemini-unavailable');
    }
  }

  if (wantsFare) {
    const destination = parts.length >= 2 ? parts[1] : parts[0];
    const result = await calculateAutoFare({
      fromStationId: params.fromStationId ?? null,
      destinationText: destination,
      timeIST: params.timeIST ?? null,
      lang,
    });
    if (result.ok) {
      state.autoFare = result.data;
      state.used.push({
        name: 'calculate_auto_fare',
        args: { fromStationId: params.fromStationId ?? null, destinationText: destination },
        ok: true,
      });
      return buildResponse(state, lang, 'deterministic', 'gemini-unavailable');
    }
  }

  // Try door-to-door trip planning if query names a destination and doesn't match the narrow tools above
  const looksLikeGreeting = /^(?:hi|hello|hey|namaste|namaskar|help)[\s!?.]*$/i.test(query);
  const looksLikeTrip =
    !looksLikeGreeting &&
    parts.length >= 1 &&
    !/\b(?:alert|problem|lift|broken|dark)\b/i.test(query) &&
    query.length >= 3;
  if (looksLikeTrip && (params.userCoords || params.fromStationId || parts.length >= 2)) {
    const dest = parts.length >= 2 ? parts[1] : parts[0];
    const originTxt = parts.length >= 2 ? parts[0] : undefined;
    const fromStation = params.fromStationId
      ? loadMetroStations().find((s) => s.id === params.fromStationId)
      : undefined;
    const d2d = await planDoorToDoorTrip({
      destinationQuery: dest,
      originText: originTxt || (!params.userCoords && fromStation ? fromStation.name : undefined),
      userCoords: params.userCoords ?? (fromStation ? { lat: fromStation.lat, lng: fromStation.lng } : null),
    });
    if (d2d.status === 'ok') {
      state.doorToDoor = d2d;
      state.used.push({
        name: 'plan_door_to_door_trip',
        args: { destinationQuery: dest, originText: originTxt },
        ok: true,
      });
      return buildResponse(state, lang, 'deterministic', 'gemini-unavailable');
    }
  }

  const alerts = getLiveAlerts(
    { stationId: params.fromStationId ?? null, lang },
    params.activeAlerts
  );
  state.alerts = alerts;
  if (params.fromStationId) {
    state.used.push({
      name: 'get_live_alerts',
      args: { stationId: params.fromStationId },
      ok: true,
    });
  }

  return buildResponse(state, lang, 'deterministic', 'gemini-unavailable');
}

// ---------------------------------------------------------------------------
// Reply composition (shared by Gemini path and fallback)
// ---------------------------------------------------------------------------

function pick(lang: Lang, en: string, mr: string, hi: string): string {
  return lang === 'mr' ? mr : lang === 'hi' ? hi : en;
}

function composeReply(state: ToolRunState, lang: Lang): string {
  if (state.doorToDoor) {
    return buildDeterministicDoorToDoorReply(state.doorToDoor, lang);
  }
  const lines: string[] = [];

  if (state.schedule) {
    const s = state.schedule;
    if (s.redirect.notice) lines.push(s.redirect.notice);
    for (const leg of s.legs) {
      if (leg.serviceEnded) {
        lines.push(
          pick(
            lang,
            `${leg.lineName.en}: ${leg.from.name.en} → ${leg.to.name.en}, ₹${leg.fareInr}. Service has ended; last train was ${leg.lastTrain}.`,
            `${leg.lineName.mr}: ${leg.from.name.mr} → ${leg.to.name.mr}, ₹${leg.fareInr}. सेवा संपली आहे; शेवटची गाडी ${leg.lastTrain} वाजता.`,
            `${leg.lineName.hi}: ${leg.from.name.hi} → ${leg.to.name.hi}, ₹${leg.fareInr}। सेवा समाप्त; अंतिम ट्रेन ${leg.lastTrain} बजे।`
          )
        );
        continue;
      }
      const next = leg.nextDepartures[0]?.estimatedAt;
      lines.push(
        pick(
          lang,
          `${leg.lineName.en}: ${leg.from.name.en} → ${leg.to.name.en}, ${leg.stops} stops, ${leg.distanceKm} km, ~${leg.travelMinutes} min, ₹${leg.fareInr}${next ? ` (next train ${next})` : ''}.`,
          `${leg.lineName.mr}: ${leg.from.name.mr} → ${leg.to.name.mr}, ${leg.stops} थांबे, ${leg.distanceKm} किमी, ~${leg.travelMinutes} मिनिटे, ₹${leg.fareInr}${next ? ` (पुढील गाडी ${next})` : ''}.`,
          `${leg.lineName.hi}: ${leg.from.name.hi} → ${leg.to.name.hi}, ${leg.stops} स्टॉप, ${leg.distanceKm} किमी, ~${leg.travelMinutes} मिनट, ₹${leg.fareInr}${next ? ` (अगली ट्रेन ${next})` : ''}।`
        )
      );
    }
    if (s.interchange.required) {
      lines.push(
        pick(
          lang,
          `Change at District Court${s.interchange.separateTicket ? ' and buy a second ticket' : ' (one ticket covers both legs)'}.`,
          `जिल्हा न्यायालयात बदला करा${s.interchange.separateTicket ? ' व दुसरे तिकीट घ्या' : ' (एकच तिकीट दोन्ही टप्प्यांसाठी)'}.`,
          `जिला न्यायालय में बदलें${s.interchange.separateTicket ? ' और दूसरा टिकट लें' : ' (एक टिकट दोनों चरणों के लिए)'}।`
        )
      );
    }
    lines.push(
      pick(
        lang,
        `Total ₹${s.totalFareInr}, about ${s.totalTravelMinutes} min.`,
        `एकूण ₹${s.totalFareInr}, सुमारे ${s.totalTravelMinutes} मिनिटे.`,
        `कुल ₹${s.totalFareInr}, लगभग ${s.totalTravelMinutes} मिनट।`
      )
    );
  }

  if (state.buses) {
    if (state.buses.matches.length === 0) {
      lines.push(
        pick(
          lang,
          'No verified PMPML route matches that request.',
          'त्या विनंतीशी जुळणारा पडताळलेला PMPML मार्ग नाही.',
          'उस अनुरोध से मेल खाता सत्यापित PMPML मार्ग नहीं है।'
        )
      );
    } else {
      const top = state.buses.matches.slice(0, 3);
      lines.push(
        pick(
          lang,
          `Buses: ${top.map((r) => `${r.routeNumber} (${r.origin} → ${r.destination}, ${r.frequency})`).join('; ')}.`,
          `बस: ${top.map((r) => `${r.routeNumber} (${r.origin} → ${r.destination}, ${r.frequency})`).join('; ')}.`,
          `बसें: ${top.map((r) => `${r.routeNumber} (${r.origin} → ${r.destination}, ${r.frequency})`).join('; ')}।`
        )
      );
    }
  }

  if (state.autoFare) {
    const f = state.autoFare;
    lines.push(
      pick(
        lang,
        `Auto fare for ${f.distanceKm} km: ₹${f.finalFareInr}${f.isNightWindow ? ` (includes ₹${f.nightSurchargeInr} night surcharge)` : ''}${f.luggageFeeInr ? ` plus ₹${f.luggageFeeInr} luggage` : ''}.`,
        `${f.distanceKm} किमीसाठी रिक्षा भाडे: ₹${f.finalFareInr}${f.isNightWindow ? ` (₹${f.nightSurchargeInr} रात्री अधिभारसह)` : ''}${f.luggageFeeInr ? ` आणि ₹${f.luggageFeeInr} सामान` : ''}.`,
        `${f.distanceKm} किमी का ऑटो किराया: ₹${f.finalFareInr}${f.isNightWindow ? ` (₹${f.nightSurchargeInr} नाइट सरचार्ज सहित)` : ''}${f.luggageFeeInr ? ` और ₹${f.luggageFeeInr} सामान` : ''}।`
      )
    );
    if (f.noSurchargeNote) lines.push(f.noSurchargeNote);
  }

  if (state.alerts.length > 0) {
    lines.push(
      pick(
        lang,
        `Live: ${state.alerts.slice(0, 3).map((a) => `${a.stationName} ${a.exit} — ${a.summary}`).join('; ')}.`,
        `लाइव्ह: ${state.alerts.slice(0, 3).map((a) => `${a.stationName} ${a.exit} — ${a.summary}`).join('; ')}.`,
        `लाइव: ${state.alerts.slice(0, 3).map((a) => `${a.stationName} ${a.exit} — ${a.summary}`).join('; ')}।`
      )
    );
  }

  if (lines.length === 0) {
    lines.push(
      pick(
        lang,
        'Ask me for any Pune destination (like Shaniwar Wada or Fergusson College), a PMPML bus number, or an auto fare.',
        '"शनिवार वाडा" किंवा "वाकड चौक ते जिल्हा न्यायालय" असे मेट्रो मार्ग, PMPML बस क्रमांक किंवा रिक्षा भाडे विचारा.',
        '"शनिवार वाडा" या "वाकड चौक से जिला न्यायालय" जैसा मेट्रो मार्ग, PMPML बस नंबर या ऑटो किराया पूछें।'
      )
    );
  }

  return lines.join(' ');
}

function buildResponse(
  state: ToolRunState,
  lang: Lang,
  source: 'gemini' | 'deterministic',
  fallbackReason: string | null,
  geminiReply?: string
): VoiceQueryResponse {
  return {
    reply: geminiReply?.trim() || composeReply(state, lang),
    usedTools: state.used,
    schedule: state.schedule,
    buses: state.buses,
    autoFare: state.autoFare,
    doorToDoor: state.doorToDoor,
    alerts: state.alerts,
    source,
    fallbackReason,
    generatedAtIso: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export async function answerTransitQuery(
  params: VoiceQueryParams
): Promise<VoiceQueryResponse> {
  const query = params.query.trim();
  if (!query) {
    return {
      reply: 'Please ask a transit question.',
      usedTools: [],
      schedule: null,
      buses: null,
      autoFare: null,
      doorToDoor: null,
      alerts: [],
      source: 'deterministic',
      fallbackReason: 'empty-query',
      generatedAtIso: new Date().toISOString(),
    };
  }

  if (!process.env.GEMINI_API_KEY) {
    return deterministicAnswer(params);
  }

  const state: ToolRunState = {
    schedule: null,
    buses: null,
    autoFare: null,
    doorToDoor: null,
    alerts: [],
    used: [],
  };

  for (const modelName of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const ai = getGeminiClient();
      const declarations = buildDeclarations();
      const roundContents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [
        {
          role: 'user',
          parts: [
            {
              text: `${query}\n\n(Answer in ${LANG_LABEL[params.lang]}.)${
                params.fromStationId ? `\nRider is currently near station id: ${params.fromStationId}.` : ''
              }`,
            },
          ],
        },
      ];

      for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: roundContents as never,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: [{ functionDeclarations: declarations }],
          },
        });

        const calls = response.functionCalls ?? [];
        if (calls.length === 0) {
          const text = (response.text ?? '').trim();
          if (text) return buildResponse(state, params.lang, 'gemini', null, text);
          break;
        }

        const modelContent = response.candidates?.[0]?.content;
        roundContents.push(
          modelContent
            ? { role: 'model', parts: modelContent.parts as Array<Record<string, unknown>> }
            : {
                role: 'model',
                parts: calls.map((call) => ({
                  functionCall: { name: call.name, args: call.args ?? {} },
                })),
              }
        );

        const responseParts: Array<Record<string, unknown>> = [];
        for (const call of calls) {
          const name = String(call.name ?? '');
          const args = (call.args ?? {}) as Record<string, unknown>;
          const result = await runTool(name, args, params, state);
          responseParts.push({
            functionResponse: { name, response: result },
          });
        }
        roundContents.push({ role: 'user', parts: responseParts });
      }
    } catch (err) {
      recordModelCooldown(modelName, err, 'answerTransitQuery');
    }
  }

  return deterministicAnswer(params);
}
