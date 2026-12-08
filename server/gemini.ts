import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  stationLookup,
  fareCalc,
  feederRoutes,
  estimateLastMileKm,
  LiveReportRecord,
  DemandSignalRecord,
  ProblemType,
  WeeklyHotspot,
  getAllLine3Stations,
  loadStationsDataset,
  mapProblemToAgency,
} from './tools';
import {
  planDoorToDoorTrip,
  type DoorToDoorPlan,
  type LatLng,
  type LiveExitAlert,
} from './services/doorToDoorEngine';
import { buildCameraArchitecturePromptContext } from './data/stationArchitecture';

export type SupportedLang = 'en' | 'mr' | 'hi';

export interface TripPlanResponse {
  spoken_summary: string;
  origin_station: {
    id: string;
    name: string;
    status: 'OPEN' | 'CLOSED';
    warning: string | null;
  };
  destination_station: {
    id: string;
    name: string;
    recommended_exit: string;
    lift_available: boolean;
  };
  train_estimate: string;
  last_train_time: string;
  last_mile_options: Array<{
    mode: string;
    details: string;
    recommended: boolean;
  }>;
  fair_fare: {
    distance_km: number;
    estimated_inr: number;
    base_fare_inr: number;
    night_surcharge_inr: number;
    is_after_midnight: boolean;
    rule_note: string;
  };
  live_warnings: string[];
  lift_guidance: string | null;
  interchange_note: string | null;
}

export interface ParsedReportResult {
  stationId: string;
  station: string;
  exit: string;
  type: ProblemType;
  text: string;
  plausible: boolean;
}

export interface SignGuideResult {
  sign_text: string;
  station: string;
  exit: string;
  detected_floor?: string | null;
  vertical_action?: 'GO_UP' | 'GO_DOWN' | 'SKYWALK' | 'STAY_LEVEL' | 'UNKNOWN' | null;
  target_platform?: string | null;
  platform_side?: string | null;
  active_warning: string | null;
  reroute_advice: string;
  spoken_guidance: string;
  safety_note?: string | null;
}

export interface ComplaintDraftResult {
  recipient_agency: string;
  recipient_email: string;
  subject: string;
  email_body: string;
  x_post_draft: string;
  station: string;
  exit: string;
  issue_count: number;
  time_window: string;
}

export interface CivicBriefResult {
  headline: string;
  executive_summary: string;
  top_bottlenecks: Array<{
    title: string;
    root_cause: string;
    affected_stations: string;
    cross_reference: string;
  }>;
  agency_actions: Array<{
    agency: string;
    priority: 'HIGH' | 'MEDIUM';
    action: string;
    station_focus: string;
  }>;
  agency_reply_preview: {
    agency: string;
    status_label: string;
    reply_text: string;
    eta_window: string;
  };
  complaint_draft: {
    recipient_agency: string;
    recipient_email: string;
    subject: string;
    email_body: string;
    x_post_draft: string;
  };
}

let aiClient: GoogleGenAI | null = null;
let liveAiClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

/**
 * Gemini Live API (BidiGenerateContent) requires apiVersion: 'v1beta' in @google/genai v3+.
 */
export function getGeminiLiveClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!liveAiClient) {
    liveAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return liveAiClient;
}

const modelCooldownUntil = new Map<string, number>();

export function isModelOnCooldown(modelName: string): boolean {
  const until = modelCooldownUntil.get(modelName) ?? 0;
  if (until <= Date.now()) {
    if (until > 0) modelCooldownUntil.delete(modelName);
    return false;
  }
  return true;
}

export function isQuotaOrUnavailableError(err: unknown): {
  isQuota: boolean;
  isDailyQuota: boolean;
  isNotFound: boolean;
  summary: string;
} {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const isNotFound =
    raw.includes('"code":404') ||
    raw.includes('NOT_FOUND') ||
    raw.includes('not found') ||
    raw.includes('not supported');
  const isQuota =
    raw.includes('"code":429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('quota');
  const isDailyQuota =
    raw.includes('GenerateRequestsPerDay') ||
    raw.includes('PerDay') ||
    raw.includes('daily');
  const summary = formatGeminiError(err, 'Gemini model temporarily unavailable.');
  return { isQuota, isDailyQuota, isNotFound, summary };
}

export function recordModelCooldown(
  modelName: string,
  err: unknown,
  context: string
): void {
  const info = isQuotaOrUnavailableError(err);
  const alreadyCooling = isModelOnCooldown(modelName);
  if (info.isNotFound) {
    modelCooldownUntil.set(modelName, Date.now() + 60 * 60 * 1000);
  } else if (info.isDailyQuota) {
    modelCooldownUntil.set(modelName, Date.now() + 15 * 60 * 1000);
  } else if (info.isQuota) {
    modelCooldownUntil.set(modelName, Date.now() + 30 * 1000);
  }
  if (!alreadyCooling) {
    console.info(`[${context}] ${modelName} skipped (${info.summary}) — using fallback.`);
  }
}

export function formatGeminiError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string; code?: number; status?: string };
    };
    if (parsed?.error?.message) {
      if (parsed.error.code === 503 || parsed.error.status === 'UNAVAILABLE') {
        return 'Gemini is momentarily busy with high demand. Please tap Try Again in a moment.';
      }
      if (parsed.error.code === 429 || parsed.error.status === 'RESOURCE_EXHAUSTED') {
        return 'Gemini quota reached — switched to verified local engine.';
      }
      if (parsed.error.code === 404 || parsed.error.status === 'NOT_FOUND') {
        return 'Model unavailable — switched to fallback model.';
      }
      return parsed.error.message;
    }
  } catch {
    // Non-JSON message
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('quota')) {
    return 'Gemini quota reached — switched to verified local engine.';
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return 'Gemini is momentarily busy with high demand. Please tap Try Again in a moment.';
  }
  return raw;
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const retryable =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ECONNRESET') ||
        msg.includes('fetch failed');
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 180);
      await new Promise((resolve) => setTimeout(resolve, 450 * attempt + jitter));
    }
  }
  throw lastErr;
}

function buildDeterministicTripPlanFallback(params: {
  query: string;
  lang: SupportedLang;
  extraHelp: boolean;
  nightMode: boolean;
  matchedLookups: ReturnType<typeof stationLookup>[];
  verifiedFare: ReturnType<typeof fareCalc>;
  activeAlerts: LiveReportRecord[];
}): TripPlanResponse {
  const { query, lang, extraHelp, nightMode, matchedLookups, verifiedFare, activeAlerts } = params;
  const allStations = getAllLine3Stations();
  const originRaw = matchedLookups[0]?.station ?? allStations.find((s) => s.id === 'hinjawadi-ph1') ?? allStations[0];
  const destRaw =
    matchedLookups[1]?.station ??
    (originRaw.id === 'district-court'
      ? allStations.find((s) => s.id === 'hinjawadi-ph1') ?? allStations[0]
      : matchedLookups[0]?.redirectStation ?? originRaw);

  const activeOrigin =
    originRaw.status === 'CLOSED' && matchedLookups[0]?.redirectStation
      ? matchedLookups[0].redirectStation
      : originRaw;

  const recExit = destRaw.exits[0] || activeOrigin.exits[0] || 'Exit 1';
  const relevantAlerts = activeAlerts.filter(
    (a) => a.stationId === destRaw.id || a.stationId === activeOrigin.id
  );
  const liveWarnings = relevantAlerts.map(
    (a) => `${a.stationName} (${a.exit}): ${a.summary} (${a.confirmations} riders)`
  );
  if (originRaw.status === 'CLOSED') {
    liveWarnings.unshift(
      originRaw.note || `${originRaw.name[lang] || originRaw.name.en} is CLOSED until ~Jan 2027.`
    );
  }
  if (nightMode) {
    liveWarnings.push('Last train ~22:30. Emergency helpline 112 (info only, not a safety guarantee).');
  }

  const originName = originRaw.name[lang] || originRaw.name.en;
  const destName = destRaw.name[lang] || destRaw.name.en;
  const activeOriginName = activeOrigin.name[lang] || activeOrigin.name.en;

  const spokenSummary =
    lang === 'mr'
      ? `${originRaw.status === 'CLOSED' ? `${originName} स्थानक सध्या बंद आहे — ${activeOriginName} येथून निघा. ` : ''}${destName} (${recExit}) येथे उतरा. मेट्रो अंदाजे दर ५–८ मिनिटांनी उपलब्ध आहे; योग्य RTA रिक्षा भाडे ₹${verifiedFare.estimatedInr} (${verifiedFare.distanceKm} किमी).`
      : lang === 'hi'
        ? `${originRaw.status === 'CLOSED' ? `${originName} स्टेशन अभी बंद है — ${activeOriginName} से चलें। ` : ''}${destName} (${recExit}) पर उतरें। मेट्रो लगभग हर 5–8 मिनट में मिलती है; सही RTA ऑटो किराया ₹${verifiedFare.estimatedInr} (${verifiedFare.distanceKm} किमी)।`
        : `${originRaw.status === 'CLOSED' ? `${originName} is closed (~Jan 2027) — board at ${activeOriginName}. ` : ''}Head to ${destName} (${recExit}). Trains run about every 5–8 min; fair Pune RTA auto fare is ₹${verifiedFare.estimatedInr} (~${verifiedFare.distanceKm} km).`;

  const lastMileOptions = [
    ...destRaw.feederBuses.slice(0, 2).map((b, idx) => ({
      mode: b.route,
      details: `${b.to} · ${b.frequency} (Last ${b.lastBus})`,
      recommended: idx === 0,
    })),
    {
      mode: 'Pune RTA Meter Auto',
      details: `Fair meter fare ₹${verifiedFare.estimatedInr} for ~${verifiedFare.distanceKm} km from ${recExit}`,
      recommended: destRaw.feederBuses.length === 0,
    },
  ];

  return {
    spoken_summary: spokenSummary + (extraHelp ? ` Lifts: ${destRaw.lifts.join(', ') || 'Ask station guard'}.` : ''),
    origin_station: {
      id: activeOrigin.id,
      name: activeOriginName,
      status: originRaw.status,
      warning:
        originRaw.status === 'CLOSED'
          ? originRaw.note || `${originRaw.name.en} is closed until ~Jan 2027. Redirect to ${activeOrigin.name.en}.`
          : null,
    },
    destination_station: {
      id: destRaw.id,
      name: destName,
      recommended_exit: recExit,
      lift_available: destRaw.lifts.length > 0,
    },
    train_estimate: activeOrigin.frequencyEstimate || 'About every 5–8 min',
    last_train_time: activeOrigin.lastTrainTowardsDistrictCourt || '22:30',
    last_mile_options: lastMileOptions,
    fair_fare: {
      distance_km: verifiedFare.distanceKm,
      estimated_inr: verifiedFare.estimatedInr,
      base_fare_inr: verifiedFare.baseFareInr,
      night_surcharge_inr: verifiedFare.nightSurchargeInr,
      is_after_midnight: verifiedFare.isAfterMidnight,
      rule_note: verifiedFare.ruleNote,
    },
    live_warnings: liveWarnings.length > 0 ? liveWarnings : [`Verified schedule for "${query}" from stations.json.`],
    lift_guidance: destRaw.lifts.length > 0 ? `Lifts available at ${destRaw.lifts.join(', ')}. ${destRaw.seniorNote}` : destRaw.seniorNote,
    interchange_note: destRaw.interchangeNote || originRaw.interchangeNote || null,
  };
}

const LANG_NAMES: Record<SupportedLang, string> = {
  en: 'English',
  mr: 'Marathi (मराठी)',
  hi: 'Hindi (हिंदी)',
};

const MASTER_SYSTEM_INSTRUCTION = `You are GharTak, a calm, trustworthy, complete-Pune multimodal transit assistant covering Pune Metro Blue Line (Aqua), Purple Line, Pink Line, and all PMPML city + Small/Big Ring Road buses.

CORE RULES:
1. Respond strictly in the user's selected language: Marathi (mr), Hindi (hi), or English (en). Understand code-mixed Marathi-English and Hinglish naturally.
2. NEVER invent train schedules, station open/closed statuses, or auto fares. Always use ONLY the verified stations.json tool outputs (stationLookup, feederRoutes, fareCalc) provided in the request.
3. Always state train frequency as honest estimates (e.g., "About every 5–8 min"), never fake exact arrival countdowns.
4. If Baner Gaon, Baner Pashan Link Road, or Bhosalenagar - RBI is mentioned, warn clearly that it is CLOSED until ~Jan 2027 and redirect to the verified open station.
5. Note that Shivajinagar station on Purple Line is OPEN; if District Court interchange is involved, warn that a separate ticket is required between Pink Line and Maha Metro Blue Line (Aqua) / Purple Line across the ~150m footbridge.
6. Keep guidance warm, concise, accessible (prioritizing lifts and clear exit signs), and note that Pune RTA's +25% night auto surcharge applies strictly 12:00 AM–5:00 AM.`;

