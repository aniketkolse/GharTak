import React, { useState } from 'react';
import {
  ArrowLeft,
  Volume2,
  BusFront,
  CarFront,
  Footprints,
  AlertTriangle,
  Map as MapIcon,
  ArrowRight,
  TrainFront,
  Star,
  Users,
  X,
  DoorOpen,
  ArrowLeftRight,
  ArrowUp,
  ArrowDown,
  Layers,
  Flag,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { speakWithGeminiOrBrowser } from '../lib/audio';
import { formatDistance } from '../lib/distance';

type LastMileChoice = 'walk' | 'bus' | 'auto';

function getCorridorAccent(lineId: string | undefined) {
  if (lineId === 'aqua') {
    return {
      bgSoft: 'bg-[var(--aqua-line-soft)]',
      text: 'text-[var(--aqua-line)]',
      solid: 'bg-[var(--aqua-line)]',
      border: 'border-[var(--aqua-line)]/30',
    };
  }
  if (lineId === 'purple') {
    return {
      bgSoft: 'bg-[var(--violet-soft)]',
      text: 'text-[var(--violet)]',
      solid: 'bg-[var(--violet)]',
      border: 'border-[var(--violet)]/30',
    };
  }
  return {
    bgSoft: 'bg-[var(--pink-soft)]',
    text: 'text-[var(--pink)]',
    solid: 'bg-[var(--pink)]',
    border: 'border-[var(--pink)]/30',
  };
}

export const TripPlanResult: React.FC = () => {
  const {
    lang,
    t,
    user,
    navigate,
    latestTripResult,
    setLatestTripResult,
    addSavedTripToList,
    saveRoute,
    setSelectedStationId,
    liveReports,
    showToast,
  } = useApp();

  const [selectedChoice, setSelectedChoice] = useState<LastMileChoice>(
    latestTripResult?.preferredLastMile ||
      latestTripResult?.structuredPlan?.modeRecommendation?.recommendedMode ||
      'auto'
  );
  const [speaking, setSpeaking] = useState(false);
  const [savedAsTrip, setSavedAsTrip] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (!latestTripResult || !latestTripResult.plan) {
    return (
      <div className="h-full min-h-0 px-4 py-6 gt-page flex flex-col items-center justify-center text-center gap-4">
        <p className="text-base font-extrabold text-[var(--ink)]">
          No trip planned yet.
        </p>
        <button
          type="button"
          onClick={() => navigate('/plan')}
          className="gt-btn gt-btn-pink px-6 text-sm"
        >
          {t.planSubmitBtn}
        </button>
      </div>
    );
  }

  const { plan, structuredPlan, replyText, query } = latestTripResult;
  const metro = structuredPlan?.metroLeg ?? null;
  const firstMile = structuredPlan?.firstMile ?? null;
  const firstMileBuses = firstMile?.buses ?? [];
  const allPmpmlMatches = structuredPlan?.pmpmlOption?.matches ?? [];
  const allPmpmlBusNumbers = Array.from(new Set(allPmpmlMatches.map((b) => b.routeNumber)));
  const topBus = allPmpmlMatches[0] ?? null;
  const autoOpt = structuredPlan?.autoOption ?? null;
  const combinedFares = structuredPlan?.combinedFares ?? null;
  const modeRec = structuredPlan?.modeRecommendation ?? null;

  const isClosedRedirect = Boolean(
    plan.origin_station.warning ||
      (metro && metro.closedStationWarnings.length > 0)
  );

  const fareInr = autoOpt?.finalFareInr ?? plan.fair_fare.estimated_inr;
  const roadKm = autoOpt?.distanceKm ?? plan.fair_fare.distance_km;
  const alightingId = metro?.alightingStation?.id || plan.destination_station.id;
  const stationAlertCount = liveReports.filter((r) => r.stationId === alightingId).length;

  const linesUsed = metro?.linesUsed?.length ? metro.linesUsed : ['pink'];
  const primaryLineId = linesUsed[0];
  const primaryAccent = getCorridorAccent(primaryLineId);
  const corridorLabels = linesUsed.map((line) =>
    line === 'aqua' ? t.mapAquaLine : line === 'purple' ? t.mapPurpleLine : t.mapPinkLine
  );

  const hasLineSwitch =
    linesUsed.length > 1 || Boolean(metro?.interchangeNote || plan.interchange_note);

  const totalMinutes = structuredPlan?.skipMetro
    ? Math.max(4, autoOpt?.durationMin ?? Math.round(roadKm * 3.5))
    : (metro?.estimatedRideMin ?? 12) +
      (firstMile?.walkMin ?? 5) +
      (selectedChoice === 'walk'
        ? Math.max(3, Math.round(roadKm * 12))
        : selectedChoice === 'bus' && topBus
          ? Math.max(5, Math.round(topBus.busDistanceKm * 3 + topBus.walkToDestinationMin))
          : autoOpt?.durationMin ?? 6);

  const totalDistanceKm =
    (firstMile?.distanceKm ?? 0) +
    (metro ? Math.max(1.2, (metro.stopsCount || 1) * 1.15) : 0) +
    roadKm;

  const estimatedTotalFare = combinedFares
    ? selectedChoice === 'bus'
      ? `₹${combinedFares.busTotalInr}`
      : selectedChoice === 'walk'
        ? `₹${metro?.estimatedMetroFareInr ?? 20}`
        : `₹${combinedFares.autoTotalInr}`
    : `₹${(metro?.estimatedMetroFareInr ?? 0) + (selectedChoice === 'auto' ? fareInr : 0)}`;

  const handleSpeak = async () => {
    if (speaking) return;
    setSpeaking(true);
    try {
      await speakWithGeminiOrBrowser({
        text: replyText || plan.spoken_summary,
        lang,
      });
    } finally {
      setSpeaking(false);
    }
  };

  const handleToggleSave = () => {
    if (!savedAsTrip) {
      const tripLabel = structuredPlan?.destination?.name || plan.destination_station.name;
      addSavedTripToList({
        id: `trip-${Date.now()}`,
        label: tripLabel,
        query,
        originStationId: plan.origin_station.id,
        originName: structuredPlan?.origin?.label || plan.origin_station.name,
        destinationStationId: plan.destination_station.id,
        destinationName: structuredPlan?.destination?.name || plan.destination_station.name,
        recommendedExit: plan.destination_station.recommended_exit,
        busHint: topBus ? `Bus ${topBus.routeNumber}` : undefined,
        autoFareInr: fareInr,
        savedAtMs: Date.now(),
      });
      if (user && user.emailVerified) {
        void saveRoute({
          label: tripLabel,
          query,
          originStationId: plan.origin_station.id,
          destinationStationId: plan.destination_station.id,
        }).catch(() => {});
      }
      setSavedAsTrip(true);
      showToast(t.savedDailyTripLabel);
    } else {
      setSavedAsTrip(false);
    }
  };

  const handleStartTrip = () => {
    setLatestTripResult({
      ...latestTripResult,
      preferredLastMile: selectedChoice,
    });
    navigate('/trip/arrived');
  };

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Crisp Executive Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/plan')}
            aria-label="Edit trip"
            className="gt-icon-btn"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[15px] font-extrabold text-[var(--ink)] leading-tight truncate m-0">
              {t.d2dHeading}
            </h1>
            <div className="text-xs font-semibold text-[var(--muted)] truncate">
              {structuredPlan?.origin?.label || plan.origin_station.name} →{' '}
              {structuredPlan?.destination?.name || plan.destination_station.name}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSelectedStationId(alightingId);
              navigate('/map');
            }}
            aria-label={t.d2dViewOnMapBtn}
            className="gt-icon-btn"
          >
            <MapIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleSpeak()}
            aria-label={t.speakAloudBtn}
            className="gt-icon-btn !bg-[var(--pink)] !text-[var(--white)] !border-[var(--pink)]"
          >
            <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse' : ''}`} />
          </button>
        </div>
      </header>

      {/* Scrollable Symmetrical Luxury Journey Report */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3.5 flex flex-col gap-3.5">
        {/* Closed Station Warning Banner */}
        {isClosedRedirect && (
          <div className="rounded-[16px] bg-[var(--yellow-soft)] text-[var(--ink)] border border-[var(--orange)] px-3.5 py-2.5 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--orange-ink)] shrink-0" />
            <div className="text-xs font-extrabold leading-snug">
              {metro?.closedStationWarnings[0] || plan.origin_station.warning}
            </div>
          </div>
        )}

        {/* Executive Symmetric 4-Cell KPI Summary Card */}
        <section
          aria-label="Trip summary metrics"
          className="rounded-[20px] bg-[var(--navy)] text-[var(--white)] overflow-hidden shadow-[var(--shadow-md)] border border-[var(--navy-line)]"
        >
          <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 border-b border-[var(--white)]/10">
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--yellow)]">
                {corridorLabels.join(' · ')}
              </div>
              <div className="text-sm font-extrabold text-[var(--white)] truncate mt-0.5">
                {structuredPlan?.origin?.label || plan.origin_station.name} →{' '}
                {structuredPlan?.destination?.name || plan.destination_station.name}
              </div>
            </div>
            {replyText && (
              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                className="px-2.5 py-1 rounded-full bg-[var(--white)]/12 text-[11px] font-bold text-[var(--white)] hover:bg-[var(--white)]/20 shrink-0"
              >
                Full guide
              </button>
            )}
          </div>

          {/* 4 Symmetric Tabular KPI Cells */}
          <div className="grid grid-cols-4 divide-x divide-[var(--white)]/12">
            <div className="px-2 py-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--navy-muted)]">
                Time
              </div>
              <div className="text-[15px] font-extrabold text-[var(--white)] gt-num mt-0.5 leading-tight">
                ~{totalMinutes}m
              </div>
            </div>

            <div className="px-2 py-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--navy-muted)]">
                Est. Fare
              </div>
              <div className="text-[15px] font-extrabold text-[var(--yellow)] gt-num mt-0.5 leading-tight">
                {estimatedTotalFare}
              </div>
            </div>

            <div className="px-2 py-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--navy-muted)]">
                Distance
              </div>
              <div className="text-[15px] font-extrabold text-[var(--white)] gt-num mt-0.5 leading-tight">
                {formatDistance(totalDistanceKm, { lang, compact: true })}
              </div>
            </div>

            <div className="px-2 py-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--navy-muted)]">
                {hasLineSwitch ? 'Switch' : 'Stops'}
              </div>
              <div className="text-[15px] font-extrabold text-[var(--white)] gt-num mt-0.5 leading-tight">
                {structuredPlan?.skipMetro
                  ? 'Direct'
                  : hasLineSwitch
                    ? '1'
                    : `${metro?.stopsCount ?? 0}`}
              </div>
            </div>
          </div>
        </section>

        {/* Smart Recommendation Callout */}
        {modeRec && (
          <div className="rounded-[16px] bg-[var(--blue-soft)] border border-[var(--blue)]/25 px-3.5 py-2.5 flex items-start gap-2.5">
            <span className="w-7 h-7 rounded-[10px] bg-[var(--navy)] text-[var(--yellow)] flex items-center justify-center shrink-0 mt-0.5">
              <Sparkles className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                  Recommended · {modeRec.recommendedMode}
                </span>
                <span className="text-[11px] font-bold text-[var(--ink)] truncate">
                  {modeRec.headline}
                </span>
              </div>
              <p className="text-xs font-semibold text-[var(--ink)] leading-snug m-0 mt-0.5">
                {modeRec.reason}
              </p>
            </div>
          </div>
        )}

        {/* Categorized Color-Coded Vertical Journey Timeline */}
        <section
          aria-label="Step by step journey timeline"
          className="gt-card p-4 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--muted)] m-0">
              Journey Timeline
            </h2>
            <span className="text-[11px] font-bold text-[var(--muted)] gt-num">
              {plan.train_estimate}
            </span>
          </div>

          <div className="relative pl-6 ml-3 border-l-2 border-[var(--line)] flex flex-col gap-4">
            {/* STEP 1 — START / FIRST MILE (Walk · PMPML · Auto) */}
            <div className="relative">
              <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                <Footprints className="w-3.5 h-3.5" />
              </span>
              <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                    Start · Reach Station
                  </span>
                  {firstMile && (
                    <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                      {formatDistance(firstMile.distanceKm, { lang })}
                    </span>
                  )}
                </div>
                <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5">
                  {structuredPlan?.skipMetro
                    ? `Start from ${structuredPlan.origin.label}`
                    : `${structuredPlan?.origin?.label || 'Your location'} → ${metro?.boardingStation?.name || plan.origin_station.name}`}
                </div>

                {/* Clear Walk / PMPML / Auto First-Mile Breakdown */}
                {!structuredPlan?.skipMetro && (
                  <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10.5px]">
                    <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2 py-1.5">
                      <div className="font-extrabold text-[var(--blue)] inline-flex items-center gap-1">
                        <Footprints className="w-3 h-3" />
                        <span>Walk</span>
                      </div>
                      <div className="font-bold text-[var(--ink)] gt-num mt-0.5">
                        {firstMile ? `${firstMile.walkMin} min` : '5–8 min'}
                      </div>
                    </div>

                    <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2 py-1.5">
                      <div className="font-extrabold text-[var(--green)] inline-flex items-center gap-1">
                        <BusFront className="w-3 h-3" />
                        <span>PMPML</span>
                      </div>
                      <div className="font-bold text-[var(--ink)] truncate mt-0.5">
                        {firstMileBuses.length > 0
                          ? firstMileBuses.slice(0, 2).map((b) => b.routeNumber).join(', ')
                          : 'Feeder / Local'}
                      </div>
                    </div>

                    <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2 py-1.5">
                      <div className="font-extrabold text-[var(--orange-ink)] inline-flex items-center gap-1">
                        <CarFront className="w-3 h-3" />
                        <span>Auto</span>
                      </div>
                      <div className="font-bold text-[var(--ink)] gt-num mt-0.5">
                        {firstMile ? `~₹${firstMile.estimatedAutoInr}` : '~₹30'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* STEP 2 — BOARD METRO (Floor Level + Platform 1/2 + Side) */}
            {!structuredPlan?.skipMetro && (
              <div className="relative">
                <span
                  className={`absolute -left-[37px] top-0 w-7 h-7 rounded-full ${primaryAccent.solid} text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center`}
                >
                  <TrainFront className="w-3.5 h-3.5" />
                </span>
                <div
                  className={`rounded-[14px] ${primaryAccent.bgSoft} border ${primaryAccent.border} px-3 py-2.5`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[10px] font-extrabold uppercase tracking-wider ${primaryAccent.text}`}>
                      Metro · {corridorLabels[0]}
                    </span>
                    <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                      {metro ? `${metro.stopsCount} stops · ~${metro.estimatedRideMin} min · ₹${metro.estimatedMetroFareInr}` : '₹30'}
                    </span>
                  </div>
                  <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5">
                    {metro
                      ? `${metro.boardingStation.name} → ${metro.alightingStation.name}`
                      : `${plan.origin_station.name} → ${plan.destination_station.name}`}
                  </div>

                  {/* Platform 1/2 + Floor Level Details */}
                  {metro?.boardingPlatform && (
                    <div className="mt-2 rounded-[10px] bg-[var(--white)]/90 border border-[var(--line)] px-2.5 py-2 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-extrabold text-[var(--ink)] inline-flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5 text-[var(--pink)] shrink-0" />
                          <span>{metro.boardingPlatform.floorLabel}</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold text-[var(--white)] ${primaryAccent.solid} shrink-0`}>
                          Platform {metro.boardingPlatform.platformNumber}
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold text-[var(--muted)] leading-snug">
                        Towards <strong className="text-[var(--ink)]">{metro.boardingPlatform.towards}</strong> ({metro.boardingPlatform.directionCompass}) · {metro.boardingPlatform.sideHint}
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] font-semibold text-[var(--muted)] mt-1.5">
                    {plan.destination_station.lift_available ? 'Lift & escalator available' : 'Check station lift at gate'}
                    {metro?.headwayNote ? ` · ${metro.headwayNote}` : ''}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2B — DISTRICT COURT VERTICAL FLOOR-TO-FLOOR INTERCHANGE */}
            {!structuredPlan?.skipMetro && hasLineSwitch && (
              <div className="relative">
                <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--orange)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                  {metro?.interchangeTransfer?.verticalDirection === 'UP' ||
                  metro?.interchangeTransfer?.verticalDirection === 'SKYWALK_UP' ? (
                    <ArrowUp className="w-3.5 h-3.5" />
                  ) : metro?.interchangeTransfer?.verticalDirection === 'DOWN' ||
                    metro?.interchangeTransfer?.verticalDirection === 'SKYWALK_DOWN' ? (
                    <ArrowDown className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  )}
                </span>
                <div className="rounded-[14px] bg-[var(--orange-soft)] border border-[var(--orange)]/35 px-3 py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--orange-ink)]">
                      District Court · Floor Change
                    </span>
                    <span className="text-[11px] font-extrabold text-[var(--orange-ink)] gt-num">
                      {corridorLabels.join(' → ')}
                    </span>
                  </div>

                  {metro?.interchangeTransfer ? (
                    <>
                      <div className="text-xs font-extrabold text-[var(--ink)] leading-snug">
                        {metro.interchangeTransfer.headline}
                      </div>

                      {/* Floor-to-Floor Pill */}
                      <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[var(--ink)] bg-[var(--white)]/85 border border-[var(--orange)]/25 rounded-[10px] px-2.5 py-1.5 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-[var(--navy)] text-[var(--white)] text-[10px] font-extrabold">
                          {metro.interchangeTransfer.fromFloorCode}
                        </span>
                        <span className="truncate">{metro.interchangeTransfer.fromFloorLabel}</span>
                        <ArrowRight className="w-3 h-3 text-[var(--orange-ink)] shrink-0" />
                        <span className="px-1.5 py-0.5 rounded bg-[var(--orange)] text-[var(--white)] text-[10px] font-extrabold">
                          {metro.interchangeTransfer.toFloorCode}
                        </span>
                        <span className="truncate">{metro.interchangeTransfer.toFloorLabel}</span>
                      </div>

                      <ol className="m-0 pl-4 space-y-1 text-[11px] font-semibold text-[var(--ink)] leading-snug">
                        {metro.interchangeTransfer.stepByStep.map((stepText, idx) => (
                          <li key={idx}>{stepText}</li>
                        ))}
                      </ol>

                      <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-[var(--ink)] truncate">
                          Next: <strong>Platform {metro.interchangeTransfer.nextPlatform.platformNumber}</strong> · Towards {metro.interchangeTransfer.nextPlatform.towards}
                        </span>
                        {metro.interchangeTransfer.separateTicketRequired && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--yellow)] text-[var(--ink)] text-[10px] font-extrabold shrink-0">
                            Separate Ticket
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5 leading-snug">
                      {metro?.interchangeNote ||
                        plan.interchange_note ||
                        'Transfer at District Court Interchange (~150 m skywalk; follow floor & platform signs).'}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3 — ALIGHT & EXIT STATION */}
            {!structuredPlan?.skipMetro && (
              <div className="relative">
                <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--green-soft)] text-[var(--green)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                  <DoorOpen className="w-3.5 h-3.5" />
                </span>
                <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--green)]">
                      Alight &amp; Exit
                    </span>
                    <span className="text-[11px] font-bold text-[var(--muted)] truncate">
                      {metro?.recommendedExit?.side || 'Nearest road side'}
                    </span>
                  </div>
                  <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5">
                    {metro?.alightingStation?.name || plan.destination_station.name} ·{' '}
                    {metro?.recommendedExit?.label || plan.destination_station.recommended_exit}
                  </div>
                  {metro?.alightingFloorLabel && (
                    <div className="text-[11px] font-semibold text-[var(--muted)] mt-0.5">
                      {metro.alightingFloorLabel}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* FINAL STEP — REACH DESTINATION (Merged Directly into Timeline Flow) */}
            <div className="relative">
              <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--navy)] text-[var(--yellow)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                <Flag className="w-3.5 h-3.5" />
              </span>
              <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--ink)]">
                    Reach Destination · Choose Final Mode
                  </span>
                  <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                    {formatDistance(roadKm, { lang })}
                  </span>
                </div>

                <div className="text-xs font-extrabold text-[var(--ink)] -mt-1">
                  {structuredPlan?.destination?.name || plan.destination_station.name}
                </div>

                {/* Inline Walk | PMPML Bus | Fair Auto Selector */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedChoice('walk')}
                    className={`min-h-[68px] rounded-[12px] border px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all ${
                      selectedChoice === 'walk'
                        ? 'bg-[var(--blue-soft)] border-[var(--blue)] ring-1 ring-[var(--blue)]'
                        : 'bg-[var(--white)] border-[var(--line)]'
                    }`}
                  >
                    <Footprints className="w-4 h-4 text-[var(--blue)]" />
                    <span className="text-[11.5px] font-extrabold text-[var(--ink)]">Walk</span>
                    <span className="text-[10.5px] font-bold text-[var(--muted)] gt-num">
                      {formatDistance(roadKm, { lang, compact: true })}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedChoice('bus')}
                    className={`min-h-[68px] rounded-[12px] border px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all ${
                      selectedChoice === 'bus'
                        ? 'bg-[var(--green-soft)] border-[var(--green)] ring-1 ring-[var(--green)]'
                        : 'bg-[var(--white)] border-[var(--line)]'
                    }`}
                  >
                    <BusFront className="w-4 h-4 text-[var(--green)]" />
                    <span className="text-[11.5px] font-extrabold text-[var(--ink)] truncate max-w-full">
                      {allPmpmlBusNumbers.length > 1
                        ? `${allPmpmlBusNumbers.length} Buses`
                        : topBus
                          ? `Bus ${topBus.routeNumber}`
                          : 'PMPML Bus'}
                    </span>
                    <span className="text-[10.5px] font-bold text-[var(--green)] gt-num">
                      {topBus
                        ? `${formatDistance(topBus.busDistanceKm, { lang, compact: true })} · ₹${topBus.estimatedFareInr}`
                        : 'Check bay'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedChoice('auto')}
                    className={`min-h-[68px] rounded-[12px] border px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all ${
                      selectedChoice === 'auto'
                        ? 'bg-[var(--yellow-soft)] border-[var(--orange)] ring-1 ring-[var(--orange)]'
                        : 'bg-[var(--white)] border-[var(--line)]'
                    }`}
                  >
                    <CarFront className="w-4 h-4 text-[var(--orange-ink)]" />
                    <span className="text-[11.5px] font-extrabold text-[var(--ink)]">Fair Auto</span>
                    <span className="text-[10.5px] font-extrabold text-[var(--orange-ink)] gt-num">
                      ~₹{fareInr} meter
                    </span>
                  </button>
                </div>

                <div className="rounded-[12px] bg-[var(--white)] border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--ink)] leading-snug gt-num space-y-1.5">
                  {selectedChoice === 'bus' && topBus ? (
                    <>
                      <div>
                        PMPML <strong>{topBus.routeNumber}</strong>: {topBus.boardingStopName} →{' '}
                        <strong>{topBus.dropStopName}</strong> (~₹{topBus.estimatedFareInr} ·{' '}
                        {formatDistance(topBus.walkToDestinationKm, { lang })} walk).
                      </div>
                      {allPmpmlBusNumbers.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[var(--line)]">
                          <span className="text-[11px] font-bold text-[var(--muted)]">
                            Direct routes:
                          </span>
                          {allPmpmlBusNumbers.map((num) => (
                            <span
                              key={num}
                              className="px-2 py-0.5 rounded-md bg-[var(--navy)] text-[var(--white)] text-[10px] font-extrabold"
                            >
                              {num}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  ) : selectedChoice === 'auto' ? (
                    <div>
                      Fair RTA meter: <strong>₹{fareInr}</strong> ({formatDistance(roadKm, { lang })} road · ₹30 first 1.5 km + ₹20/km).
                    </div>
                  ) : (
                    <div>
                      Walk <strong>{formatDistance(roadKm, { lang })}</strong> from{' '}
                      {metro?.recommendedExit?.label || plan.destination_station.recommended_exit} to{' '}
                      {structuredPlan?.destination?.name || plan.destination_station.name}.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Exit Status Row */}
        <button
          type="button"
          onClick={() => {
            setSelectedStationId(alightingId);
            navigate(stationAlertCount > 0 ? '/map' : '/report');
          }}
          className="w-full min-h-[48px] text-left rounded-[16px] bg-[var(--green-soft)] border border-[var(--green)]/25 px-3.5 py-2.5 flex items-center gap-2.5"
        >
          <span className="w-7 h-7 rounded-[10px] bg-[var(--green)] text-[var(--white)] flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </span>
          <div className="text-xs font-extrabold text-[var(--ink)] truncate">
            {stationAlertCount > 0
              ? `Riders say: ${stationAlertCount} live report(s) at ${metro?.alightingStation?.name || plan.destination_station.name}`
              : `Exit status: clear at ${metro?.recommendedExit?.label || plan.destination_station.recommended_exit}`}
          </div>
        </button>

        {/* Save Daily Trip Row */}
        <button
          type="button"
          onClick={handleToggleSave}
          className="min-h-[48px] rounded-[16px] bg-[var(--white)] border border-[var(--line)] px-4 py-2.5 flex items-center justify-between text-xs font-extrabold text-[var(--ink)]"
        >
          <span className="inline-flex items-center gap-2">
            <Star className="w-4 h-4 text-[var(--orange)]" />
            <span>{t.saveDailyTripBtn}</span>
          </span>
          <span
            className={`w-11 h-6 rounded-full p-0.5 flex items-center border border-[var(--line)] transition-colors ${
              savedAsTrip ? 'bg-[var(--pink)] justify-end' : 'bg-[var(--track)] justify-start'
            }`}
          >
            <span className="w-4.5 h-4.5 rounded-full bg-[var(--white)] shadow-sm" />
          </span>
        </button>
      </div>

      {/* Sticky Bottom Actions */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-4 py-2.5 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setSelectedStationId(alightingId);
            navigate('/map');
          }}
          className="gt-btn gt-btn-secondary text-xs font-extrabold"
        >
          <MapIcon className="w-4 h-4 text-[var(--blue)]" />
          <span>{t.d2dViewOnMapBtn}</span>
        </button>
        <button
          type="button"
          onClick={handleStartTrip}
          className="gt-btn gt-btn-pink text-xs font-extrabold"
        >
          <span>{lang === 'mr' ? 'प्रवास सुरू करा' : lang === 'hi' ? 'यात्रा शुरू करें' : 'Start trip'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </footer>

      {/* Optional Full Spoken Guide Modal */}
      {detailsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full door-to-door directions"
          className="fixed inset-0 z-50 bg-[var(--ink)]/70 flex items-center justify-center p-4"
        >
          <div className="gt-card bg-[var(--white)] w-full max-w-[380px] p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[var(--ink)] m-0">
                Complete Door-to-Door Guide
              </h2>
              <button
                type="button"
                onClick={() => setDetailsOpen(false)}
                aria-label="Close guide"
                className="gt-icon-btn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs font-semibold text-[var(--ink)] whitespace-pre-line leading-relaxed max-h-[50dvh] overflow-y-auto selectable-copy">
              {replyText}
            </p>
            <button
              type="button"
              onClick={() => setDetailsOpen(false)}
              className="gt-btn gt-btn-pink w-full text-xs"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
