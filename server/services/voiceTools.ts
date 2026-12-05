import { FunctionDeclaration, Type } from '@google/genai';
import {
  getAllLine3Stations,
  getStationById,
  stationLookup,
  haversineKm,
  LiveReportRecord,
  ProblemType,
} from '../tools';
import { geocodePune, reverseGeocodePune } from './geo';
import { findPmpmlBuses, getLiveAlerts, type Lang as TransitLang } from './transitEngine';
import { planDoorToDoorTrip, type DoorToDoorPlan, type LatLng, type LiveExitAlert } from './doorToDoorEngine';
import { getLiveMetroTrains } from './liveTrains';
import { getLivePmpmlBuses } from './pmpmlLive';
import { doorToDoorToTripPlan, buildDeterministicDoorToDoorReply, type AssistantAction, type SupportedLang, type TripPlanResponse } from '../gemini';

export interface VoiceToolContext {
  lang: SupportedLang;
  userCoords: LatLng | null;
  originText?: string;
  streetLabel?: string;
  selectedStationId?: string;
  activeAlerts: LiveReportRecord[];
}

export interface VoiceToolExecutionResult {
  toolResult: Record<string, unknown>;
  actions: AssistantAction[];
  planPayload?: {
    plan: TripPlanResponse;
    structuredPlan: DoorToDoorPlan;
    replyText: string;
  };
}

export const VOICE_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'navigate_screen',
    description:
      'Navigate the GharTak app immediately to any screen (home, map, trips, helpers, plan, guide, report, complaint, desk, team), optionally focusing a station or opening camera mode.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        screen: {
          type: Type.STRING,
          description:
            'Target screen: home | map | trips | helpers | plan | guide | report | complaint | desk | team',
        },
        mapFilter: {
          type: Type.STRING,
          description: 'Optional map filter when opening map: all | autos | bus | lifts',
        },
        stationId: {
          type: Type.STRING,
          description: 'Optional station ID to focus on the map or prefill',
        },
        cameraMode: {
          type: Type.STRING,
          description: 'Optional camera mode when opening guide: sign | ticket | notice',
        },
      },
      required: ['screen'],
    },
  },
  {
    name: 'get_my_location_and_pmpml',
    description:
      'Reads the rider live GPS coordinates, street/locality name in Pune, nearest open Metro station, next live train ETAs, and PMPML feeder buses connected to that station.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includePmpml: {
          type: Type.BOOLEAN,
          description: 'Whether to include PMPML feeder bus routes for the nearest station',
        },
      },
    },
  },
  {
    name: 'lookup_pmpml_bus',
    description:
      'Look up ALL verified PMPML city and metro-feeder buses (all matching bus route numbers, never just 1-2) plus live approaching bus positions by bus number, Metro station, or destination locality.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        busNumber: { type: Type.STRING, description: 'PMPML route number like H1-F1, W1-F1, MS-53, 100' },
        stationQuery: { type: Type.STRING, description: 'Metro station name or ID' },
        destinationQuery: { type: Type.STRING, description: 'Destination locality in Pune' },
        openMap: { type: Type.BOOLEAN, description: 'Open Live Map filtered to Bus stops' },
      },
    },
  },
  {
    name: 'plan_door_to_door_trip',
    description:
      'ALWAYS call this immediately whenever the rider mentions ANY Pune destination, landmark, mall, college, office, station, or area they want to travel to. Computes a complete verified door-to-door Pune trip (nearest open Metro, interchange at District Court, recommended exit with lift info, ALL matching PMPML bus numbers, Pune RTA auto fare, and smart Walk vs Bus vs Auto recommendation) and opens it on screen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        destination: { type: Type.STRING, description: 'Destination landmark, mall, college, station, or area in Pune' },
        origin: { type: Type.STRING, description: 'Optional origin station or area (defaults to live GPS or rider-selected origin)' },
      },
      required: ['destination'],
    },
  },
  {
    name: 'get_live_trains_and_alerts',
    description:
      'Get real-time GTFS-RT or timetable-projected live Metro train positions/ETAs and active 30-minute rider exit alerts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        stationQuery: { type: Type.STRING, description: 'Optional station name or ID' },
        lineId: { type: Type.STRING, description: 'Optional line filter: pink | purple | aqua' },
      },
    },
  },
  {
    name: 'focus_map_or_street',
    description:
      'Open the Live Map and center on any Pune Metro station or Pune street/neighborhood, optionally applying Satellite view or Autos/Bus/Lifts filter.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        stationOrStreet: { type: Type.STRING, description: 'Station name or Pune street/locality' },
        mapFilter: { type: Type.STRING, description: 'all | autos | bus | lifts' },
        satellite: { type: Type.BOOLEAN, description: 'Set true for satellite map view' },
      },
      required: ['stationOrStreet'],
    },
  },
  {
    name: 'prefill_or_submit_report',
    description:
      'Navigate to the Report screen prefilled for a station exit problem (NO_AUTOS, LIFT_BROKEN, BUS_LATE, OVERCHARGING, DARK_EXIT, WATER_LOGGING, CROWDED, SIGN_UNCLEAR, OTHER).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        stationQuery: { type: Type.STRING, description: 'Station name or ID' },
        exit: { type: Type.STRING, description: 'Exit or Gate label' },
        problemType: { type: Type.STRING, description: 'Issue category code' },
        note: { type: Type.STRING, description: 'Short rider description' },
        autoSubmit: { type: Type.BOOLEAN, description: 'Submit immediately if user asked to file right now' },
      },
      required: ['problemType'],
    },
  },
  {
    name: 'toggle_rider_mode',
    description: 'Switch app language (en/mr/hi).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lang: { type: Type.STRING, description: 'en | mr | hi' },
      },
    },
  },
  {
    name: 'end_active_trip',
    description:
      'End and clear the rider active planned trip when the rider says they have arrived, wants to end the trip, or cancels navigation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: 'Optional brief reason such as arrived or cancelled' },
      },
    },
  },
];