const tripPlanSchema = {
  type: Type.OBJECT,
  properties: {
    spoken_summary: { type: Type.STRING },
    origin_station: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        name: { type: Type.STRING },
        status: { type: Type.STRING },
        warning: { type: Type.STRING, nullable: true },
      },
      required: ['id', 'name', 'status'],
    },
    destination_station: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        name: { type: Type.STRING },
        recommended_exit: { type: Type.STRING },
        lift_available: { type: Type.BOOLEAN },
      },
      required: ['id', 'name', 'recommended_exit', 'lift_available'],
    },
    train_estimate: { type: Type.STRING },
    last_train_time: { type: Type.STRING },
    last_mile_options: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          mode: { type: Type.STRING },
          details: { type: Type.STRING },
          recommended: { type: Type.BOOLEAN },
        },
        required: ['mode', 'details', 'recommended'],
      },
    },
    fair_fare: {
      type: Type.OBJECT,
      properties: {
        distance_km: { type: Type.NUMBER },
        estimated_inr: { type: Type.NUMBER },
        base_fare_inr: { type: Type.NUMBER },
        night_surcharge_inr: { type: Type.NUMBER },
        is_after_midnight: { type: Type.BOOLEAN },
        rule_note: { type: Type.STRING },
      },
      required: [
        'distance_km',
        'estimated_inr',
        'base_fare_inr',
        'night_surcharge_inr',
        'is_after_midnight',
        'rule_note',
      ],
    },
    live_warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    lift_guidance: { type: Type.STRING, nullable: true },
    interchange_note: { type: Type.STRING, nullable: true },
  },
  required: [
    'spoken_summary',
    'origin_station',
    'destination_station',
    'train_estimate',
    'last_train_time',
    'last_mile_options',
    'fair_fare',
    'live_warnings',
  ],
};

function resolveQueryStations(query: string) {
  const segments = query
    .split(/\s+(?:to|from|via|towards|->|→|ते|से|वरून|पासून|कडे)\s+|[,;]+/i)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);

  const candidates = [query.trim(), ...segments];
  const seenIds = new Set<string>();
  const lookups: ReturnType<typeof stationLookup>[] = [];

  for (const candidate of candidates) {
    const res = stationLookup(candidate);
    if (res.found && res.station && !seenIds.has(res.station.id)) {
      seenIds.add(res.station.id);
      lookups.push(res);
    }
    if (res.redirectStation && !seenIds.has(res.redirectStation.id)) {
      seenIds.add(res.redirectStation.id);
      lookups.push(stationLookup(res.redirectStation.id));
    }
  }

  return lookups;
}

/**
 * POST /api/plan — gemini-4-hydrogen with ThinkingLevel.MEDIUM
 * Deterministically executes verified stationLookup, feederRoutes, and fareCalc
 * from stations.json so Gemini synthesizes in a single low-latency JSON call.
 */
export async function planTrip(params: {
  query: string;
  lang: SupportedLang;
  extraHelp: boolean;
  nightMode: boolean;
  activeAlerts: LiveReportRecord[];
}): Promise<TripPlanResponse> {
  const ai = getGeminiClient();
  const { query, lang, extraHelp, nightMode, activeAlerts } = params;

  const currentHour = new Date().getHours();
  const isAfterMidnight = currentHour >= 0 && currentHour < 5;
  const distanceKm = estimateLastMileKm(query);

  // Deterministic server-side execution of verified Line 3 tools (zero hallucination)
  const matchedLookups = resolveQueryStations(query);
  const verifiedFeederData = matchedLookups
    .map((m) => m.station?.id)
    .filter((id): id is string => Boolean(id))
    .map((id) => feederRoutes(id));
  const verifiedFare = fareCalc(distanceKm, isAfterMidnight, lang);

  const compactDirectory = getAllLine3Stations()
    .map(
      (s) =>
        `${s.id} | ${s.name.en} | ${s.status}${
          s.redirectStationId ? ` -> redirect:${s.redirectStationId}` : ''
        } | exits:${s.exits.join('/') || 'NONE'} | freq:${s.frequencyEstimate} | lastTrain:${
          s.lastTrainTowardsDistrictCourt
        }`
    )
    .join('\n');

  const alertsContext =
    activeAlerts.length > 0
      ? activeAlerts
          .slice(0, 8)
          .map(
            (a) =>
              `- ${a.stationName} (${a.exit}): [${a.problemType}] ${a.summary} (${a.confirmations} riders)`
          )
          .join('\n')
      : 'No active exit disruption reports in the last 30 minutes.';

  const userPrompt = `Rider request: "${query}"
Selected language: ${LANG_NAMES[lang]} (${lang})
Extra Help mode (senior/lift-first/simple language): ${extraHelp ? 'ON' : 'OFF'}
Night Mode (after 9 PM safety context): ${nightMode ? 'ON' : 'OFF'}
Currently between 00:00 and 05:00 (after midnight RTA surcharge window): ${isAfterMidnight ? 'YES' : 'NO'}

VERIFIED TOOL OUTPUTS (from server/stations.json — USE THESE EXACT VALUES ONLY):
1. stationLookup matches:
${JSON.stringify(matchedLookups, null, 2)}

2. feederRoutes outputs:
${JSON.stringify(verifiedFeederData, null, 2)}

3. fareCalc output (Pune RTA formula):
${JSON.stringify(verifiedFare, null, 2)}

4. Complete verified Pune Metro Line 3 directory (fallback reference only):
${compactDirectory}

5. Active 30-minute live commuter reports right now:
${alertsContext}

Return ONLY the final structured JSON trip plan in ${LANG_NAMES[lang]} (${lang}) strictly matching the JSON schema.
Rules:
- Copy fair_fare numbers directly from fareCalc output above (estimated_inr: ${verifiedFare.estimatedInr}, base_fare_inr: ${verifiedFare.baseFareInr}, night_surcharge_inr: ${verifiedFare.nightSurchargeInr}, distance_km: ${verifiedFare.distanceKm}, is_after_midnight: ${verifiedFare.isAfterMidnight}).
- If a requested station is CLOSED (e.g. Baner Gaon, Baner Pashan Link Road, Bhosalenagar - RBI), set origin_station.status to "CLOSED" (or warn clearly) and guide the rider to its verified redirectStation.
- Incorporate any active 30-minute alerts for the matched station/exit into live_warnings and recommend the unaffected exit / PMPML feeder bus.
- Never invent exact arrival countdowns; always use the honest frequencyEstimate from stations.json.`;

  for (const [modelName, level] of [
    ['gemini-4-hydrogen', ThinkingLevel.MEDIUM],
    ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
  ] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const finalResponse = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: userPrompt,
          config: {
            systemInstruction: MASTER_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel: level },
            responseMimeType: 'application/json',
            responseSchema: tripPlanSchema,
          },
        })
      );

      const rawText = (finalResponse.text ?? '').trim();
      if (rawText) {
        return JSON.parse(rawText) as TripPlanResponse;
      }
    } catch (err) {
      recordModelCooldown(modelName, err, 'planTrip');
    }
  }

  return buildDeterministicTripPlanFallback({
    query,
    lang,
    extraHelp,
    nightMode,
    matchedLookups,
    verifiedFare,
    activeAlerts,
  });
}

/**
 * POST /api/report — gemini-3.5-flash-lite with ThinkingLevel.MINIMAL
 */
export async function parseReport(params: {
  text: string;
  station?: string;
  exit?: string;
  type?: ProblemType;
  lang: SupportedLang;
}): Promise<ParsedReportResult> {
  const ai = getGeminiClient();
  const stationsList = getAllLine3Stations()
    .map((s) => `${s.id}: ${s.name.en} (exits: ${s.exits.join(', ') || 'none - CLOSED'})`)
    .join('\n');

  const prompt = `Parse this Pune Metro Line 3 commuter problem report into structured JSON.
Input text: "${params.text}"
Selected station hint: "${params.station ?? ''}"
Selected exit hint: "${params.exit ?? ''}"
Selected problem type hint: "${params.type ?? ''}"
Language: ${params.lang}

Valid stations:
${stationsList}

Rules:
- Map stationId strictly to one of the valid station IDs above.
- Map type strictly to one of: NO_AUTOS, LIFT_BROKEN, BUS_LATE, OVERCHARGING, DARK_EXIT, WATER_LOGGING, CROWDED, SIGN_UNCLEAR, OTHER.
- Keep text concise (under 180 chars), helpful, and free of any personal info (no phone numbers/names).
- Set plausible = false ONLY if the input is obvious gibberish, spam, or abusive.`;

  const validTypes: ProblemType[] = [
    'NO_AUTOS',
    'LIFT_BROKEN',
    'BUS_LATE',
    'OVERCHARGING',
    'DARK_EXIT',
    'WATER_LOGGING',
    'CROWDED',
    'SIGN_UNCLEAR',
    'OTHER',
  ];

  if (!isModelOnCooldown('gemini-3.1-flash-lite')) {
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                stationId: { type: Type.STRING },
                station: { type: Type.STRING },
                exit: { type: Type.STRING },
                type: { type: Type.STRING },
                text: { type: Type.STRING },
                plausible: { type: Type.BOOLEAN },
              },
              required: ['stationId', 'station', 'exit', 'type', 'text', 'plausible'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as ParsedReportResult;
      const matched = stationLookup(parsed.stationId || params.station || 'hinjawadi-ph1').station;

      return {
        stationId: matched?.id ?? 'hinjawadi-ph1',
        station: matched?.name.en ?? parsed.station ?? 'Hinjawadi Phase I',
        exit: (parsed.exit || params.exit || matched?.exits[0] || 'Exit 1').slice(0, 64),
        type: validTypes.includes(parsed.type) ? parsed.type : params.type ?? 'OTHER',
        text: (parsed.text || params.text).slice(0, 240),
        plausible: parsed.plausible !== false,
      };
    } catch (err) {
      recordModelCooldown('gemini-3.1-flash-lite', err, 'parseReport');
    }
  }
  {
    const matched = stationLookup(params.station || 'hinjawadi-ph1').station;
    return {
      stationId: matched?.id ?? 'hinjawadi-ph1',
      station: matched?.name.en ?? 'Hinjawadi Phase I',
      exit: (params.exit || matched?.exits[0] || 'Exit 1').slice(0, 64),
      type: params.type && validTypes.includes(params.type) ? params.type : 'OTHER',
      text: params.text.slice(0, 240),
      plausible: true,
    };
  }
}

/**
 * POST /api/sign — Spatial Context Fusion via gemini-4-hydrogen with ThinkingLevel.LOW
 * Passes both uploaded station sign image AND full active 30-minute reports list.
 */
export async function analyzeSign(params: {
  imageBase64?: string;
  mimeType?: string;
  signTextFallback?: string;
  stationId?: string;
  activeTripSummary?: string;
  mode?: 'sign' | 'ticket' | 'notice';
  lang: SupportedLang;
  extraHelp: boolean;
  nightMode: boolean;
  activeAlerts: LiveReportRecord[];
}): Promise<SignGuideResult> {
  const ai = getGeminiClient();
  const {
    imageBase64,
    mimeType,
    signTextFallback,
    stationId,
    activeTripSummary,
    mode = 'sign',
    lang,
    extraHelp,
    nightMode,
    activeAlerts,
  } = params;

  const station = stationId ? stationLookup(stationId).station : null;
  const alertsPayload = activeAlerts.slice(0, 10).map((a) => ({
    stationId: a.stationId,
    station: a.stationName,
    exit: a.exit,
    type: a.problemType,
    summary: a.summary,
    confirmations: a.confirmations,
  }));

  const stationContext = station
    ? `Selected station context: ${station.name.en} (${station.status}). Exits: ${station.exits.join(', ')}. Lifts: ${station.lifts.join(', ')}. Feeder buses: ${station.feederBuses.map((b) => `${b.route} to ${b.to} (${b.frequency})`).join('; ')}. ${station.interchangeNote ?? ''}`
    : 'Station context: Pune Metro network (Blue Line (Aqua), Purple Line, Pink Line) + PMPML buses.';

  const stationLineId =
    station?.lineId === 'pink' ||
    station?.lineId === 'purple' ||
    station?.lineId === 'aqua'
      ? station.lineId
      : null;
  const archContext = buildCameraArchitecturePromptContext({
    nearestStationId: station?.id ?? stationId ?? null,
    nearestStationName: station?.name.en ?? null,
    nearestLineId: stationLineId,
    activeTripSummary: activeTripSummary ?? null,
  });

  const modeHint =
    mode === 'ticket'
      ? 'Focus: TICKET MACHINE / FARE CHART / QR GATE — explain exact steps to buy a Blue Line (Aqua), Purple Line, Pink Line, or interchange ticket clearly.'
      : mode === 'notice'
        ? 'Focus: STATION NOTICE / PLATFORM BOARD — summarize closures, lift maintenance, or feeder timing changes accurately.'
        : 'Focus: FULL SPATIAL STATION INTERIOR & SIGN NAVIGATION — inspect the entire environment (ceiling height, viaduct vs deep underground skylight atrium, Platform Screen Doors, AFC gates, stairs, escalators, lifts, stripe colors, platform boards) to tell the rider WHICH FLOOR they are on, whether to go UP/DOWN/SKYWALK, and WHICH PLATFORM (1 or 2) & SIDE to take.';

  const textPrompt = `You are in hands-free SPATIAL GUIDE mode performing Station Interior, Floor Recognition & Context Fusion for a Pune Metro & PMPML rider.
Respond strictly in ${LANG_NAMES[lang]} (${lang}).
${modeHint}
Extra Help (senior, lift-first, slow simple sentences): ${extraHelp ? 'ON' : 'OFF'}
Night Mode (after 9 PM safety context): ${nightMode ? 'ON' : 'OFF'}

${stationContext}

${archContext}

Active 30-minute live commuter reports across Pune Metro right now (JSON):
${JSON.stringify(alertsPayload, null, 2)}

${signTextFallback ? `Fallback scene/sign text provided: "${signTextFallback}"` : 'Inspect the attached camera image completely — identify the exact station floor (L0 Ground, L+1 Middle Concourse, L+2 Elevated Platform, L-1 Underground Mezzanine, L-2 Deep Underground Purple Platform), any escalators/lifts/stairs/skywalk, and platform boards.'}

SPATIAL NAVIGATION TASK:
1. Identify what is visible ("sign_text"), matched station ("station"), and nearest exit/gate/platform ("exit").
2. Determine "detected_floor" (e.g., "L+1 · Middle Concourse", "L+2 · Top Floor Blue Line", "L-2 · Deep Underground Purple Line", "L0 · Street Entry").
3. Determine "vertical_action": one of "GO_UP", "GO_DOWN", "SKYWALK", "STAY_LEVEL", or "UNKNOWN" based on the rider's active trip or visible transfer arrows.
4. Provide "target_platform" (e.g., "Platform 1 · Towards Ramwadi") and "platform_side" (e.g., "Right side after escalator") when applicable.
5. Cross-check that station and exit against active 30-minute live reports above. If matched, warn in "active_warning" and redirect in "reroute_advice".
6. Write "spoken_guidance" as 2 short, warm, clear spoken sentences in ${LANG_NAMES[lang]} telling the rider where they currently are (floor/level) and their exact next physical step.
Return ONLY JSON matching the schema.`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (imageBase64) {
    parts.push({
      inlineData: {
        mimeType: mimeType || 'image/jpeg',
        data: imageBase64,
      },
    });
  }
  parts.push({ text: textPrompt });

  for (const [modelName, level] of [
    ['gemini-4-hydrogen', ThinkingLevel.LOW],
    ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
  ] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: { parts },
          config: {
            systemInstruction: MASTER_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel: level },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sign_text: { type: Type.STRING },
                station: { type: Type.STRING },
                exit: { type: Type.STRING },
                detected_floor: { type: Type.STRING, nullable: true },
                vertical_action: { type: Type.STRING, nullable: true },
                target_platform: { type: Type.STRING, nullable: true },
                platform_side: { type: Type.STRING, nullable: true },
                active_warning: { type: Type.STRING, nullable: true },
                reroute_advice: { type: Type.STRING },
                spoken_guidance: { type: Type.STRING },
                safety_note: { type: Type.STRING, nullable: true },
              },
              required: [
                'sign_text',
                'station',
                'exit',
                'reroute_advice',
                'spoken_guidance',
              ],
            },
          },
        })
      );
      const raw = (response.text ?? '').trim();
      if (raw) {
        return JSON.parse(raw) as SignGuideResult;
      }
    } catch (err) {
      recordModelCooldown(modelName, err, 'analyzeSign');
    }
  }

  const fallbackStation = station ?? getAllLine3Stations()[0];
  const fallbackExit = fallbackStation.exits[0] || 'Exit 1';
  const matchedAlert = activeAlerts.find((a) => a.stationId === fallbackStation.id);
  const stName = fallbackStation.name[lang] || fallbackStation.name.en;
  const feederHint = fallbackStation.feederBuses[0]
    ? `${fallbackStation.feederBuses[0].route} (${fallbackStation.feederBuses[0].to})`
    : fallbackExit;

  return {
    sign_text: signTextFallback || `${stName} — ${fallbackExit}`,
    station: stName,
    exit: fallbackExit,
    detected_floor:
      fallbackStation.id === 'district-court'
        ? 'L+1 · Middle Concourse & Pink Skywalk'
        : 'L+1 · First Floor Concourse',
    vertical_action: 'STAY_LEVEL',
    target_platform: 'Platform 1 / Platform 2 (follow corridor colour boards)',
    platform_side: 'Check overhead directional arrow above AFC gates',
    active_warning: matchedAlert
      ? `${matchedAlert.stationName} ${matchedAlert.exit}: ${matchedAlert.summary} (${matchedAlert.confirmations} riders)`
      : null,
    reroute_advice: matchedAlert
      ? `Avoid ${matchedAlert.exit} right now; use ${fallbackExit} or board PMPML ${feederHint}.`
      : `Follow signs toward ${fallbackExit}. Lifts: ${fallbackStation.lifts.join(', ') || 'Concourse gate'}.`,
    spoken_guidance:
      lang === 'mr'
        ? `${stName} ${fallbackExit} कडे जा. ${matchedAlert ? `सावधान: ${matchedAlert.exit} येथे अडचण नोंदवली आहे.` : `PMPML ${feederHint} उपलब्ध आहे.`}`
        : lang === 'hi'
          ? `${stName} ${fallbackExit} की ओर जाएं। ${matchedAlert ? `ध्यान दें: ${matchedAlert.exit} पर अभी अलर्ट है।` : `PMPML ${feederHint} उपलब्ध है।`}`
          : `Head toward ${fallbackExit} at ${stName}. ${matchedAlert ? `Live alert on ${matchedAlert.exit}; use ${feederHint} instead.` : `PMPML ${feederHint} is available.`}`,
    safety_note: nightMode ? 'Night Mode: Last train ~22:30. Call 112 in emergencies.' : null,
  };
}

/**
 * POST /api/complaint — User-Sent Complaint Drafter via gemini-4-hydrogen with ThinkingLevel.LOW
 */
export async function draftComplaint(params: {
  station: string;
  stationId?: string;
  exit: string;
  problemType: ProblemType;
  count: number;
  timeWindow?: string;
  summary?: string;
  agencies?: string[];
  rewriteInstruction?: string;
  lang: SupportedLang;
}): Promise<ComplaintDraftResult> {
  const ai = getGeminiClient();
  const defaultAgency = mapProblemToAgency(params.problemType, params.stationId);
  const agency =
    Array.isArray(params.agencies) && params.agencies.length > 0
      ? params.agencies.join(' & ')
      : defaultAgency;
  const recipientEmail =
    agency.includes('PMPML') || params.problemType === 'BUS_LATE'
      ? 'complaints@pmpml.org'
      : 'support@punerimetro.in';
  const timeWindow = params.timeWindow || 'Last 30 minutes (peak commute)';

  const prompt = `Draft a concise, polite, factual civic complaint for a Pune Metro Line 3 commuter to review and send themselves.
Language: ${LANG_NAMES[params.lang]} (${params.lang}) — write the subject, email_body and x_post_draft in ${LANG_NAMES[params.lang]} (Marathi/Hindi/English matching user preference; keep official email addresses and @MetroPuneri handle intact).

Verified incident details:
- Station: ${params.station}
- Exit / Gate: ${params.exit}
- Issue Type: ${params.problemType}
- Rider Report Count: ${params.count} commuters
- Time Window: ${timeWindow}
- Context: ${params.summary || 'Repeated last-mile commuter disruption reported at this exit.'}
- Target Agency: ${agency}
- Target Email: ${recipientEmail}
${params.rewriteInstruction ? `- User Rewrite Request: ${params.rewriteInstruction}` : ''}

Rules:
- Keep email_body polite, respectful, civic-minded, and under ${params.rewriteInstruction === 'shorter' ? '65' : '120'} words, explicitly citing station, exit, time window, and rider count.
- Keep x_post_draft under 240 characters and MUST mention @MetroPuneri (and @PMPMLPune if feeder bus/auto related).
- Never include any personal name or phone number.
- Return ONLY JSON matching the schema.`;

  for (const [modelName, level] of [
    ['gemini-4-hydrogen', ThinkingLevel.LOW],
    ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
  ] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: level },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recipient_agency: { type: Type.STRING },
                recipient_email: { type: Type.STRING },
                subject: { type: Type.STRING },
                email_body: { type: Type.STRING },
                x_post_draft: { type: Type.STRING },
                station: { type: Type.STRING },
                exit: { type: Type.STRING },
                issue_count: { type: Type.NUMBER },
                time_window: { type: Type.STRING },
              },
              required: [
                'recipient_agency',
                'recipient_email',
                'subject',
                'email_body',
                'x_post_draft',
                'station',
                'exit',
                'issue_count',
                'time_window',
              ],
            },
          },
        })
      );

      const drafted = JSON.parse((response.text ?? '{}').trim()) as ComplaintDraftResult;
      const xPost = (drafted.x_post_draft || '').includes('@MetroPuneri')
        ? drafted.x_post_draft
        : `@MetroPuneri ${drafted.x_post_draft || ''}`;

      return {
        ...drafted,
        recipient_agency: drafted.recipient_agency || agency,
        recipient_email: recipientEmail,
        station: drafted.station || params.station,
        exit: drafted.exit || params.exit,
        issue_count: Number.isFinite(drafted.issue_count) ? drafted.issue_count : params.count,
        time_window: drafted.time_window || timeWindow,
        x_post_draft: xPost.slice(0, 275),
      };
    } catch (err) {
      recordModelCooldown(modelName, err, 'draftComplaint');
    }
  }

  return {
    recipient_agency: agency,
    recipient_email: recipientEmail,
    subject: `Pune Metro Line 3 commuter alert: ${params.problemType} at ${params.station} (${params.exit})`,
    email_body: `Hello ${agency} team,\n\nIn the ${timeWindow}, ${params.count} Line 3 commuters reported ${params.problemType} at ${params.station} (${params.exit}). ${params.summary || 'Commuters need better last-mile signage and stand support.'}\n\nRequesting inspection and feeder update for riders.\nThank you.`,
    x_post_draft: `@MetroPuneri @PMPMLPune ${params.count} riders flagged ${params.problemType} at ${params.station} (${params.exit}) in ${timeWindow}. Please review.`,
    station: params.station,
    exit: params.exit,
    issue_count: params.count,
    time_window: timeWindow,
  };
}

/**
 * POST /api/civic-brief — Weekly City Report Card AI Action Brief via gemini-4-hydrogen with ThinkingLevel.HIGH
 */