const VALID_SCREENS = new Set([
  'home',
  'map',
  'trips',
  'helpers',
  'plan',
  'guide',
  'report',
  'complaint',
  'desk',
  'team',
]);

const VALID_PROBLEMS = new Set<ProblemType>([
  'NO_AUTOS',
  'LIFT_BROKEN',
  'BUS_LATE',
  'OVERCHARGING',
  'DARK_EXIT',
  'WATER_LOGGING',
  'CROWDED',
  'SIGN_UNCLEAR',
  'OTHER',
]);

export async function executeVoiceToolCall(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: VoiceToolContext
): Promise<VoiceToolExecutionResult> {
  const args = rawArgs ?? {};
  const actions: AssistantAction[] = [];

  if (name === 'navigate_screen') {
    const rawScreen = String(args.screen ?? 'home').trim().toLowerCase();
    const screen = (VALID_SCREENS.has(rawScreen) ? rawScreen : 'home') as NonNullable<AssistantAction['view']>;
    const stationQuery = typeof args.stationId === 'string' ? args.stationId : '';
    const resolvedStation = stationQuery
      ? getStationById(stationQuery) ?? stationLookup(stationQuery).station
      : null;

    if (screen === 'guide') {
      const cm = args.cameraMode === 'ticket' || args.cameraMode === 'notice' ? args.cameraMode : 'sign';
      actions.push({ type: 'OPEN_CAMERA', cameraMode: cm });
    } else if (screen === 'complaint') {
      actions.push({ type: 'OPEN_COMPLAINT', stationId: resolvedStation?.id });
    } else {
      actions.push({ type: 'NAVIGATE', view: screen });
    }

    if (resolvedStation) {
      actions.push({ type: 'FOCUS_STATION', stationId: resolvedStation.id, setAsTarget: true });
    }
    if (screen === 'map' && typeof args.mapFilter === 'string') {
      const f = args.mapFilter;
      if (f === 'all' || f === 'autos' || f === 'bus' || f === 'lifts') {
        actions.push({ type: 'FILTER_MAP', mapFilter: f });
      }
    }

    return {
      toolResult: {
        ok: true,
        navigatedTo: screen,
        station: resolvedStation?.name.en ?? null,
      },
      actions,
    };
  }

  if (name === 'get_my_location_and_pmpml') {
    const fallbackStation = getStationById(ctx.selectedStationId || 'hinjawadi-ph1') ?? getAllLine3Stations()[0];
    const point = ctx.userCoords ?? { lat: fallbackStation.lat, lng: fallbackStation.lng };
    const isLiveGps = Boolean(ctx.userCoords);

    const openStations = getAllLine3Stations().filter((s) => s.status === 'OPEN');
    let nearest = fallbackStation;
    let nearestKm = Number.POSITIVE_INFINITY;
    for (const st of openStations) {
      const d = haversineKm(point.lat, point.lng, st.lat, st.lng);
      if (d < nearestKm) {
        nearestKm = d;
        nearest = st;
      }
    }

    const rev = await reverseGeocodePune(point);
    const busRes = findPmpmlBuses({ stationId: nearest.id, lang: ctx.lang as TransitLang });
    const [trains, liveBusesFeed] = await Promise.all([
      getLiveMetroTrains({ lineId: 'pink' }),
      getLivePmpmlBuses({ center: point, limit: 15 }),
    ]);
    const approaching = trains.trains
      .filter((t) => t.nextStationId === nearest.id || t.fromStationId === nearest.id)
      .slice(0, 4);

    const activeStationAlerts = getLiveAlerts({ stationId: nearest.id, lang: ctx.lang as TransitLang }, ctx.activeAlerts);

    return {
      toolResult: {
        gpsActive: isLiveGps,
        coordinates: point,
        streetLabel: ctx.streetLabel || rev.streetLabel,
        areaLabel: rev.areaLabel,
        nearestOpenStation: {
          id: nearest.id,
          name: nearest.name.en,
          distanceKm: Math.round(nearestKm * 100) / 100,
          exits: nearest.exits,
          lifts: nearest.lifts,
          lastTrainTowardsDistrictCourt: nearest.lastTrainTowardsDistrictCourt,
          lastTrainTowardsMaan: nearest.lastTrainTowardsMaan,
        },
        approachingTrains: approaching.map((t) => ({
          direction: t.directionLabel,
          etaMinutes: t.etaMinutes,
          source: t.source,
        })),
        allPmpmlBusNumbersAtStation: busRes.ok
          ? busRes.data.matches.map((b) => b.routeNumber)
          : [],
        pmpmlBuses: busRes.ok
          ? busRes.data.matches.map((b) => ({
              routeNumber: b.routeNumber,
              displayName: b.displayName,
              boardingPoint: b.boardingPoint,
              frequency: b.frequency,
            }))
          : [],
        liveApproachingPmpmlBuses: liveBusesFeed.buses.slice(0, 10).map((b) => ({
          routeNumber: b.routeNumber,
          headsign: b.headsign,
          nextStopName: b.nextStopName,
          etaNextStopMin: Math.max(1, Math.round(b.etaNextStopSec / 60)),
          distanceKm: Math.round(haversineKm(point.lat, point.lng, b.lat, b.lng) * 10) / 10,
          source: b.source,
        })),
        activeAlerts: activeStationAlerts.map((a) => `${a.exit}: ${a.summary}`),
      },
      actions: [{ type: 'FOCUS_STATION', stationId: nearest.id }],
    };
  }

  if (name === 'lookup_pmpml_bus') {
    const busNumber = typeof args.busNumber === 'string' ? args.busNumber.trim() : null;
    const stationQuery = typeof args.stationQuery === 'string' ? args.stationQuery.trim() : '';
    const destinationQuery = typeof args.destinationQuery === 'string' ? args.destinationQuery.trim() : null;
    const lookup = stationQuery ? stationLookup(stationQuery).station : null;
    const res = findPmpmlBuses({
      busNumber,
      stationId: lookup?.id ?? null,
      destinationText: destinationQuery,
      lang: ctx.lang as TransitLang,
    });
    const liveFeed = await getLivePmpmlBuses({
      center: ctx.userCoords ?? (lookup ? { lat: lookup.lat, lng: lookup.lng } : null),
      routeNumber: busNumber,
      limit: 20,
    });

    if (args.openMap) {
      actions.push({ type: 'NAVIGATE', view: 'map' });
      actions.push({ type: 'FILTER_MAP', mapFilter: 'live-buses' as AssistantAction['mapFilter'] });
      if (lookup) actions.push({ type: 'FOCUS_STATION', stationId: lookup.id, setAsTarget: true });
    }

    return {
      toolResult: res.ok
        ? {
            found: true,
            totalMatchingRoutes: res.data.matches.length,
            allBusNumbers: res.data.matches.map((r) => r.routeNumber),
            routes: res.data.matches.map((r) => ({
              routeNumber: r.routeNumber,
              displayName: r.displayName,
              boardingPoint: r.boardingPoint,
              frequency: r.frequency,
              window: `${r.operatingWindow.first}–${r.operatingWindow.last}`,
              connectedStations: r.connectedStationIds,
            })),
            liveVehiclesNearby: liveFeed.buses.slice(0, 12).map((b) => ({
              routeNumber: b.routeNumber,
              nextStopName: b.nextStopName,
              etaMin: Math.max(1, Math.round(b.etaNextStopSec / 60)),
              headsign: b.headsign,
            })),
          }
        : {
            found: false,
            error: res.error,
            liveVehiclesNearby: liveFeed.buses.slice(0, 12).map((b) => ({
              routeNumber: b.routeNumber,
              nextStopName: b.nextStopName,
              etaMin: Math.max(1, Math.round(b.etaNextStopSec / 60)),
            })),
          },
      actions,
    };
  }

  if (name === 'plan_door_to_door_trip') {
    const destination = String(args.destination ?? '').trim() || 'Wakad Chowk';
    const origin =
      typeof args.origin === 'string' && args.origin.trim()
        ? args.origin.trim()
        : ctx.originText?.trim() || undefined;
    const exitAlerts: LiveExitAlert[] = ctx.activeAlerts.map((a) => ({
      stationId: a.stationId,
      station: a.stationName,
      exit: a.exit,
      type: a.problemType,
      text: a.summary,
      minutesAgo: Math.max(1, Math.round((Date.now() - a.createdAtMs) / 60000)),
    }));

    const structuredPlan = await planDoorToDoorTrip({
      destinationQuery: destination,
      originText: origin,
      userCoords: ctx.userCoords,
      activeAlerts: exitAlerts,
    });
    const replyText = buildDeterministicDoorToDoorReply(structuredPlan, ctx.lang);
    const plan = doorToDoorToTripPlan(structuredPlan, replyText, ctx.lang);

    const needsClarification = structuredPlan.status !== 'ok';
    if (!needsClarification) {
      actions.push({
        type: 'PLAN_ROUTE',
        from: origin,
        to: destination,
        stationId: structuredPlan.metroLeg?.alightingStation.id,
      });
      if (structuredPlan.metroLeg?.alightingStation.id) {
        actions.push({
          type: 'FOCUS_STATION',
          stationId: structuredPlan.metroLeg.alightingStation.id,
          setAsTarget: true,
        });
      }
    }

    return {
      toolResult: {
        status: structuredPlan.status,
        needsClarification,
        clarificationPrompt: needsClarification ? structuredPlan.errorMessage : null,
        origin: structuredPlan.origin.label,
        destination: structuredPlan.destination.name,
        boardingStation: structuredPlan.metroLeg?.boardingStation.name ?? null,
        alightingStation: structuredPlan.metroLeg?.alightingStation.name ?? null,
        recommendedExit: structuredPlan.metroLeg?.recommendedExit.label ?? null,
        autoFareInr: structuredPlan.autoOption.finalFareInr,
        autoDistanceKm: structuredPlan.autoOption.distanceKm,
        allPmpmlBusNumbers: structuredPlan.pmpmlOption.matches.map((m) => m.routeNumber),
        pmpmlMatches: structuredPlan.pmpmlOption.matches.map((m) => ({
          routeNumber: m.routeNumber,
          dropStop: m.dropStopName,
          fareInr: m.estimatedFareInr,
          walkAfterDropKm: m.walkToDestinationKm,
        })),
        modeRecommendation: structuredPlan.modeRecommendation ?? null,
        summary: replyText,
      },
      actions,
      planPayload: needsClarification ? undefined : { plan, structuredPlan, replyText },
    };
  }

  if (name === 'get_live_trains_and_alerts') {
    const rawLine = typeof args.lineId === 'string' ? args.lineId.toLowerCase() : null;
    const lineId = rawLine === 'pink' || rawLine === 'purple' || rawLine === 'aqua' ? rawLine : null;
    const st = typeof args.stationQuery === 'string' ? stationLookup(args.stationQuery).station : null;
    const center = st ? { lat: st.lat, lng: st.lng } : ctx.userCoords;
    const [trainsFeed, liveBusesFeed] = await Promise.all([
      getLiveMetroTrains({ lineId }),
      getLivePmpmlBuses({ center, limit: 15 }),
    ]);
    const alerts = getLiveAlerts({ stationId: st?.id ?? null, lang: ctx.lang as TransitLang }, ctx.activeAlerts);

    return {
      toolResult: {
        source: trainsFeed.source,
        serviceActive: trainsFeed.serviceActive,
        activeTrainsCount: trainsFeed.trains.length,
        sampleTrains: trainsFeed.trains.slice(0, 8).map((t) => ({
          lineId: t.lineId,
          direction: t.directionLabel,
          nextStation: t.nextStationName,
          etaMinutes: t.etaMinutes,
          status: t.status,
        })),
        livePmpmlBusesNearby: liveBusesFeed.buses.slice(0, 10).map((b) => ({
          routeNumber: b.routeNumber,
          nextStopName: b.nextStopName,
          etaMin: Math.max(1, Math.round(b.etaNextStopSec / 60)),
        })),
        alertsCount: alerts.length,
        alerts: alerts.slice(0, 8),
      },
      actions: st ? [{ type: 'FOCUS_STATION', stationId: st.id }] : [],
    };
  }

  if (name === 'focus_map_or_street') {
    const query = String(args.stationOrStreet ?? '').trim();
    const matchedStation = stationLookup(query).station;
    actions.push({ type: 'NAVIGATE', view: 'map' });

    if (typeof args.mapFilter === 'string') {
      const f = args.mapFilter;
      if (f === 'all' || f === 'autos' || f === 'bus' || f === 'lifts') {
        actions.push({ type: 'FILTER_MAP', mapFilter: f });
      }
    }
    if (args.satellite === true) {
      actions.push({ type: 'SET_MAP_VIEW', mapType: 'satellite', closeView: true });
    }

    if (matchedStation) {
      actions.push({ type: 'FOCUS_STATION', stationId: matchedStation.id, setAsTarget: true });
      return {
        toolResult: {
          focusedStation: matchedStation.name.en,
          status: matchedStation.status,
          exits: matchedStation.exits,
        },
        actions,
      };
    }

    const geo = await geocodePune(query);
    if (geo) {
      actions.push({
        type: 'SET_MAP_VIEW',
        closeView: true,
        lat: geo.lat,
        lng: geo.lng,
        streetLabel: geo.label,
      });
      return {
        toolResult: {
          focusedStreet: geo.label,
          lat: geo.lat,
          lng: geo.lng,
          source: geo.source,
        },
        actions,
      };
    }

    return {
      toolResult: { found: false, query },
      actions,
    };
  }

  if (name === 'prefill_or_submit_report') {
    const rawType = String(args.problemType ?? 'NO_AUTOS').toUpperCase() as ProblemType;
    const problemType = VALID_PROBLEMS.has(rawType) ? rawType : 'NO_AUTOS';
    const station =
      typeof args.stationQuery === 'string' && args.stationQuery.trim()
        ? stationLookup(args.stationQuery).station
        : getStationById(ctx.selectedStationId || 'hinjawadi-ph1');

    actions.push({
      type: 'PREFILL_REPORT',
      stationId: station?.id,
      exit: typeof args.exit === 'string' ? args.exit : station?.exits[0],
      problemType,
      note: typeof args.note === 'string' ? args.note : undefined,
      autoSubmit: Boolean(args.autoSubmit),
    });

    return {
      toolResult: {
        openedReport: true,
        station: station?.name.en ?? 'Hinjawadi Phase I',
        problemType,
        autoSubmit: Boolean(args.autoSubmit),
      },
      actions,
    };
  }

  if (name === 'toggle_rider_mode') {
    const action: AssistantAction = { type: 'TOGGLE_MODE' };
    if (args.lang === 'en' || args.lang === 'mr' || args.lang === 'hi') action.lang = args.lang;
    actions.push(action);

    return {
      toolResult: {
        updated: true,
        lang: args.lang,
      },
      actions,
    };
  }

  if (name === 'end_active_trip') {
    actions.push({ type: 'END_TRIP' });
    return {
      toolResult: {
        ended: true,
        reason: typeof args.reason === 'string' ? args.reason : 'ended_by_rider',
      },
      actions,
    };
  }

  return {
    toolResult: { error: `Unknown tool ${name}` },
    actions: [],
  };
}