export async function generateCivicBrief(params: {
  activeReports: LiveReportRecord[];
  demandSignals?: DemandSignalRecord[];
  lang: SupportedLang;
}): Promise<CivicBriefResult> {
  const ai = getGeminiClient();
  const dataset = loadStationsDataset();
  const weeklyHotspots: WeeklyHotspot[] = dataset.weeklyHotspotsSeed ?? [];

  const prompt = `Generate a high-rigor Weekly City Report Card & AI Action Brief for Pune Metro Line 3 (Pink Line) civic stakeholders in ${LANG_NAMES[params.lang]} (${params.lang}).

Agencies to address explicitly:
1. Pune IT City Metro Line 3
2. PMPML Feeder Buses
3. PMC / PMRDA
4. Hinjawadi Companies

Anonymized Weekly Aggregates (zero PII):
${JSON.stringify(weeklyHotspots, null, 2)}

Live 30-Minute Commuter Reports right now:
${JSON.stringify(
  params.activeReports.map((r) => ({
    station: r.stationName,
    exit: r.exit,
    problemType: r.problemType,
    agency: mapProblemToAgency(r.problemType, r.stationId),
    confirmations: r.confirmations,
    summary: r.summary,
  })),
  null,
  2
)}

Implicit Cold-Start Demand Signals (station PLAN query spikes):
${JSON.stringify(params.demandSignals ?? [], null, 2)}

OUTPUT REQUIREMENTS:
1. "top_bottlenecks": Exactly 3 root-cause bottlenecks that cross-reference auto shortages, feeder bus delays, lift outages, and demand spikes across the corridor.
2. "agency_actions": Concrete, realistic operational recommendations split across the 4 agencies ("Pune IT City Metro Line 3", "PMPML Feeder Buses", "PMC / PMRDA", "Hinjawadi Companies").
3. "agency_reply_preview": One realistic preview badge showing how an agency closes the loop (e.g., agency: "PMPML Feeder Buses", status_label: "Agency Reply Preview", reply_text: "PMPML replied: Extra Feeder 11 loop queued for 8:20 AM at Hinjawadi Phase I Exit 1", eta_window: "Next peak window").
4. "complaint_draft": One respectful, factual user-sendable complaint draft mentioning @MetroPuneri in x_post_draft and using support@punerimetro.in or complaints@pmpml.org.

Return ONLY valid JSON matching the schema.`;

  for (const [modelName, level] of [
    ['gemini-4-hydrogen', ThinkingLevel.HIGH],
    ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
  ] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: level },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                executive_summary: { type: Type.STRING },
                top_bottlenecks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      root_cause: { type: Type.STRING },
                      affected_stations: { type: Type.STRING },
                      cross_reference: { type: Type.STRING },
                    },
                    required: ['title', 'root_cause', 'affected_stations', 'cross_reference'],
                  },
                },
                agency_actions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      agency: { type: Type.STRING },
                      priority: { type: Type.STRING },
                      action: { type: Type.STRING },
                      station_focus: { type: Type.STRING },
                    },
                    required: ['agency', 'priority', 'action', 'station_focus'],
                  },
                },
                agency_reply_preview: {
                  type: Type.OBJECT,
                  properties: {
                    agency: { type: Type.STRING },
                    status_label: { type: Type.STRING },
                    reply_text: { type: Type.STRING },
                    eta_window: { type: Type.STRING },
                  },
                  required: ['agency', 'status_label', 'reply_text', 'eta_window'],
                },
                complaint_draft: {
                  type: Type.OBJECT,
                  properties: {
                    recipient_agency: { type: Type.STRING },
                    recipient_email: { type: Type.STRING },
                    subject: { type: Type.STRING },
                    email_body: { type: Type.STRING },
                    x_post_draft: { type: Type.STRING },
                  },
                  required: [
                    'recipient_agency',
                    'recipient_email',
                    'subject',
                    'email_body',
                    'x_post_draft',
                  ],
                },
              },
              required: [
                'headline',
                'executive_summary',
                'top_bottlenecks',
                'agency_actions',
                'agency_reply_preview',
                'complaint_draft',
              ],
            },
          },
        })
      );

      const raw = (response.text ?? '').trim();
      if (raw) {
        return JSON.parse(raw) as CivicBriefResult;
      }
    } catch (err) {
      recordModelCooldown(modelName, err, 'generateCivicBrief');
    }
  }

  return {
    headline: 'Weekly Line 3 Last-Mile Bottleneck Brief',
    executive_summary:
      'Morning peak auto shortages at Hinjawadi Phase I Exit 2 and feeder delays at Wakad Chowk Exit 1 account for the highest commuter friction across Pink Line exits.',
    top_bottlenecks: [
      {
        title: 'Peak-hour auto gap at Hinjawadi Phase I Exit 2',
        root_cause: 'High 8:00–10:00 AM office arrivals outpace Exit 2 auto bay dispatch.',
        affected_stations: 'Hinjawadi Phase I, Hinjawadi Phase II',
        cross_reference: 'Confirmed by live rider alerts and elevated Phase II demand signals.',
      },
      {
        title: 'Wakad Chowk Exit 1 feeder dwell variance',
        root_cause: 'Highway merge congestion delays W1-F1 loops by 10–15 minutes.',
        affected_stations: 'Wakad Chowk',
        cross_reference: 'Frequent BUS_LATE reports at Exit 1 hub.',
      },
      {
        title: 'Concourse lift & meter fairness alerts',
        root_cause: 'Unannounced Baner Gaon closure shifts riders to Balewadi Phata single-staircase exits.',
        affected_stations: 'Balewadi Phata, Maan',
        cross_reference: 'Verified from stations.json + live 30-min alerts.',
      },
    ],
    agency_actions: [
      {
        agency: 'PMPML Feeder Buses',
        priority: 'HIGH',
        action: 'Move 2 morning loops from 10 AM to 8:30 AM at Hinjawadi Phase I Exit 1.',
        station_focus: 'Hinjawadi Phase I & Wakad Chowk',
      },
      {
        agency: 'Pune IT City Metro Line 3',
        priority: 'HIGH',
        action: 'Display Marathi & Hindi signage pointing to working concourse lifts at Balewadi Phata & Maan.',
        station_focus: 'Balewadi Phata, Maan',
      },
      {
        agency: 'PMC / PMRDA',
        priority: 'MEDIUM',
        action: 'Improve auto stand bay lighting and pre-paid RTA meter rate boards at Exit 2.',
        station_focus: 'Hinjawadi Phase I Exit 2',
      },
      {
        agency: 'Hinjawadi Companies',
        priority: 'MEDIUM',
        action: 'Sync IT campus shuttle pickup windows with Hinjawadi Phase II train arrivals.',
        station_focus: 'Hinjawadi Phase II',
      },
    ],
    agency_reply_preview: {
      agency: 'PMPML Feeder Buses',
      status_label: 'Agency Reply Preview',
      reply_text: 'PMPML replied: Extra Feeder H1-F1 loop scheduled 8:20 AM at Hinjawadi Phase I Exit 1.',
      eta_window: 'Next morning peak',
    },
    complaint_draft: {
      recipient_agency: 'PMPML Feeder Buses',
      recipient_email: 'complaints@pmpml.org',
      subject: 'Pink Line Weekly Brief: Additional 8–10 AM Feeder Loop at Hinjawadi Phase I & Wakad Chowk',
      email_body:
        'Respected PMPML & Line 3 Teams,\n\nAnonymized commuter alerts show recurring morning auto shortages at Hinjawadi Phase I Exit 2 and feeder waits at Wakad Chowk Exit 1. Adding two 8:00–10:00 AM feeder loops will help thousands of daily riders reach offices smoothly.',
      x_post_draft:
        '@MetroPuneri @PMPMLPune Weekly Line 3 rider data highlights 8–10 AM last-mile pinch at Hinjawadi Ph I Exit 2 & Wakad Chowk Exit 1. Extra feeder loop requested.',
    },
  };
}

export async function searchMetroUpdates(params: {
  query: string;
  lang: SupportedLang;
}): Promise<{
  summary: string;
  sources: Array<{ title: string; uri: string }>;
}> {
  const ai = getGeminiClient();
  if (!isModelOnCooldown('gemini-4-hydrogen')) {
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Provide a concise, factual update in ${LANG_NAMES[params.lang]} (${params.lang}) about Pune Metro (Blue Line (Aqua), Purple Line, Pink Line) or PMPML city + Ring Road buses for this commuter question: "${params.query}". Keep it to 3-4 short bullet points.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        })
      );

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources: Array<{ title: string; uri: string }> = [];
      for (const chunk of chunks) {
        const web = chunk.web;
        if (web?.uri) {
          sources.push({
            title: web.title || web.uri,
            uri: web.uri,
          });
        }
      }

      return {
        summary: response.text ?? 'No recent updates found.',
        sources,
      };
    } catch (err) {
      recordModelCooldown('gemini-4-hydrogen', err, 'searchMetroUpdates');
    }
  }

  return {
    summary:
      '• Pune Metro Blue Line (Aqua: Vanaz ↔ Ramwadi), Purple Line (PCMC ↔ Swargate), and Pink Line (Hinjawadi ↔ District Court) run 06:00–22:30 IST (about every 5–8 min peak).\n• Baner Gaon, Baner-Pashan Link Road, and Bhosalenagar-RBI on the Pink Line remain closed (~Jan 2027) — use Aundh, Balewadi Phata, or Pune University.\n• District Court connects Pink Line to Purple & Blue Line (Aqua) (separate ticket required), backed by PMPML city + Ring Road buses.',
    sources: [{ title: 'Pune Metro Network', uri: 'https://punemetrorail.org/' }],
  };
}

export async function findNearbyPlaces(params: {
  stationId: string;
  nightMode: boolean;
  query?: string;
  lang: SupportedLang;
}): Promise<{
  markdown: string;
  places: Array<{ title: string; uri: string; snippets: string[] }>;
}> {
  const ai = getGeminiClient();
  const station = stationLookup(params.stationId).station ?? getAllLine3Stations()[0];
  const prompt = params.query
    ? `Near ${station.name.en} Metro Station in Pune (${params.query}), list helpful verified places in ${LANG_NAMES[params.lang]} (${params.lang}) with brief walking context.`
    : params.nightMode
      ? `Near ${station.name.en} Metro Station in Pune, list well-lit open-late pharmacies, 24/7 hospitals, cafes, or major bus/auto stands useful for late-night commuters in ${LANG_NAMES[params.lang]} (${params.lang}). Remind riders this is informational only and to call 112 in emergencies.`
      : `Near ${station.name.en} Metro Station in Pune, list nearby PMPML bus stops, auto stands, pharmacies, and key landmarks in ${LANG_NAMES[params.lang]} (${params.lang}).`;

  if (!isModelOnCooldown('gemini-4-hydrogen')) {
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleMaps: {} }],
            toolConfig: {
              retrievalConfig: {
                latLng: {
                  latitude: station.lat,
                  longitude: station.lng,
                },
              },
            },
          },
        })
      );

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const places: Array<{ title: string; uri: string; snippets: string[] }> = [];
      for (const chunk of chunks) {
        const m = chunk.maps;
        if (m?.uri) {
          const snippets = (m.placeAnswerSources?.reviewSnippets ?? [])
            .map((s) => {
              const rec = s as { content?: string; title?: string };
              return rec.content || rec.title;
            })
            .filter((x): x is string => Boolean(x));
          places.push({
            title: m.title || 'View on Google Maps',
            uri: m.uri,
            snippets,
          });
        }
      }

      return {
        markdown: response.text ?? 'No nearby places returned.',
        places,
      };
    } catch (err) {
      recordModelCooldown('gemini-4-hydrogen', err, 'findNearbyPlaces');
    }
  }

  const mapsUrl = `https://www.openstreetmap.org/?mlat=${station.lat}&mlon=${station.lng}#map=16/${station.lat}/${station.lng}`;
  const feederLabel = station.feederBuses[0]
    ? `${station.feederBuses[0].route} (${station.feederBuses[0].to})`
    : 'PMPML Feeder bay';
  return {
    markdown: params.nightMode
      ? `Near ${station.name.en}: use well-lit ${station.exits[0] || 'Exit 1'} near the main auto stand & ${feederLabel}. Information only — call 112 in emergencies.`
      : `Near ${station.name.en}: ${station.exits[0] || 'Exit 1'} connects to auto stand & ${feederLabel}.`,
    places: [
      {
        title: `${station.name.en} — Main Exit & Feeder Bay`,
        uri: mapsUrl,
        snippets: [feederLabel],
      },
    ],
  };
}

export async function synthesizeSpeech(params: {
  text: string;
  lang: SupportedLang;
  extraHelp: boolean;
}): Promise<{ audioBase64: string; mimeType: string }> {
  if (isModelOnCooldown('gemini-3.8-flash-lite-tts')) {
    throw new Error('TTS cooldown active — using device speech fallback.');
  }
  const ai = getGeminiLiveClient();
  const style = params.extraHelp
    ? 'Warm, patient, slow, and very clear transit announcement voice suitable for senior citizens'
    : 'Calm, clear, reassuring metro transit guide voice';

  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: params.text.slice(0, 600),
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      })
    );

    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      throw new Error('Gemini TTS did not return audio data.');
    }

    return {
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
    };
  } catch (err) {
    recordModelCooldown('gemini-3.8-flash-lite-tts', err, 'synthesizeSpeech');
    throw err;
  }
}

/**
 * Transcribes recorded MediaRecorder clips (Marathi / Hindi / English) via v1beta
 * gemini-3.5-transcribe with automatic fallback to gemini-4-hydrogen audio understanding.
 */
export async function transcribeAudio(params: {
  audioBase64: string;
  mimeType: string;
  lang: SupportedLang;
}): Promise<{ transcript: string }> {
  const promptText = `Transcribe this Pune Metro Line 3 commuter voice message cleanly in ${LANG_NAMES[params.lang]} (${params.lang}). Return only the exact spoken words without quotes or commentary.`;
  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const contents = {
    parts: [
      {
        inlineData: {
          mimeType: cleanMime,
          data: params.audioBase64,
        },
      },
      {
        text: promptText,
      },
    ],
  };

  if (!isModelOnCooldown('gemini-3.5-transcribe')) {
    try {
      const liveAi = getGeminiLiveClient();
      const response = await withRetry(() =>
        liveAi.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents,
        })
      );
      const text = (response.text ?? '').trim();
      if (text) return { transcript: text };
    } catch (err) {
      recordModelCooldown('gemini-3.5-transcribe', err, 'transcribeAudio');
    }
  }

  const ai = getGeminiClient();
  for (const modelName of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const fallbackResponse = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        })
      );
      const txt = (fallbackResponse.text ?? '').trim();
      if (txt) return { transcript: txt };
    } catch (err) {
      recordModelCooldown(modelName, err, 'transcribeAudio');
    }
  }

  throw new Error('Voice transcription unavailable right now — please type your destination.');
}

export interface AssistantAction {
  type:
    | 'NAVIGATE'
    | 'OPEN_CAMERA'
    | 'PLAN_ROUTE'
    | 'FOCUS_STATION'
    | 'SET_MAP_VIEW'
    | 'FILTER_MAP'
    | 'PREFILL_REPORT'
    | 'OPEN_COMPLAINT'
    | 'TOGGLE_MODE'
    | 'END_TRIP';
  view?: 'home' | 'map' | 'trips' | 'helpers' | 'plan' | 'guide' | 'report' | 'complaint' | 'desk' | 'team';
  cameraMode?: 'sign' | 'ticket' | 'notice';
  from?: string;
  to?: string;
  stationId?: string;
  setAsTarget?: boolean;
  mapType?: 'roadmap' | 'satellite' | 'hybrid';
  closeView?: boolean;
  mapFilter?: 'all' | 'live-buses' | 'autos' | 'bus' | 'lifts';
  streetLabel?: string;
  lat?: number;
  lng?: number;
  problemType?: ProblemType;
  exit?: string;
  note?: string;
  autoSubmit?: boolean;
  lang?: SupportedLang;
}

export interface AssistantOrchestrationResponse {
  spoken_reply: string;
  actions: AssistantAction[];
}

function deterministicAssistantFallback(
  prompt: string,
  lang: SupportedLang,
  activeAlerts: LiveReportRecord[]
): AssistantOrchestrationResponse {
  const q = prompt.toLowerCase();
  const actions: AssistantAction[] = [];
  let spoken = '';

  const matched = stationLookup(prompt);

  if (q.includes('camera') || q.includes('billboard') || q.includes('sign') || q.includes('guide') || q.includes('पाटी')) {
    const mode = q.includes('ticket') ? 'ticket' : q.includes('notice') ? 'notice' : 'sign';
    actions.push({ type: 'OPEN_CAMERA', cameraMode: mode });
    spoken =
      lang === 'mr'
        ? 'मागील कॅमेरा सुरू करून मार्गदर्शक उघडत आहे. पाटीकडे कॅमेरा धरा.'
        : lang === 'hi'
          ? 'बैक कैमरा के साथ गाइड खोल रहा हूँ। बोर्ड की तरफ कैमरा दिखाएं।'
          : 'Opening live rear camera in Guide mode so I can read the sign or billboard for you.';
  } else if (q.includes('lift') || q.includes('elevator') || q.includes('pmpml') || q.includes('bus') || q.includes('feeder')) {
    const filter = q.includes('lift') || q.includes('elevator') ? 'lifts' : 'bus';
    actions.push({ type: 'NAVIGATE', view: 'map' });
    actions.push({ type: 'FILTER_MAP', mapFilter: filter });
    if (matched.found && matched.station) {
      actions.push({ type: 'FOCUS_STATION', stationId: matched.station.id, setAsTarget: true });
    }
    spoken =
      filter === 'lifts'
        ? `Showing lifts & accessibility stations on the Live Map${matched.station ? ` centered on ${matched.station.name.en}` : ''}.`
        : `Showing PMPML feeder buses on the Live Map${matched.station ? ` for ${matched.station.name.en}` : ''}.`;
  } else if (q.includes('trip') || q.includes('saved') || q.includes('my trip')) {
    actions.push({ type: 'NAVIGATE', view: 'trips' });
    spoken = 'Opening My Trips with your daily saved commutes and instant auto-availability checks.';
  } else if (q.includes('helper') || q.includes('reward') || q.includes('streak') || q.includes('reply') || q.includes('replies')) {
    actions.push({ type: 'NAVIGATE', view: 'helpers' });
    spoken = 'Opening Helpers & Official Replies to view agency responses and push notifications.';
  } else if (q.includes('complaint') || q.includes('letter') || q.includes('email')) {
    actions.push({ type: 'OPEN_COMPLAINT', stationId: matched.station?.id });
    spoken = 'Opening the Civic Complaint Drafter for Pune Metro & PMPML agencies.';
  } else if (q.includes('home') || q.includes('start')) {
    actions.push({ type: 'NAVIGATE', view: 'home' });
    spoken = 'Returning to the GharTak home screen.';
  } else if (q.includes('satellite') || q.includes('close view') || q.includes('zoom')) {
    const sat = q.includes('satellite') || q.includes('सॅटेलाइट');
    const close = q.includes('close') || q.includes('zoom');
    actions.push({ type: 'NAVIGATE', view: 'map' });
    actions.push({ type: 'SET_MAP_VIEW', mapType: sat ? 'satellite' : undefined, closeView: close });
    if (matched.found && matched.station) {
      actions.push({ type: 'FOCUS_STATION', stationId: matched.station.id, setAsTarget: true });
    }
    spoken = 'Switched the live map to your requested view.';
  } else if (q.includes('city desk') || q.includes('desk') || q.includes('report card') || q.includes('weekly')) {
    actions.push({ type: 'NAVIGATE', view: 'desk' });
    spoken = `Opening Officials City Desk. There are currently ${activeAlerts.length} live 30-minute rider alerts.`;
  } else if (q.includes('team') || q.includes('console') || q.includes('gtfs')) {
    actions.push({ type: 'NAVIGATE', view: 'team' });
    spoken = 'Opening the GharTak Team Console with live report moderation and GTFS/OSM station tools.';
  } else if (q.includes('report') || q.includes('no auto') || q.includes('lift broken') || q.includes('bus late')) {
    const pType: ProblemType = q.includes('lift')
      ? 'LIFT_BROKEN'
      : q.includes('bus')
        ? 'BUS_LATE'
        : q.includes('fare') || q.includes('overcharg')
          ? 'OVERCHARGING'
          : 'NO_AUTOS';
    actions.push({
      type: 'PREFILL_REPORT',
      stationId: matched.station?.id,
      problemType: pType,
      note: prompt.slice(0, 180),
      autoSubmit: q.includes('submit') || q.includes('report this'),
    });
    spoken = `Opening Report screen${matched.station ? ` for ${matched.station.name.en}` : ''}.`;
  } else if (q.includes('map') || q.includes('live map')) {
    actions.push({ type: 'NAVIGATE', view: 'map' });
    if (matched.found && matched.station) {
      actions.push({ type: 'FOCUS_STATION', stationId: matched.station.id, setAsTarget: true });
    }
    spoken = 'Opening the interactive Pune Metro Live Map.';
  } else if (q.includes('plan') || q.includes('route') || q.includes('go to') || matched.found) {
    actions.push({ type: 'PLAN_ROUTE', to: prompt, stationId: matched.station?.id });
    if (matched.found && matched.station) {
      actions.push({ type: 'FOCUS_STATION', stationId: matched.station.id, setAsTarget: true });
    }
    spoken = matched.found && matched.station
      ? `Planning your Pune Metro trip with ${matched.station.name.en} marked as your target station.`
      : 'Opening Plan mode and calculating your complete Pune Metro & PMPML route.';
  } else {
    const fallbackTrip = extractDestinationFallback(prompt);
    const isFollowUpQ =
      /\b(which exit|which platform|which floor|what floor|how much|fare|next train|timing|status|why|lift|escalator|night surcharge|rta|alert|problem|delay)\b/i.test(
        q
      ) && !/\b(to|reach|go to|take me|route to|from .+ to)\b/i.test(q);
    if (fallbackTrip.isTripIntent && fallbackTrip.destinationQuery && !isFollowUpQ) {
      actions.push({
        type: 'PLAN_ROUTE',
        from: fallbackTrip.originText,
        to: fallbackTrip.destinationQuery,
        stationId: matched.station?.id,
      });
      if (matched.found && matched.station) {
        actions.push({ type: 'FOCUS_STATION', stationId: matched.station.id, setAsTarget: true });
      }
      spoken = `Planning your Pune route to ${fallbackTrip.destinationQuery}.`;
    } else {
      spoken = `I'm Metro AI, connected to all GharTak screens (${activeAlerts.length} live alerts active). Ask me to plan a route to any Pune place, check live GPS and PMPML buses, open Camera Guide, or report an exit issue.`;
    }
  }

  return { spoken_reply: spoken, actions };
}

export async function orchestrateAssistant(params: {
  prompt: string;
  currentView: string;
  lang: SupportedLang;
  extraHelp: boolean;
  nightMode: boolean;
  selectedStationId: string;
  targetStationId: string;
  userCoords?: LatLng | null;
  streetLabel?: string;
  activeAlerts: LiveReportRecord[];
  officialRepliesCount: number;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  activeTripSummary?: string;
}): Promise<AssistantOrchestrationResponse> {
  const ai = getGeminiClient();
  const allStations = getAllLine3Stations();
  const stationsList = allStations
    .map((s) => `${s.id} (${s.name.en}, ${s.lineId || 'pink'}, ${s.status})`)
    .join(', ');

  // Dynamically identify true nearest open station across ALL 3 lines from user GPS
  let nearestSummary = 'Not resolved yet (ask or use selected station)';
  if (params.userCoords && allStations.length > 0) {
    const open = allStations.filter((s) => s.status === 'OPEN');
    let best = open[0] || allStations[0];
    let bestD = Infinity;
    for (const s of open) {
      const dLat = ((s.lat - params.userCoords.lat) * Math.PI) / 180;
      const dLng = ((s.lng - params.userCoords.lng) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((params.userCoords.lat * Math.PI) / 180) *
          Math.cos((s.lat * Math.PI) / 180) *
          Math.sin(dLng / 2) ** 2;
      const km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
      if (km < bestD) {
        bestD = km;
        best = s;
      }
    }
    const lineName =
      best.lineId === 'aqua'
        ? 'Blue Line (Aqua)'
        : best.lineId === 'purple'
          ? 'Purple Line'
          : 'Pink Line';
    const distLabel = bestD < 1 ? `${Math.round(bestD * 1000)} m` : `${bestD.toFixed(1)} km`;
    nearestSummary = `${best.name.en} on ${lineName} (${distLabel} away)`;
  }

  const alertsText = params.activeAlerts
    .slice(0, 8)
    .map((a) => `${a.stationName} ${a.exit}: ${a.problemType} (${a.confirmations} riders)`)
    .join('; ');

  const gpsText = params.userCoords
    ? `${params.userCoords.lat.toFixed(5)}, ${params.userCoords.lng.toFixed(5)}${params.streetLabel ? ` (${params.streetLabel})` : ''}`
    : 'Not shared / Pune general';

  const historyLines =
    Array.isArray(params.history) && params.history.length > 0
      ? params.history
          .slice(-10)
          .map((m) => `${m.role === 'user' ? 'Rider' : 'Metro AI'}: ${m.text.slice(0, 220)}`)
          .join('\n')
      : 'None (new app session)';

  const sysPrompt = `You are Metro AI, GharTak's official all-Pune transit assistant covering complete Pune:
- Blue Line (Aqua): Vanaz ↔ Anand Nagar ↔ Ideal Colony ↔ Nal Stop ↔ Garware College ↔ Deccan Gymkhana ↔ Chhatrapati Sambhaji Udyan ↔ PMC ↔ Civil Court (District Court) ↔ Mangalwar Peth ↔ Pune Railway Station ↔ Ruby Hall Clinic ↔ Bund Garden ↔ Yerawada ↔ Kalyani Nagar ↔ Ramwadi.
- Purple Line: PCMC ↔ Sant Tukaram Nagar ↔ Bhosari (Nashik Phata) ↔ Kasarwadi ↔ Phugewadi ↔ Dapodi ↔ Bopodi ↔ Khadki ↔ Range Hill ↔ Shivajinagar ↔ Civil Court (District Court) ↔ Kasba Peth ↔ Mandai ↔ Swargate.
- Pink Line: Megapolis Circle ↔ Quadron ↔ Infosys Ph2 ↔ Dohler ↔ Wipro ↔ Pall India ↔ Shivaji Chowk ↔ Hinjawadi Ph1 ↔ Wakad Chowk ↔ Balewadi Stadium ↔ NICMAR ↔ Ram Nagar ↔ Laxmi Nagar ↔ Balewadi Phata ↔ Baner Gaon (Closed) ↔ Baner ↔ Krushi Anusandhan ↔ Sakal Nagar ↔ Pune University ↔ RBI (Closed) ↔ Agriculture College ↔ Shivajinagar ↔ Civil Court (District Court).
- Interchanges: Civil Court (District Court) connects all 3 lines (Blue Aqua ↔ Purple underground same ticket; Pink Line elevated via ~150 m footbridge, separate ticket).
- All PMPML routes including Normal (Green) buses, AC (White) e-Buses, and Small & Big Ring Road routes.
ALWAYS identify yourself as Metro AI (NEVER call yourself Taku or Taco AI). Use meters for distances under 1 km and km for >= 1 km.

You have full access to every screen and data feed:
- Rider screens: home, map (Live Map), trips, helpers, plan (Voice + Trip Plan), guide (Rear Camera Sign Reader), report (3-sec problem report), complaint (Civic Letter Drafter).
- CRITICAL TRIP PLANNING RULE: Whenever the rider names ANY Pune destination, landmark, mall, college, office, area, or station they want to visit or get directions to (even just a place name like "Phoenix Mall of Millennium", "Sarasbaug", "Swargate", "Wakad to Shivajinagar", or "take me to Baner"), you MUST emit { "type": "PLAN_ROUTE", "from": <origin if given or null>, "to": <destination name> } in actions[] so GharTak immediately computes and opens the full Trip Plan! Never answer a new destination request with empty actions[].
- Map controls: FOCUS_STATION (with setAsTarget:true), SET_MAP_VIEW (mapType, closeView, lat, lng, streetLabel).
- Camera controls: OPEN_CAMERA with cameraMode ('sign' | 'ticket' | 'notice').
- Report controls: PREFILL_REPORT (set autoSubmit:true if user explicitly says "report this right now").
- Language toggle: TOGGLE_MODE (lang).
- Trip controls: END_TRIP when the rider says they arrived or wants to end/cancel the current trip.

Current UI, Accurate Live GPS & Session Context:
- Active screen: ${params.currentView}
- Language: ${params.lang}
- Live Rider GPS: ${gpsText}
- Closest open Metro station right now: ${nearestSummary}
- Active Trip Plan in progress: ${params.activeTripSummary || 'None yet'}
- Ongoing Session Chat History (continue naturally from here — if rider says "I reached X station, what next?", guide the exact next leg/switch/exit/bus!):
${historyLines}
- Live 30-min alerts (${params.activeAlerts.length}): ${alertsText || 'None'}
- Valid Pune Metro station IDs: ${stationsList}

Return ONLY JSON matching the schema with a concise, helpful spoken_reply in ${LANG_NAMES[params.lang]} and the exact actions[] needed (use empty actions[] ONLY if the rider is asking a follow-up question about their already-open trip or general Metro/RTA rules without naming a new destination).`;

  for (const modelName of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: `User command: "${params.prompt.slice(0, 400)}"`,
          config: {
            systemInstruction: sysPrompt,
            thinkingConfig: {
              thinkingLevel: modelName === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
            },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                spoken_reply: { type: Type.STRING },
                actions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      type: { type: Type.STRING },
                      view: { type: Type.STRING, nullable: true },
                      cameraMode: { type: Type.STRING, nullable: true },
                      from: { type: Type.STRING, nullable: true },
                      to: { type: Type.STRING, nullable: true },
                      stationId: { type: Type.STRING, nullable: true },
                      setAsTarget: { type: Type.BOOLEAN, nullable: true },
                      mapType: { type: Type.STRING, nullable: true },
                      closeView: { type: Type.BOOLEAN, nullable: true },
                      mapFilter: { type: Type.STRING, nullable: true },
                      streetLabel: { type: Type.STRING, nullable: true },
                      lat: { type: Type.NUMBER, nullable: true },
                      lng: { type: Type.NUMBER, nullable: true },
                      problemType: { type: Type.STRING, nullable: true },
                      exit: { type: Type.STRING, nullable: true },
                      note: { type: Type.STRING, nullable: true },
                      autoSubmit: { type: Type.BOOLEAN, nullable: true },
                      lang: { type: Type.STRING, nullable: true },
                    },
                    required: ['type'],
                  },
                },
              },
              required: ['spoken_reply', 'actions'],
            },
          },
        })
      );
      const raw = (response.text ?? '').trim();
      if (raw) {
        return JSON.parse(raw) as AssistantOrchestrationResponse;
      }
    } catch (err) {
      recordModelCooldown(modelName, err, 'orchestrateAssistant');
    }
  }

  return deterministicAssistantFallback(params.prompt, params.lang, params.activeAlerts);
}

export async function translateOfficialReply(params: {
  messageEn: string;
  stationName: string;
  agency: string;
}): Promise<{ messageMr: string; messageHi: string }> {
  const ai = getGeminiClient();
  const prompt = `Translate this official Pune Metro / PMPML civic desk reply to commuters into simple, warm Marathi (mr) and Hindi (hi).
Agency: ${params.agency}
Station: ${params.stationName}
English message: "${params.messageEn}"
Return JSON with messageMr and messageHi.`;

  for (const [modelName, level] of [
    ['gemini-4-hydrogen', ThinkingLevel.LOW],
    ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
  ] as const) {
    if (isModelOnCooldown(modelName)) continue;
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: level },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                messageMr: { type: Type.STRING },
                messageHi: { type: Type.STRING },
              },
              required: ['messageMr', 'messageHi'],
            },
          },
        })
      );
      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        messageMr?: string;
        messageHi?: string;
      };
      if (parsed.messageMr && parsed.messageHi) {
        return { messageMr: parsed.messageMr, messageHi: parsed.messageHi };
      }
    } catch (err) {
      recordModelCooldown(modelName, err, 'translateOfficialReply');
    }
  }

  return {
    messageMr: `${params.agency} (${params.stationName}): ${params.messageEn}`,
    messageHi: `${params.agency} (${params.stationName}): ${params.messageEn}`,
  };
}

// ============================================================================
// UNIVERSAL START-TO-END DOOR-TO-DOOR GEMINI TOOL ORCHESTRATOR
// ============================================================================

const doorToDoorTool = {
  functionDeclarations: [
    {
      name: 'plan_door_to_door_trip',
      description:
        'Plans a verified start-to-end Pune trip from user GPS (or origin text) to ANY destination: nearest open Metro, alighting Metro, exact exit side, connecting PMPML buses with drop stop & walk km, AND Pune RTA auto fare.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          destination_query: {
            type: Type.STRING,
            description: 'Target place, landmark, garden, mall, office, or area in Pune',
          },
          origin_text: {
            type: Type.STRING,
            description: 'Optional starting area in Pune if the user explicitly stated where they are starting from',
          },
          luggage_count: {
            type: Type.NUMBER,
            description: 'Optional number of large luggage bags (₹3 each under Pune RTA rules)',
          },
        },
        required: ['destination_query'],
      },
    },
  ],
};

export function extractDestinationFallback(query: string): {
  isTripIntent: boolean;
  destinationQuery: string;
  originText?: string;
} {
  const trimmed = query.trim();
  // Pure greeting or general RTA/system question without a destination
  const pureGreeting = /^(?:hi|hello|hey|namaste|namaskar|नमस्कार|नमस्ते|help|taku)[\s!?.]*$/i.test(trimmed);
  const pureRuleQuestion =
    /\b(?:night surcharge|rta rule|night rule|emergency|112|how much is night|when is last train)\b/i.test(
      trimmed
    ) && !/\b(?:to|towards|reach|go|visit|near|from)\b/i.test(trimmed);

  if (pureGreeting || pureRuleQuestion) {
    return { isTripIntent: false, destinationQuery: '' };
  }

  const cleaned = trimmed
    .replace(
      /^(?:hi|hello|hey|taku)?[\s,]*(?:i want to go to|take me to|how (?:do i|can i|to) (?:reach|get to|go to)|route to|plan(?: a)? trip to|go to|navigate to|please take me to)\s+/i,
      ''
    )
    .replace(/[?.!]+$/, '')
    .trim();

  // Match "from A to B" or "A to B"
  const fromToMatch = cleaned.match(/^(?:from\s+)?(.+?)\s+to\s+(.+)$/i);
  if (
    fromToMatch &&
    !/^(?:i want|how|take me|go|route|navigate|plan|need|get)$/i.test(fromToMatch[1].trim())
  ) {
    return {
      isTripIntent: true,
      originText: fromToMatch[1].trim(),
      destinationQuery: fromToMatch[2].replace(/[?.!]+$/, '').trim(),
    };
  }

  return { isTripIntent: true, destinationQuery: cleaned || trimmed };
}

export function buildDeterministicDoorToDoorReply(
  plan: DoorToDoorPlan,
  lang: SupportedLang
): string {
  if (plan.status === 'needs_origin') {
    if (lang === 'mr') {
      return `तुमचे लाइव्ह GPS बंद आहे किंवा पुण्याबाहेर आहे. कृपया वरच्या पट्टीमध्ये पुण्यातील सुरुवातीचा भाग टाईप करा किंवा निवडा (उदा. हिंजवडी फेज १, वाकड, बाणेर) आणि पुन्हा प्रयत्न करा.`;
    }
    if (lang === 'hi') {
      return `आपका लाइव GPS बंद है या पुणे के बाहर है। कृपया ऊपर की पट्टी में पुणे का शुरुआती इलाका लिखें या चुनें (जैसे हिंजवडी फेज 1, वाकड, बाणेर) और फिर कोशिश करें।`;
    }
    return (
      plan.errorMessage ||
      'Live GPS is off or outside Pune. Type your starting Pune area in the bar above (or pick a Demo Start) so GharTak can find your nearest open Metro station.'
    );
  }

  if (plan.status === 'destination_not_found' || plan.status === 'needs_clarification') {
    if (lang === 'mr') {
      return plan.status === 'needs_clarification'
        ? 'तुम्हाला पुण्यात नक्की कुठे जायचे आहे? कृपया मॉल, चौक किंवा जवळचे मेट्रो स्टेशन सांगा.'
        : `"${plan.destination.name}" पुण्यात सापडले नाही. कृपया जवळचा भाग किंवा प्रसिद्ध ठिकाणाचे नाव जोडून पुन्हा प्रयत्न करा.`;
    }
    if (lang === 'hi') {
      return plan.status === 'needs_clarification'
        ? 'आपको पुणे में कहाँ जाना है? कृपया किसी मॉल, चौक या नज़दीकी मेट्रो स्टेशन का नाम बताएं।'
        : `"${plan.destination.name}" पुणे में नहीं मिला। कृपया पास के इलाके या लैंडमार्क का नाम जोड़कर दोबारा कोशिश करें।`;
    }
    return (
      plan.errorMessage ||
      (plan.status === 'needs_clarification'
        ? 'Could you clarify your destination in Pune (e.g. landmark, mall, or area name)?'
        : `Could not locate "${plan.destination.name}" inside Pune.`)
    );
  }

  const topBus = plan.pmpmlOption.matches[0];
  const allBusNums = plan.pmpmlOption.matches.map((b) => b.routeNumber);
  const allBusList = allBusNums.join(', ');
  const busLineEn = topBus
    ? `All matching PMPML buses: ${allBusList}. Best match: Bus ${topBus.routeNumber} from ${topBus.boardingStopName} → get down at ${topBus.dropStopName} (₹${topBus.estimatedFareInr}, then walk ${topBus.walkToDestinationKm} km / ~${topBus.walkToDestinationMin} min).`
    : plan.pmpmlOption.note;
  const recNote = plan.modeRecommendation
    ? `${plan.modeRecommendation.headline} — ${plan.modeRecommendation.reason}`
    : '';

  if (plan.skipMetro) {
    if (lang === 'mr') {
      return [
        `१. सुरुवात आणि थेट मार्ग: ${plan.origin.label} → ${plan.destination.name} (${plan.autoOption.distanceKm} किमी). मेट्रोपेक्षा थेट बस किंवा रिक्षा जलद आहे.`,
        `२. पीएमपीएमएल बस (पर्याय A): ${topBus ? `सर्व बसेस: ${allBusList}. सर्वोत्तम बस ${topBus.routeNumber} (${topBus.boardingStopName}) → ${topBus.dropStopName} (₹${topBus.estimatedFareInr}), चालणे ${topBus.walkToDestinationKm} किमी (${topBus.walkToDestinationMin} मि.).` : 'थेट बस उपलब्ध नाही; रिक्षा किंवा चालणे निवडा.'}`,
        `३. रिक्षा योग्य मीटर दर (पर्याय B): ${plan.autoOption.breakdownText}. ${plan.autoOption.nightRuleNote}`,
        ...(recNote ? [`४. स्मार्ट सल्ला: ${recNote}`] : []),
      ].join('\n');
    }
    if (lang === 'hi') {
      return [
        `1. शुरुआत और सीधा रास्ता: ${plan.origin.label} → ${plan.destination.name} (${plan.autoOption.distanceKm} किमी)। मेट्रो की बजाय सीधा ऑटो या बस तेज़ रहेगा।`,
        `2. पीएमपीएमएल बस (विकल्प A): ${topBus ? `सभी बसें: ${allBusList}। मुख्य बस ${topBus.routeNumber} (${topBus.boardingStopName}) → ${topBus.dropStopName} (₹${topBus.estimatedFareInr}), पैदल ${topBus.walkToDestinationKm} किमी (${topBus.walkToDestinationMin} मिनट)।` : 'सीधी बस उपलब्ध नहीं; ऑटो या पैदल विकल्प चुनें।'}`,
        `3. ऑटो उचित मीटर किराया (विकल्प B): ${plan.autoOption.breakdownText}। ${plan.autoOption.nightRuleNote}`,
        ...(recNote ? [`4. स्मार्ट सलाह: ${recNote}`] : []),
      ].join('\n');
    }
    return [
      `1. Start & Direct Trip: ${plan.origin.label} → ${plan.destination.name}. ${plan.skipMetroReason}`,
      `2. Option A — PMPML Buses: ${busLineEn}`,
      `3. Option B — Auto-Rickshaw Fair Fare: ${plan.autoOption.breakdownText}. ${plan.autoOption.nightRuleNote}`,
      ...(recNote ? [`4. Smart Choice: ${recNote}`] : []),
    ].join('\n');
  }

  const m = plan.metroLeg!;
  const lineNames = m.linesUsed
    .map((l) => l.charAt(0).toUpperCase() + l.slice(1) + ' Line')
    .join(' → ');
  const departures =
    m.nextDeparturesEstimated.length > 0 ? m.nextDeparturesEstimated.join(', ') : '06:00 onwards';
  const closedNote =
    m.closedStationWarnings.length > 0 ? ` (${m.closedStationWarnings.join(' ')})` : '';
  const interchangeNote = m.interchangeNote ? ` ${m.interchangeNote}` : '';
  const alertNote =
    m.liveExitWarnings.length > 0
      ? ` Live alert: ${m.liveExitWarnings.map((a) => `${a.exit || ''} ${a.text}`.trim()).join('; ')}.`
      : '';

  if (lang === 'mr') {
    return [
      `१. सुरुवात आणि जवळचे सुरू मेट्रो स्टेशन: ${plan.origin.label} पासून ${m.boardingStation.name} (${plan.firstMile?.distanceKm ?? 0} किमी, रिक्षा अंदाजे ₹${plan.firstMile?.estimatedAutoInr ?? 30}).${closedNote}`,
      `२. मेट्रो प्रवास: ${lineNames} ने ${m.alightingStation.name} पर्यंत जा (${m.stopsCount} स्थानके, अंदाजे ${m.estimatedRideMin} मि., मेट्रो भाडे ~₹${m.estimatedMetroFareInr}, पुढच्या गाड्या: ${departures}, शेवटची गाडी: ${m.lastTrainTime}).${interchangeNote}`,
      `३. अचूक एक्झिट: ${m.recommendedExit.label} — ${m.recommendedExit.side} (${m.recommendedExit.hasLift ? 'लिफ्ट उपलब्ध' : 'पायऱ्या'}).${alertNote}`,
      `४. पर्याय A — पीएमपीएमएल बस: ${topBus ? `सर्व उपलब्ध बसेस: ${allBusList}. बस ${topBus.routeNumber} घ्या (${topBus.boardingStopName}) → ${topBus.dropStopName} (₹${topBus.estimatedFareInr}), तिथून चालणे ${topBus.walkToDestinationKm} किमी (${topBus.walkToDestinationMin} मि.).` : 'जवळ थेट बस नाही; एक्झिटबाहेर रिक्षा घ्या.'}`,
      `५. पर्याय B — रिक्षा योग्य मीटर दर: ${plan.autoOption.breakdownText}. ${plan.autoOption.nightRuleNote}`,
      ...(recNote ? [`६. स्मार्ट सल्ला: ${recNote}`] : []),
    ].join('\n');
  }

  if (lang === 'hi') {
    return [
      `1. शुरुआत और नज़दीकी खुला मेट्रो स्टेशन: ${plan.origin.label} से ${m.boardingStation.name} (${plan.firstMile?.distanceKm ?? 0} किमी, ऑटो लगभग ₹${plan.firstMile?.estimatedAutoInr ?? 30})।${closedNote}`,
      `2. मेट्रो यात्रा: ${lineNames} से ${m.alightingStation.name} तक जाएं (${m.stopsCount} स्टेशन, ~${m.estimatedRideMin} मिनट, मेट्रो किराया ~₹${m.estimatedMetroFareInr}, अगली ट्रेनें: ${departures}, आखिरी ट्रेन: ${m.lastTrainTime})।${interchangeNote}`,
      `3. सही एग्ज़िट: ${m.recommendedExit.label} — ${m.recommendedExit.side} (${m.recommendedExit.hasLift ? 'लिफ्ट उपलब्ध' : 'सीढ़ियाँ'})।${alertNote}`,
      `4. विकल्प A — पीएमपीएमएल बस: ${topBus ? `सभी उपलब्ध बसें: ${allBusList}। बस ${topBus.routeNumber} लें (${topBus.boardingStopName}) → ${topBus.dropStopName} (₹${topBus.estimatedFareInr}), फिर पैदल ${topBus.walkToDestinationKm} किमी (${topBus.walkToDestinationMin} मिनट)।` : 'सीधी बस उपलब्ध नहीं; एग्ज़िट के बाहर ऑटो लें।'}`,
      `5. विकल्प B — ऑटो उचित मीटर किराया: ${plan.autoOption.breakdownText}। ${plan.autoOption.nightRuleNote}`,
      ...(recNote ? [`6. स्मार्ट सलाह: ${recNote}`] : []),
    ].join('\n');
  }

  return [
    `1. Start & Nearest Open Metro: ${plan.origin.label} → ${m.boardingStation.name} (${plan.firstMile?.distanceKm ?? 0} km away, ~${plan.firstMile?.walkMin ?? 5} min walk or ₹${plan.firstMile?.estimatedAutoInr ?? 30} auto).${closedNote}`,
    `2. Metro Ride: Take ${lineNames} from ${m.boardingStation.name} to ${m.alightingStation.name} (${m.stopsCount} stops, ~${m.estimatedRideMin} min, metro fare ~₹${m.estimatedMetroFareInr}). Estimated trains: ${departures} (${m.headwayNote}; last train ${m.lastTrainTime}).${interchangeNote}`,
    `3. Exact Exit Side: Take ${m.recommendedExit.label} — ${m.recommendedExit.side} (${m.recommendedExit.hasLift ? 'Lift available · ' : ''}${m.recommendedExit.reason}).${alertNote}`,
    `4. Option A — PMPML Buses: ${busLineEn}`,
    `5. Option B — Auto-Rickshaw Fair Fare: ${plan.autoOption.breakdownText}. ${plan.autoOption.nightRuleNote}`,
    ...(recNote ? [`6. Smart Choice: ${recNote}`] : []),
  ].join('\n');
}

export function doorToDoorToTripPlan(
  plan: DoorToDoorPlan,
  replyText: string,
  lang: SupportedLang
): TripPlanResponse {
  const m = plan.metroLeg;
  const lastMileOptions: TripPlanResponse['last_mile_options'] = [];

  for (const bus of plan.pmpmlOption.matches) {
    lastMileOptions.push({
      mode: `PMPML Bus ${bus.routeNumber}`,
      details: `Board at ${bus.boardingStopName} → drop at ${bus.dropStopName} (₹${bus.estimatedFareInr}), then walk ${bus.walkToDestinationKm} km (~${bus.walkToDestinationMin} min). ${bus.frequencyText}`,
      recommended: plan.modeRecommendation?.recommendedMode === 'bus' && bus.routeNumber === plan.pmpmlOption.matches[0]?.routeNumber,
    });
  }

  lastMileOptions.push({
    mode:
      lang === 'mr'
        ? 'रिक्षा (योग्य मीटर दर)'
        : lang === 'hi'
          ? 'ऑटो-रिक्शा (उचित मीटर)'
          : 'Auto-Rickshaw (Fair Meter)',
    details: `${plan.autoOption.breakdownText} (~${plan.autoOption.durationMin} min). ${plan.autoOption.nightRuleNote}`,
    recommended: plan.modeRecommendation?.recommendedMode === 'auto' || lastMileOptions.length === 0,
  });

  if (plan.modeRecommendation?.recommendedMode === 'walk') {
    lastMileOptions.unshift({
      mode: lang === 'mr' ? 'चालत जा (सर्वोत्तम)' : lang === 'hi' ? 'पैदल जाएं (सर्वोत्तम)' : 'Walk (Recommended)',
      details: `${plan.modeRecommendation.walkSummary} — ${plan.modeRecommendation.reason}`,
      recommended: true,
    });
  }

  const liveWarnings: string[] = [
    ...(m?.closedStationWarnings ?? []),
    ...(m?.liveExitWarnings.map((w) => `${w.station} ${w.exit ?? ''}: ${w.text}`.trim()) ?? []),
    ...(m?.alternateExitSuggestion ? [m.alternateExitSuggestion] : []),
    ...(plan.skipMetro && plan.skipMetroReason ? [plan.skipMetroReason] : []),
  ];

  return {
    spoken_summary: replyText,
    origin_station: {
      id: m?.boardingStation.id ?? 'hinjawadi-ph1',
      name: m?.boardingStation.name ?? plan.origin.label,
      status: 'OPEN',
      warning: m?.closedStationWarnings[0] ?? null,
    },
    destination_station: {
      id: m?.alightingStation.id ?? 'wakad-chowk',
      name: m?.alightingStation.name ?? plan.destination.name,
      recommended_exit: m
        ? `${m.recommendedExit.label} (${m.recommendedExit.side})`
        : 'Direct Road Access',
      lift_available: m ? m.recommendedExit.hasLift : true,
    },
    train_estimate: m ? m.headwayNote : 'Direct auto / bus recommended (under 2.5 km)',
    last_train_time: m?.lastTrainTime ?? '22:30',
    last_mile_options: lastMileOptions,
    fair_fare: {
      distance_km: plan.autoOption.distanceKm,
      estimated_inr: plan.autoOption.finalFareInr,
      base_fare_inr: plan.autoOption.baseFareInr,
      night_surcharge_inr: plan.autoOption.nightSurchargeInr,
      is_after_midnight: plan.autoOption.isNightWindow,
      rule_note: plan.autoOption.nightRuleNote,
    },
    live_warnings: liveWarnings,
    lift_guidance: m?.recommendedExit.hasLift
      ? `Lift available at ${m.recommendedExit.label} (${m.recommendedExit.side}).`
      : null,
    interchange_note: m?.interchangeNote ?? null,
  };
}

function isSynthesisValid(replyText: string, plan: DoorToDoorPlan): boolean {
  if (!replyText || replyText.trim().length < 40) return false;
  if (/check\s+signage|check\s+station\s+sign|refer\s+to\s+sign/i.test(replyText)) {
    return false;
  }
  if (plan.status !== 'ok') return true;
  if (!replyText.includes('₹')) return false;
  if (!plan.skipMetro && plan.metroLeg) {
    const exitLabel = plan.metroLeg.recommendedExit.label;
    if (exitLabel && !replyText.toLowerCase().includes(exitLabel.toLowerCase())) {
      return false;
    }
    const topBus = plan.pmpmlOption.matches[0];
    if (topBus && !replyText.toLowerCase().includes(topBus.routeNumber.toLowerCase())) {
      return false;
    }
  }
  return true;
}

export type PlanProgressStep = 'intent' | 'routing' | 'summary' | 'ready';

export async function handleChatPlan(params: {
  query: string;
  lang: SupportedLang;
  userCoords?: LatLng | null;
  destinationCoords?: LatLng | null;
  originText?: string;
  luggageCount?: number;
  extraHelp?: boolean;
  nightMode?: boolean;
  preference?: 'fastest' | 'fewest-transfers' | 'least-walking';
  clientKey?: string;
  activeAlerts: LiveReportRecord[];
  onStage?: (stage: { pct: number; step: PlanProgressStep }) => void;
}): Promise<{
  replyText: string;
  structuredPlan: DoorToDoorPlan | null;
  plan: TripPlanResponse;
}> {
  params.onStage?.({ pct: 10, step: 'intent' });
  const ai = getGeminiClient();
  const exitAlerts: LiveExitAlert[] = params.activeAlerts.map((a) => ({
    stationId: a.stationId,
    station: a.stationName,
    exit: a.exit,
    type: a.problemType,
    text: a.summary,
    minutesAgo: Math.max(1, Math.round((Date.now() - a.createdAtMs) / 60000)),
  }));

  const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
    Promise.race([
      promise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
      ),
    ]);

  // STEP 3A: Fast structured intent + destination extraction via gemini-3.5-flash-lite
  const fallbackParsed = extractDestinationFallback(params.query);
  let isTripIntent = fallbackParsed.isTripIntent;
  let destinationQuery = fallbackParsed.destinationQuery;
  let extractedOrigin = params.originText || fallbackParsed.originText;
  let extractedLuggage = params.luggageCount;

  if (process.env.GEMINI_API_KEY && !isModelOnCooldown('gemini-3.1-flash-lite')) {
    try {
      const extractorResp = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: `Extract transit intent from user query in Pune:\n"${params.query}"`,
          config: {
            systemInstruction:
              'Extract whether the user wants to travel/get directions to a Pune destination (isTripIntent=true even if they only typed a place name or "A to B"). If the query has "A to B" or "from A to B", set originText="A" and destinationQuery="B". Set isTripIntent=false ONLY for pure greetings or general Pune Metro/RTA rules questions with zero destination.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isTripIntent: { type: Type.BOOLEAN },
                destinationQuery: { type: Type.STRING },
                originText: { type: Type.STRING, nullable: true },
                luggageCount: { type: Type.NUMBER, nullable: true },
              },
              required: ['isTripIntent', 'destinationQuery'],
            },
          },
        }),
        4000,
        'handleChatPlan:extract'
      );
      const rawJson = (extractorResp.text ?? '').trim();
      if (rawJson) {
        const parsed = JSON.parse(rawJson) as {
          isTripIntent?: boolean;
          destinationQuery?: string;
          originText?: string | null;
          luggageCount?: number | null;
        };
        if (typeof parsed.isTripIntent === 'boolean') {
          isTripIntent = parsed.isTripIntent;
        }
        if (typeof parsed.destinationQuery === 'string' && parsed.destinationQuery.trim()) {
          destinationQuery = parsed.destinationQuery.trim();
        }
        if (!params.originText && typeof parsed.originText === 'string' && parsed.originText.trim()) {
          extractedOrigin = parsed.originText.trim();
        }
        if (
          params.luggageCount === undefined &&
          typeof parsed.luggageCount === 'number' &&
          Number.isFinite(parsed.luggageCount)
        ) {
          extractedLuggage = parsed.luggageCount;
        }
      }
    } catch (err) {
      recordModelCooldown('gemini-3.1-flash-lite', err, 'handleChatPlan:extract');
    }
  }

  // Non-trip general questions (no destination asked)
  if (!isTripIntent || !destinationQuery) {
    let generalReply = '';
    if (process.env.GEMINI_API_KEY) {
      for (const [modelName, level] of [
        ['gemini-4-hydrogen', ThinkingLevel.LOW],
        ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
      ] as const) {
        if (isModelOnCooldown(modelName)) continue;
        try {
          const resp = await withTimeout(
            ai.models.generateContent({
              model: modelName,
              contents: params.query,
              config: {
                systemInstruction: `You are Metro AI, GharTak's official all-Pune transit assistant covering Pune Metro Blue Line (Aqua), Purple Line, Pink Line, and all PMPML routes including Small & Big Ring Road. Always call yourself Metro AI (never Taku or Taco AI). Answer concisely in ${LANG_NAMES[params.lang]}.
Never invent station status or schedules. Verify facts:
- Pune RTA auto rule: ₹30 for first 1.5 km, ₹20/km after, +25% night surcharge ONLY 12:00 AM–5:00 AM.
- Metro trains across Blue Line (Aqua), Purple Line, and Pink Line run about every 5–8 min; last train ~22:30.
- Baner Gaon, Baner-Pashan Link Road, and Bhosalenagar-RBI on Pink Line remain closed; Shivajinagar Purple Line is open; Civil Court (District Court) connects all 3 lines.
If the user wants directions, invite them to share any Pune locality, shop, town, or station (like Kothrud, Swargate, Chakan, Viman Nagar, Phoenix Marketcity, or Balewadi Stadium).`,
                thinkingConfig: { thinkingLevel: level },
              },
            }),
            7000,
            `handleChatPlan:general:${modelName}`
          );
          generalReply = (resp.text ?? '').trim();
          if (generalReply) break;
        } catch (err) {
          recordModelCooldown(modelName, err, 'handleChatPlan:general');
        }
      }
    }
    if (!generalReply) {
      generalReply =
        params.lang === 'mr'
          ? 'मी घरतक सहाय्यक आहे. पुण्यातील कोणतेही ठिकाण लिहा (उदा. शनिवार वाडा, एफसी रोड, बालेवाडी स्टेडियम) आणि मी तुम्हाला संपूर्ण मार्ग सांगतो.'
          : params.lang === 'hi'
            ? 'मैं घरतक सहायक हूँ। पुणे का कोई भी स्थान लिखें (जैसे शनिवार वाडा, एफसी रोड, बालेवाड़ी स्टेडियम) और मैं आपको पूरा रास्ता बताता हूँ।'
            : 'I can plan your full Metro + PMPML Bus + Fair Auto route to anywhere in Pune. Ask me how to reach any landmark, college, mall, or area!';
    }
    const neutralPlan = await planTrip({
      query: 'Hinjawadi Phase I to Wakad Chowk',
      lang: params.lang,
      extraHelp: Boolean(params.extraHelp),
      nightMode: Boolean(params.nightMode),
      activeAlerts: params.activeAlerts,
    });
    return {
      replyText: generalReply,
      structuredPlan: null,
      plan: { ...neutralPlan, spoken_summary: generalReply },
    };
  }

  params.onStage?.({ pct: 34, step: 'routing' });

  // STEP 3B: Unconditional deterministic server-side Door-to-Door routing (ZERO hallucination)
  const structuredPlan = await planDoorToDoorTrip({
    destinationQuery,
    destinationCoords: params.destinationCoords,
    originText: extractedOrigin,
    userCoords: params.userCoords,
    luggageCount: extractedLuggage,
    preference: params.preference,
    extraHelp: Boolean(params.extraHelp),
    clientKey: params.clientKey,
    activeAlerts: exitAlerts,
  });

  params.onStage?.({ pct: 68, step: 'summary' });

  // Strip heavy polyline coordinates before sending JSON to Gemini
  const compactPlan = {
    ...structuredPlan,
    autoOption: { ...structuredPlan.autoOption, routeGeometry: undefined },
    firstMile: structuredPlan.firstMile
      ? {
          ...structuredPlan.firstMile,
          routeGeometry: undefined,
          walkGeometry: undefined,
          buses: structuredPlan.firstMile.buses.map((b) => ({
            ...b,
            walkGeometry: undefined,
            boardingWalkGeometry: undefined,
            busRouteGeometry: undefined,
          })),
        }
      : undefined,
    pmpmlOption: {
      ...structuredPlan.pmpmlOption,
      matches: structuredPlan.pmpmlOption.matches.map((m) => ({
        ...m,
        walkGeometry: undefined,
        boardingWalkGeometry: undefined,
        busRouteGeometry: undefined,
      })),
    },
    journeys: structuredPlan.journeys?.map((j) => ({
      ...j,
      legs: j.legs.map((leg) => ({ ...leg, geometry: undefined })),
    })),
  };

  const synthesisInstruction = `You are GharTak, Pune's multimodal Metro + PMPML + Auto transit assistant.
Reply strictly in ${LANG_NAMES[params.lang]} (${params.lang}).
Using ONLY the verified JSON provided, give the rider ONE COMPLETE, ACTIONABLE answer in a single turn with clear sections:
1. **Start & Nearest Open Metro**: Starting location, nearest OPEN Metro station, km/walk/all PMPML first-mile buses (with ₹ stage fare) or auto estimate (and closed-station redirect warning if present).
2. **Metro Ride**: Exact line(s) — Blue Line (Aqua), Purple Line, and/or Pink Line — boarding → alighting station, stops, ride min, metro fare ₹, next estimated trains & last train (plus District Court ~0.15 km footbridge & UP for Pink Line / DOWN for Purple or Blue Line (Aqua) + separate ticket notice if requiresInterchange=true).
3. **Exact Exit Side**: State the EXACT recommendedExit.label and recommendedExit.side (+ lift availability & any live 30-min alerts). NEVER tell the user to "check signage".
4. **Option A — ALL PMPML Buses**: List EVERY matching bus routeNumber in pmpmlOption.matches (never drop routes to just 1–2!), boardingStopName, dropStopName, exact ₹ stage fare, and walkToDestinationKm + walkToDestinationMin.
5. **Option B — Auto-Rickshaw Fair Fare**: State the EXACT road distanceKm and itemized ₹30 (first 1.5 km) + ₹20/km math + finalFareInr + nightRuleNote + combined end-to-end totals if present.
6. **Smart Choice (Walk vs Bus vs Auto)**: Use modeRecommendation to clearly compare whether paying ₹${structuredPlan.autoOption.finalFareInr} for an auto vs waiting for a PMPML bus vs walking (${structuredPlan.autoOption.distanceKm} km) makes the most sense right now.
If skipMetro=true, format cleanly as Direct Trip + ALL PMPML Buses + Auto Fair Fare + Smart Choice.
If status="needs_origin", "destination_not_found", or "needs_clarification", clearly state the errorMessage so the rider knows what to adjust.
STRICT RULE: Never invent numbers, bus routes, stops, exits, or fares. Never ask unnecessary follow-up questions when status="ok".`;

  let replyText = '';
  if (process.env.GEMINI_API_KEY) {
    for (const [modelName, level] of [
      ['gemini-4-hydrogen', ThinkingLevel.LOW],
      ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
    ] as const) {
      if (isModelOnCooldown(modelName)) continue;
      try {
        const final = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: `Rider asked: "${params.query}"\n\nVerified door-to-door transit JSON:\n${JSON.stringify(compactPlan)}`,
            config: {
              systemInstruction: synthesisInstruction,
              thinkingConfig: { thinkingLevel: level },
            },
          }),
          10000,
          `handleChatPlan:synthesis:${modelName}`
        );
        const candidate = (final.text ?? '').trim();
        if (candidate) {
          replyText = candidate;
          break;
        }
      } catch (err) {
        recordModelCooldown(modelName, err, 'handleChatPlan:synthesis');
      }
    }
  }

  // STEP 3C: Validate synthesis covers exit, bus number (if available), auto ₹ math, and never says "check signage"
  if (!isSynthesisValid(replyText, structuredPlan)) {
    replyText = buildDeterministicDoorToDoorReply(structuredPlan, params.lang);
  }

  const plan = doorToDoorToTripPlan(structuredPlan, replyText, params.lang);
  params.onStage?.({ pct: 95, step: 'ready' });
  return { replyText, structuredPlan, plan };
}


