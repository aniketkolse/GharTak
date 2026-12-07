import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Volume2,
  VolumeX,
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
  CheckCircle2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { speakWithGeminiOrBrowser, stopActiveSpeech } from '../lib/audio';
import { formatDistance } from '../lib/distance';
import type { TopRouteMode } from '../types/doorToDoor';

type LastMileChoice = 'walk' | 'bus' | 'auto';

function getCorridorAccent(lineId: string | undefined) {
  if (lineId === 'aqua') {
    return {
      bgSoft: 'bg-[var(--aqua-line-soft)]',
      text: 'text-[var(--aqua-line-ink)]',
      solid: 'bg-[var(--aqua-line-active)]',
      border: 'border-[var(--aqua-line)]/40',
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
    goBack,
    latestTripResult,
    setLatestTripResult,
    addSavedTripToList,
    saveRoute,
    setSelectedStationId,
    liveReports,
    startActiveTrip,
    metroAiOpen,
    setMetroAiOpen,
    setMetroAiMinimized,
    metroAiLiveActive,
    setMetroAiLiveActive,
    metroAiSpeaking,
    setMetroAiSpeaking,
    openMetroAiSession,
    showToast,
  } = useApp();

  const initialTopMode: TopRouteMode =
    latestTripResult?.preferredTopMode ||
    latestTripResult?.structuredPlan?.recommendedTopMode ||
    (latestTripResult?.structuredPlan?.skipMetro ? 'auto_walk' : 'metro');

  const initialLastMile: LastMileChoice =
    latestTripResult?.structuredPlan?.lastMileWalk?.walkOnly
      ? 'walk'
      : latestTripResult?.preferredLastMile ||
        latestTripResult?.structuredPlan?.modeRecommendation?.recommendedMode ||
        'auto';

  const [selectedTopMode, setSelectedTopMode] = useState<TopRouteMode>(initialTopMode);
  const [selectedChoice, setSelectedChoice] = useState<LastMileChoice>(initialLastMile);
  const [selectedDirectBusIdx, setSelectedDirectBusIdx] = useState<number>(
    latestTripResult?.selectedDirectBusIndex ?? 0
  );
  const [speakingFare, setSpeakingFare] = useState(false);
  const [savedAsTrip, setSavedAsTrip] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Sync tab and sub-mode whenever a brand new trip result arrives
  useEffect(() => {
    if (!latestTripResult) return;
    const nextTop: TopRouteMode =
      latestTripResult.preferredTopMode ||
      latestTripResult.structuredPlan?.recommendedTopMode ||
      (latestTripResult.structuredPlan?.skipMetro ? 'auto_walk' : 'metro');
    const nextLastMile: LastMileChoice =
      latestTripResult.structuredPlan?.lastMileWalk?.walkOnly
        ? 'walk'
        : latestTripResult.preferredLastMile ||
          latestTripResult.structuredPlan?.modeRecommendation?.recommendedMode ||
          'auto';
    setSelectedTopMode(nextTop);
    setSelectedChoice(nextLastMile);
    setSelectedDirectBusIdx(latestTripResult.selectedDirectBusIndex ?? 0);
  }, [latestTripResult?.updatedAtMs]);

  if (!latestTripResult || !latestTripResult.plan) {
    return (
      <div className="h-full min-h-0 px-4 py-6 gt-page flex flex-col items-center justify-center text-center gap-4">
        <p className="text-base font-extrabold text-[var(--ink)]">
          {lang === 'mr'
            ? 'अजून कोणताही प्रवास नियोजित नाही.'
            : lang === 'hi'
              ? 'अभी कोई यात्रा योजना नहीं बनी है।'
              : 'No trip planned yet.'}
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
  const lastMileWalk = structuredPlan?.lastMileWalk ?? null;
  const isLastMileWalkOnly = Boolean(lastMileWalk?.walkOnly);
  const effectiveLastMileChoice: LastMileChoice = isLastMileWalkOnly ? 'walk' : selectedChoice;

  const allPmpmlMatches = structuredPlan?.pmpmlOption?.matches ?? [];
  const allPmpmlBusNumbers = Array.from(new Set(allPmpmlMatches.map((b) => b.routeNumber)));
  const topBus = allPmpmlMatches[0] ?? null;
  const autoOpt = structuredPlan?.autoOption ?? null;
  const combinedFares = structuredPlan?.combinedFares ?? null;

  const directBusOption = structuredPlan?.directBusOption ?? null;
  const directBusItineraries = directBusOption?.itineraries ?? [];
  const hasDirectBus = Boolean(directBusOption?.available && directBusItineraries.length > 0);
  const safeBusIdx =
    selectedDirectBusIdx >= 0 && selectedDirectBusIdx < directBusItineraries.length
      ? selectedDirectBusIdx
      : 0;
  const activeDirectBus = directBusItineraries[safeBusIdx] ?? null;

  const activeDirectBusNumbers = activeDirectBus
    ? activeDirectBus.allRouteNumbers && activeDirectBus.allRouteNumbers.length > 0
      ? activeDirectBus.allRouteNumbers
      : activeDirectBus.legs[0]?.allRouteNumbers && activeDirectBus.legs[0].allRouteNumbers.length > 0
        ? activeDirectBus.legs[0].allRouteNumbers
        : [activeDirectBus.legs[0].routeNumber]
    : [];

  const directAutoWalk = structuredPlan?.directAutoWalkOption ?? null;
  const recommendedTopMode: TopRouteMode =
    structuredPlan?.recommendedTopMode || (structuredPlan?.skipMetro ? 'auto_walk' : 'metro');

  const isClosedRedirect = Boolean(
    plan.origin_station.warning ||
      (metro && metro.closedStationWarnings.length > 0)
  );

  const fareInr = autoOpt?.finalFareInr ?? plan.fair_fare.estimated_inr;
  const fareApproxMin = autoOpt?.approxMinInr ?? Math.max(30, fareInr - 20);
  const fareApproxMax = autoOpt?.approxMaxInr ?? fareInr + 20;
  const roadKm = autoOpt?.distanceKm ?? plan.fair_fare.distance_km;
  const walkExitKm = lastMileWalk?.distanceKm ?? roadKm;
  const walkExitMin = lastMileWalk?.durationMin ?? Math.max(1, Math.round(walkExitKm * 12));
  const showLastMileWalkChoice = isLastMileWalkOnly || walkExitKm <= 1.0;
  const resolvedLastMileChoice: LastMileChoice =
    !showLastMileWalkChoice && effectiveLastMileChoice === 'walk'
      ? topBus
        ? 'bus'
        : 'auto'
      : effectiveLastMileChoice;

  const firstMileAutoInr = firstMile?.estimatedAutoInr ?? 30;
  const firstMileAutoMin = firstMile?.estimatedAutoApproxMinInr ?? Math.max(30, firstMileAutoInr - 20);
  const firstMileAutoMax = firstMile?.estimatedAutoApproxMaxInr ?? firstMileAutoInr + 20;
  const firstMileWalkFeasible = Boolean(firstMile && firstMile.distanceKm <= 1.0);

  const directWalkKm = directAutoWalk?.walk.distanceKm ?? roadKm;
  const directWalkMin = directAutoWalk?.walk.durationMin ?? Math.max(1, Math.round(directWalkKm * 12));
  const directAutoFareInr = directAutoWalk?.auto.finalFareInr ?? fareInr;
  const directAutoApproxMin =
    directAutoWalk?.auto.approxMinInr ?? Math.max(30, directAutoFareInr - 20);
  const directAutoApproxMax =
    directAutoWalk?.auto.approxMaxInr ?? directAutoFareInr + 20;
  const directAutoKm = directAutoWalk?.auto.distanceKm ?? roadKm;
  const directAutoMin = directAutoWalk?.auto.durationMin ?? Math.max(4, Math.round(directAutoKm * 3.5));
  const directPrefersWalk = Boolean(directAutoWalk?.preferWalk);
  const showDirectWalkCard = directPrefersWalk || directWalkKm <= 1.0;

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

  const firstMileEffectiveMin = !firstMile
    ? 5
    : firstMile.walkOnly
      ? firstMile.walkMin
      : Math.max(4, Math.round(firstMile.distanceKm * 3.5));

  // Per-tab summary metrics for upfront tab previews and KPI bar
  const metroTotalMinutes = structuredPlan?.skipMetro
    ? directPrefersWalk
      ? directWalkMin
      : directAutoMin
    : (metro?.estimatedRideMin ?? 12) +
      firstMileEffectiveMin +
      (resolvedLastMileChoice === 'walk'
        ? walkExitMin
        : resolvedLastMileChoice === 'bus' && topBus
          ? Math.max(5, Math.round(topBus.busDistanceKm * 3 + topBus.walkToDestinationMin))
          : autoOpt?.durationMin ?? 6);

  const metroTotalDistanceKm =
    (firstMile?.distanceKm ?? 0) +
    (metro ? Math.max(1.2, (metro.stopsCount || 1) * 1.15) : 0) +
    (resolvedLastMileChoice === 'walk' ? walkExitKm : roadKm);

  const metroTotalFareNum = isLastMileWalkOnly
    ? (metro?.estimatedMetroFareInr ?? 20) +
      (firstMile && !firstMile.walkOnly ? (firstMileBuses.length > 0 ? 10 : firstMileAutoInr) : 0)
    : combinedFares
      ? resolvedLastMileChoice === 'bus'
        ? combinedFares.busTotalInr
        : resolvedLastMileChoice === 'walk'
          ? metro?.estimatedMetroFareInr ?? 20
          : combinedFares.autoTotalInr
      : (metro?.estimatedMetroFareInr ?? 0) + (resolvedLastMileChoice === 'auto' ? fareInr : 0);

  // Active tab KPI values
  const activeKpiCorridorLabel =
    selectedTopMode === 'direct_bus'
      ? activeDirectBus?.kind === 'one_transfer'
        ? lang === 'mr'
          ? 'PMPML बस (१ बदल)'
          : lang === 'hi'
            ? 'PMPML बस (1 बदलाव)'
            : 'PMPML Bus · 1 Transfer'
        : lang === 'mr'
          ? 'PMPML थेट बस'
          : lang === 'hi'
            ? 'PMPML सीधी बस'
            : 'PMPML Direct Bus'
      : selectedTopMode === 'auto_walk'
        ? directPrefersWalk
          ? lang === 'mr'
            ? 'थेट चालत मार्ग'
            : lang === 'hi'
              ? 'सीधा पैदल मार्ग'
              : 'Direct Pedestrian Walk'
          : lang === 'mr'
            ? 'थेट रिक्षा (आरटीए मीटर)'
            : lang === 'hi'
              ? 'सीधा ऑटो (आरटीए मीटर)'
              : 'Direct Fair Auto'
        : structuredPlan?.skipMetro
          ? lang === 'mr'
            ? 'जवळचे अंतर · मेट्रो टाळली'
            : lang === 'hi'
              ? 'कम दूरी · मेट्रो छोड़ी गई'
              : 'Short Trip · Metro Skipped'
          : corridorLabels.join(' · ');

  const activeKpiMinutes =
    selectedTopMode === 'direct_bus' && activeDirectBus
      ? activeDirectBus.totalDurationMin
      : selectedTopMode === 'auto_walk'
        ? directPrefersWalk
          ? directWalkMin
          : directAutoMin
        : metroTotalMinutes;

  const activeKpiFare =
    selectedTopMode === 'direct_bus' && activeDirectBus
      ? `₹${activeDirectBus.totalFareInr}`
      : selectedTopMode === 'auto_walk'
        ? directPrefersWalk
          ? lang === 'mr'
            ? 'मोफत'
            : lang === 'hi'
              ? 'मुफ़्त'
              : 'Free'
          : `₹${directAutoFareInr}`
        : `₹${metroTotalFareNum}`;

  const activeKpiFareSub =
    selectedTopMode === 'auto_walk' && !directPrefersWalk
      ? `₹${directAutoApproxMin}–₹${directAutoApproxMax}`
      : null;

  const activeKpiDistanceKm =
    selectedTopMode === 'direct_bus' && activeDirectBus
      ? activeDirectBus.totalDistanceKm
      : selectedTopMode === 'auto_walk'
        ? directPrefersWalk
          ? directWalkKm
          : directAutoKm
        : metroTotalDistanceKm;

  const activeKpiFourthLabel =
    selectedTopMode === 'direct_bus'
      ? lang === 'mr'
        ? 'बस'
        : lang === 'hi'
          ? 'बस'
          : 'Bus'
      : selectedTopMode === 'auto_walk'
        ? lang === 'mr'
          ? 'मार्ग'
          : lang === 'hi'
            ? 'रूट'
            : 'Route'
        : hasLineSwitch
          ? lang === 'mr'
            ? 'बदल'
            : lang === 'hi'
              ? 'बदलाव'
              : 'Switch'
          : lang === 'mr'
            ? 'थांबे'
            : lang === 'hi'
              ? 'स्टॉप'
              : 'Stops';

  const activeKpiFourthValue =
    selectedTopMode === 'direct_bus' && activeDirectBus
      ? activeDirectBus.kind === 'one_transfer'
        ? `${activeDirectBus.legs[0].routeNumber}→${activeDirectBus.legs[1]?.routeNumber ?? ''}`
        : activeDirectBusNumbers.length > 1
          ? `${activeDirectBusNumbers.length}`
          : activeDirectBus.legs[0].routeNumber
      : selectedTopMode === 'auto_walk'
        ? directPrefersWalk
          ? lang === 'mr'
            ? 'चालत'
            : lang === 'hi'
              ? 'पैदल'
              : 'Walk'
          : lang === 'mr'
            ? 'थेट'
            : lang === 'hi'
              ? 'सीधा'
              : 'Direct'
        : structuredPlan?.skipMetro
          ? lang === 'mr'
            ? 'थेट'
            : lang === 'hi'
              ? 'सीधा'
              : 'Direct'
          : hasLineSwitch
            ? '1'
            : `${metro?.stopsCount ?? 0}`;

  const persistSelection = (
    nextTopMode: TopRouteMode = selectedTopMode,
    nextLastMile: LastMileChoice = effectiveLastMileChoice,
    nextBusIdx: number = safeBusIdx
  ) => {
    setLatestTripResult({
      ...latestTripResult,
      preferredTopMode: nextTopMode,
      preferredLastMile: nextLastMile,
      selectedDirectBusIndex: nextBusIdx,
    });
  };

  const handleSelectTopMode = (mode: TopRouteMode) => {
    setSelectedTopMode(mode);
    persistSelection(mode, effectiveLastMileChoice, safeBusIdx);
  };

  const handleSelectLastMile = (choice: LastMileChoice) => {
    setSelectedChoice(choice);
    persistSelection(selectedTopMode, choice, safeBusIdx);
  };

  const handleSelectDirectBusIdx = (idx: number) => {
    setSelectedDirectBusIdx(idx);
    persistSelection('direct_bus', effectiveLastMileChoice, idx);
  };

  const isMetroAiVoiceActive = metroAiOpen || metroAiLiveActive || metroAiSpeaking;

  const handleToggleMetroAiVoice = () => {
    if (isMetroAiVoiceActive) {
      stopActiveSpeech();
      setMetroAiOpen(false);
      setMetroAiMinimized(false);
      setMetroAiLiveActive(false);
      setMetroAiSpeaking(false);
      showToast(
        lang === 'mr'
          ? 'मेट्रो AI थांबले — पुन्हा ऐकण्यासाठी आणि बोलण्यासाठी स्पीकरवर टॅप करा'
          : lang === 'hi'
            ? 'मेट्रो AI रुका — फिर से सुनने और बात करने के लिए स्पीकर पर टैप करें'
            : 'Metro AI paused — tap speaker again to listen & talk'
      );
      return;
    }

    stopActiveSpeech();
    openMetroAiSession({
      autoMic: true,
      mode: 'plan',
      minimized: true,
    });
    showToast(
      lang === 'mr'
        ? 'मेट्रो AI सुरू झाले — आता तुम्ही बोलू शकता'
        : lang === 'hi'
          ? 'मेट्रो AI शुरू हुआ — अब आप बात कर सकते हैं'
          : 'Metro AI listening — you can talk now'
    );
  };

  const handleSpeakFareInMarathi = async (amountInr: number, distKm: number) => {
    if (speakingFare) return;
    setSpeakingFare(true);
    try {
      const distText =
        distKm < 1 ? `${Math.round(distKm * 1000)} मीटर` : `${distKm.toFixed(1)} किलोमीटर`;
      await speakWithGeminiOrBrowser({
        text: `पुणे आरटीए नियमाप्रमाणे ${distText} अंतराचे योग्य मीटर रिक्षा भाडे ${amountInr} रुपये होते. पहिले दीड किलोमीटर ३० रुपये आणि त्यानंतर २० रुपये प्रति किलोमीटर. रात्री १२ ते पहाटे ५ या वेळेतच २५ टक्के जादा भाडे लागू असते.`,
        lang: 'mr',
      });
    } finally {
      setSpeakingFare(false);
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
        busHint: activeDirectBus
          ? `Direct Bus ${activeDirectBus.legs[0].routeNumber}`
          : topBus
            ? `Bus ${topBus.routeNumber}`
            : undefined,
        autoFareInr: selectedTopMode === 'auto_walk' ? directAutoFareInr : fareInr,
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

  const handleViewOnMap = () => {
    persistSelection(selectedTopMode, effectiveLastMileChoice, safeBusIdx);
    setSelectedStationId(alightingId);
    navigate('/map');
  };

  const handleStartTrip = () => {
    persistSelection(selectedTopMode, effectiveLastMileChoice, safeBusIdx);
    startActiveTrip();
  };

  const transferAccent = getCorridorAccent(linesUsed[1] || linesUsed[0]);
  const tabHeightClass = 'min-h-[58px]';

  const tabLabels = {
    metro: lang === 'mr' ? 'मेट्रो' : lang === 'hi' ? 'मेट्रो' : 'Metro',
    directBus:
      activeDirectBus?.kind === 'one_transfer'
        ? lang === 'mr'
          ? 'बस बदल'
          : lang === 'hi'
            ? 'बस बदलें'
            : 'Bus Switch'
        : lang === 'mr'
          ? 'थेट बस'
          : lang === 'hi'
            ? 'सीधी बस'
            : 'Direct Bus',
    autoWalk: directPrefersWalk
      ? lang === 'mr'
        ? 'चालत'
        : lang === 'hi'
          ? 'पैदल'
          : 'Walk'
      : lang === 'mr'
        ? 'रिक्षा / चालत'
        : lang === 'hi'
          ? 'ऑटो / पैदल'
          : 'Auto / Walk',
    bestBadge: lang === 'mr' ? 'सर्वोत्तम' : lang === 'hi' ? 'बेस्ट' : 'Best',
  };

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Crisp Executive Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => goBack('/plan')}
            aria-label={t.backBtnLabel}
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
            onClick={handleViewOnMap}
            aria-label={t.d2dViewOnMapBtn}
            className="gt-icon-btn"
          >
            <MapIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleMetroAiVoice}
            aria-pressed={isMetroAiVoiceActive}
            aria-label={
              isMetroAiVoiceActive
                ? lang === 'mr'
                  ? 'मेट्रो AI आवाज थांबवा'
                  : lang === 'hi'
                    ? 'मेट्रो AI आवाज़ रोकें'
                    : 'Pause Metro AI background voice'
                : lang === 'mr'
                  ? 'मेट्रो AI आवाज पुन्हा सुरू करा'
                  : lang === 'hi'
                    ? 'मेट्रो AI आवाज़ फिर से शुरू करें'
                    : 'Resume Metro AI background voice'
            }
            className={`gt-icon-btn transition-all ${
              isMetroAiVoiceActive
                ? '!bg-[var(--pink-soft)] !text-[var(--pink-active)] !border-[var(--pink-border-soft)] ring-2 ring-[var(--pink)]/25'
                : '!bg-[var(--cream)] !text-[var(--muted)] !border-[var(--line)]'
            }`}
          >
            {isMetroAiVoiceActive ? (
              <Volume2 className={`w-4 h-4 ${metroAiSpeaking || metroAiLiveActive ? 'animate-pulse' : ''}`} />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* Scrollable Symmetrical Luxury Journey Report */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3.5 flex flex-col gap-3.5 lg:max-w-[1080px] lg:mx-auto lg:w-full lg:px-8 lg:py-6 lg:gap-4">
        {/* Closed Station Warning Banner */}
        {isClosedRedirect && selectedTopMode === 'metro' && (
          <div className="rounded-[16px] bg-[var(--yellow-soft)] text-[var(--ink)] border border-[var(--orange)] px-3.5 py-2.5 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--orange-ink)] shrink-0" />
            <div className="text-xs font-extrabold leading-snug">
              {metro?.closedStationWarnings[0] || plan.origin_station.warning}
            </div>
          </div>
        )}

        {/* Top Route Mode Tabs: Metro | Direct Bus | Auto / Walk */}
        <div
          role="tablist"
          aria-label={
            lang === 'mr'
              ? 'प्रवासाचा पर्याय निवडा'
              : lang === 'hi'
                ? 'यात्रा विकल्प चुनें'
                : 'Choose travel option'
          }
          className="grid grid-cols-3 gap-2"
        >
          {/* TAB 1 — METRO */}
          <button
            type="button"
            role="tab"
            aria-selected={selectedTopMode === 'metro'}
            onClick={() => handleSelectTopMode('metro')}
            className={`${tabHeightClass} relative rounded-[16px] border px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${
              selectedTopMode === 'metro'
                ? 'bg-[var(--pink-soft)] border-[var(--pink)] ring-1 ring-[var(--pink)] shadow-[var(--shadow-sm)]'
                : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--cream)]'
            }`}
          >
            {recommendedTopMode === 'metro' && !structuredPlan?.skipMetro && (
              <span className="absolute -top-2 right-2 px-1.5 py-0.5 rounded-full bg-[var(--pink)] text-[var(--white)] text-[9px] font-extrabold tracking-wide uppercase">
                {tabLabels.bestBadge}
              </span>
            )}
            <TrainFront
              className={`w-4 h-4 ${
                selectedTopMode === 'metro' ? 'text-[var(--pink)]' : 'text-[var(--muted)]'
              }`}
            />
            <span className="text-xs font-extrabold text-[var(--ink)] leading-tight">
              {tabLabels.metro}
            </span>
            <span className="text-[10px] font-bold text-[var(--muted)] gt-num leading-tight truncate max-w-full">
              {structuredPlan?.skipMetro
                ? lang === 'mr'
                  ? 'टाळले'
                  : lang === 'hi'
                    ? 'जरूरी नहीं'
                    : 'Skipped'
                : `₹${metroTotalFareNum} · ~${metroTotalMinutes}m`}
            </span>
          </button>

          {/* TAB 2 — DIRECT BUS */}
          <button
            type="button"
            role="tab"
            aria-selected={selectedTopMode === 'direct_bus'}
            onClick={() => handleSelectTopMode('direct_bus')}
            className={`${tabHeightClass} relative rounded-[16px] border px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${
              selectedTopMode === 'direct_bus'
                ? 'bg-[var(--green-soft)] border-[var(--green)] ring-1 ring-[var(--green)] shadow-[var(--shadow-sm)]'
                : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--cream)]'
            }`}
          >
            {recommendedTopMode === 'direct_bus' && hasDirectBus && (
              <span className="absolute -top-2 right-2 px-1.5 py-0.5 rounded-full bg-[var(--green)] text-[var(--white)] text-[9px] font-extrabold tracking-wide uppercase">
                {tabLabels.bestBadge}
              </span>
            )}
            <BusFront
              className={`w-4 h-4 ${
                selectedTopMode === 'direct_bus' ? 'text-[var(--green)]' : 'text-[var(--muted)]'
              }`}
            />
            <span className="text-xs font-extrabold text-[var(--ink)] leading-tight">
              {tabLabels.directBus}
            </span>
            <span
              className={`text-[10px] font-bold gt-num leading-tight truncate max-w-full ${
                hasDirectBus ? 'text-[var(--green)]' : 'text-[var(--muted)]'
              }`}
            >
              {hasDirectBus && activeDirectBus
                ? activeDirectBusNumbers.length > 1
                  ? `${activeDirectBusNumbers.length} Buses · ₹${activeDirectBus.totalFareInr}`
                  : `${activeDirectBus.legs[0].routeNumber} · ₹${activeDirectBus.totalFareInr}`
                : lang === 'mr'
                  ? 'नाही'
                  : lang === 'hi'
                    ? 'नहीं'
                    : 'No direct'}
            </span>
          </button>

          {/* TAB 3 — AUTO / WALK */}
          <button
            type="button"
            role="tab"
            aria-selected={selectedTopMode === 'auto_walk'}
            onClick={() => handleSelectTopMode('auto_walk')}
            className={`${tabHeightClass} relative rounded-[16px] border px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${
              selectedTopMode === 'auto_walk'
                ? directPrefersWalk
                  ? 'bg-[var(--blue-soft)] border-[var(--blue)] ring-1 ring-[var(--blue)] shadow-[var(--shadow-sm)]'
                  : 'bg-[var(--yellow-soft)] border-[var(--yellow)] ring-2 ring-[var(--yellow)] shadow-[var(--shadow-sm)]'
                : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--cream)]'
            }`}
          >
            {recommendedTopMode === 'auto_walk' && (
              <span
                className={`absolute -top-2 right-2 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold tracking-wide uppercase ${
                  directPrefersWalk
                    ? 'bg-[var(--blue)] text-[var(--white)]'
                    : 'bg-[var(--yellow)] text-[var(--ink)]'
                }`}
              >
                {tabLabels.bestBadge}
              </span>
            )}
            {directPrefersWalk ? (
              <Footprints
                className={`w-4 h-4 ${
                  selectedTopMode === 'auto_walk' ? 'text-[var(--blue)]' : 'text-[var(--muted)]'
                }`}
              />
            ) : (
              <CarFront
                className={`w-4 h-4 ${
                  selectedTopMode === 'auto_walk' ? 'text-[var(--ink)]' : 'text-[var(--muted)]'
                }`}
              />
            )}
            <span className="text-xs font-extrabold text-[var(--ink)] leading-tight">
              {tabLabels.autoWalk}
            </span>
            <span className="text-[10px] font-bold text-[var(--muted)] gt-num leading-tight truncate max-w-full">
              {directPrefersWalk
                ? `${lang === 'mr' ? 'मोफत' : lang === 'hi' ? 'मुफ़्त' : 'Free'} · ~${directWalkMin}m`
                : `₹${directAutoFareInr} (${directAutoApproxMin}–${directAutoApproxMax})`}
            </span>
          </button>
        </div>

        {/* Direct Bus Callout Banner when viewing Metro and a direct cheaper bus exists */}
        {selectedTopMode === 'metro' && hasDirectBus && activeDirectBus && !structuredPlan?.skipMetro && (
          <button
            type="button"
            onClick={() => handleSelectTopMode('direct_bus')}
            className="w-full min-h-[48px] text-left rounded-[16px] bg-[var(--green-soft)] border border-[var(--green)]/35 px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:brightness-[0.98] active:scale-[0.99] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-[10px] bg-[var(--green)] text-[var(--white)] flex items-center justify-center shrink-0">
                <BusFront className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[var(--ink)] leading-tight">
                  {activeDirectBus.kind === 'direct'
                    ? activeDirectBusNumbers.length > 1
                      ? lang === 'mr'
                        ? `${activeDirectBusNumbers.length} थेट बसेस उपलब्ध: ${activeDirectBusNumbers.slice(0, 4).join(', ')}${activeDirectBusNumbers.length > 4 ? '…' : ''} (फक्त ₹${activeDirectBus.totalFareInr})`
                        : lang === 'hi'
                          ? `${activeDirectBusNumbers.length} सीधी बसें उपलब्ध: ${activeDirectBusNumbers.slice(0, 4).join(', ')}${activeDirectBusNumbers.length > 4 ? '…' : ''} (सिर्फ ₹${activeDirectBus.totalFareInr})`
                          : `${activeDirectBusNumbers.length} Direct Buses: ${activeDirectBusNumbers.slice(0, 4).join(', ')}${activeDirectBusNumbers.length > 4 ? ` +${activeDirectBusNumbers.length - 4}` : ''} (₹${activeDirectBus.totalFareInr})`
                      : lang === 'mr'
                        ? `थेट बस ${activeDirectBus.legs[0].routeNumber} उपलब्ध (फक्त ₹${activeDirectBus.totalFareInr})`
                        : lang === 'hi'
                          ? `सीधी बस ${activeDirectBus.legs[0].routeNumber} उपलब्ध (सिर्फ ₹${activeDirectBus.totalFareInr})`
                          : `Direct Bus ${activeDirectBus.legs[0].routeNumber} goes straight there (₹${activeDirectBus.totalFareInr})`
                    : lang === 'mr'
                      ? `PMPML बस ${activeDirectBus.legs[0].routeNumber} → ${activeDirectBus.legs[1]?.routeNumber ?? ''} उपलब्ध (₹${activeDirectBus.totalFareInr})`
                      : lang === 'hi'
                        ? `PMPML बस ${activeDirectBus.legs[0].routeNumber} → ${activeDirectBus.legs[1]?.routeNumber ?? ''} उपलब्ध (₹${activeDirectBus.totalFareInr})`
                        : `PMPML Bus ${activeDirectBus.legs[0].routeNumber} → ${activeDirectBus.legs[1]?.routeNumber ?? ''} available (₹${activeDirectBus.totalFareInr})`}
                </div>
                <div className="text-[11px] font-semibold text-[var(--muted)] truncate mt-0.5">
                  ~{activeDirectBus.totalDurationMin} min ·{' '}
                  {lang === 'mr'
                    ? 'सर्व थेट बसेस पाहण्यासाठी टॅप करा'
                    : lang === 'hi'
                      ? 'सभी सीधी बसें देखने के लिए टैप करें'
                      : 'Tap to see all direct buses without Metro'}
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--green)] shrink-0" />
          </button>
        )}

        {/* Crisp White 4-Cell KPI Summary Card with 3-Line Accent Bar */}
        <section
          aria-label="Trip summary metrics"
          className="rounded-[20px] bg-[var(--white)] text-[var(--ink)] overflow-hidden shrink-0 shadow-[var(--shadow-sm)] border border-[var(--line)]"
        >
          <div className="grid grid-cols-3 h-1.5 w-full" aria-hidden="true">
            <span className="bg-[var(--violet)]" />
            <span className="bg-[var(--aqua-line)]" />
            <span className="bg-[var(--pink)]" />
          </div>
          <div className="px-4 pt-3 pb-2.5 flex items-center justify-between gap-2 border-b border-[var(--line)]">
            <div className="min-w-0">
              <div
                className={`text-[10px] font-extrabold uppercase tracking-[0.12em] ${
                  selectedTopMode === 'direct_bus'
                    ? 'text-[var(--green)]'
                    : selectedTopMode === 'auto_walk'
                      ? 'text-[var(--blue)]'
                      : primaryAccent.text
                }`}
              >
                {activeKpiCorridorLabel}
              </div>
              <div className="text-sm font-extrabold text-[var(--ink)] truncate mt-0.5">
                {structuredPlan?.origin?.label || plan.origin_station.name} →{' '}
                {structuredPlan?.destination?.name || plan.destination_station.name}
              </div>
            </div>
            {replyText && (
              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                className="px-2.5 py-1 rounded-full bg-[var(--pink-soft)] text-[11px] font-extrabold text-[var(--pink)] border border-[var(--pink)]/20 shrink-0"
              >
                {lang === 'mr' ? 'पूर्ण माहिती' : lang === 'hi' ? 'पूरा गाइड' : 'Full guide'}
              </button>
            )}
          </div>

          {/* 4 Symmetric Tabular KPI Cells */}
          <div className="grid grid-cols-4 divide-x divide-[var(--line)] bg-[var(--cream)]/50">
            <div className="px-2 py-2.5 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {lang === 'mr' ? 'वेळ' : lang === 'hi' ? 'समय' : 'Time'}
              </div>
              <div className="text-[15px] font-extrabold text-[var(--ink)] gt-num mt-0.5 leading-tight">
                ~{activeKpiMinutes}m
              </div>
            </div>

            <div className="px-2 py-2.5 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {lang === 'mr' ? 'अंदाजे भाडे' : lang === 'hi' ? 'किराया' : 'Est. Fare'}
              </div>
              <div
                className={`text-[15px] font-extrabold gt-num mt-0.5 leading-tight ${
                  selectedTopMode === 'direct_bus' ? 'text-[var(--green)]' : 'text-[var(--pink)]'
                }`}
              >
                {activeKpiFare}
              </div>
              {activeKpiFareSub && (
                <div className="text-[9.5px] font-bold text-[var(--muted)] gt-num leading-tight mt-0.5">
                  {activeKpiFareSub}
                </div>
              )}
            </div>

            <div className="px-2 py-2.5 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {lang === 'mr' ? 'अंतर' : lang === 'hi' ? 'दूरी' : 'Distance'}
              </div>
              <div className="text-[15px] font-extrabold text-[var(--ink)] gt-num mt-0.5 leading-tight">
                {formatDistance(activeKpiDistanceKm, { lang, compact: true })}
              </div>
            </div>

            <div className="px-2 py-2.5 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {activeKpiFourthLabel}
              </div>
              <div className="text-[15px] font-extrabold text-[var(--ink)] gt-num mt-0.5 leading-tight truncate">
                {activeKpiFourthValue}
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================== */}
        {/* MODE 1: METRO TAB TIMELINE                                          */}
        {/* =================================================================== */}
        {selectedTopMode === 'metro' && (
          <section
            role="tabpanel"
            aria-label="Metro journey timeline"
            className="gt-card p-4 flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--muted)] m-0">
                {lang === 'mr' ? 'प्रवासाचे टप्पे' : lang === 'hi' ? 'यात्रा के चरण' : 'Journey Timeline'}
              </h2>
              <span className="text-[11px] font-bold text-[var(--muted)] gt-num">
                {plan.train_estimate}
              </span>
            </div>

            {structuredPlan?.skipMetro ? (
              <div className="rounded-[16px] bg-[var(--blue-soft)]/60 border border-[var(--blue)]/30 p-3.5 space-y-3">
                <div className="flex items-start gap-2.5">
                  <span className="w-8 h-8 rounded-full bg-[var(--blue)] text-[var(--white)] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </span>
                  <div className="space-y-1">
                    <div className="text-xs font-extrabold text-[var(--ink)]">
                      {lang === 'mr'
                        ? 'मेट्रोची गरज नाही — ठिकाण जवळच आहे'
                        : lang === 'hi'
                          ? 'मेट्रो की जरूरत नहीं — मंजिल पास ही है'
                          : 'No need for Metro — destination is right nearby'}
                    </div>
                    <p className="text-xs font-semibold text-[var(--muted)] m-0 leading-snug">
                      {structuredPlan.skipMetroReason ||
                        'Under 1.5 km total distance — walking or a direct bus/auto gets you there faster than climbing up to the Metro platform.'}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectTopMode('auto_walk')}
                    className="min-h-[48px] rounded-[12px] bg-[var(--white)] border border-[var(--blue)] text-xs font-extrabold text-[var(--ink)] inline-flex items-center justify-center gap-1.5"
                  >
                    {directPrefersWalk ? (
                      <Footprints className="w-4 h-4 text-[var(--blue)]" />
                    ) : (
                      <CarFront className="w-4 h-4 text-[var(--ink)]" />
                    )}
                    <span>
                      {directPrefersWalk
                        ? lang === 'mr'
                          ? 'चालत मार्ग पहा'
                          : lang === 'hi'
                            ? 'पैदल रूट देखें'
                            : 'View Walk Route'
                        : lang === 'mr'
                          ? 'रिक्षा / चालत पहा'
                          : lang === 'hi'
                            ? 'ऑटो / पैदल देखें'
                            : 'View Auto / Walk'}
                    </span>
                  </button>
                  {hasDirectBus && (
                    <button
                      type="button"
                      onClick={() => handleSelectTopMode('direct_bus')}
                      className="min-h-[48px] rounded-[12px] bg-[var(--green-soft)] border border-[var(--green)] text-xs font-extrabold text-[var(--ink)] inline-flex items-center justify-center gap-1.5"
                    >
                      <BusFront className="w-4 h-4 text-[var(--green)]" />
                      <span>
                        {lang === 'mr'
                          ? `थेट बस ${activeDirectBus?.legs[0].routeNumber ?? ''}`
                          : lang === 'hi'
                            ? `सीधी बस ${activeDirectBus?.legs[0].routeNumber ?? ''}`
                            : `Direct Bus ${activeDirectBus?.legs[0].routeNumber ?? ''}`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="relative pl-6 ml-3 border-l-2 border-[var(--line)] flex flex-col gap-3.5">
                {/* STEP 1 — START / FIRST MILE (Strict <=350m Walk-Only; Bus/Auto beyond 350m) */}
                <div className="relative">
                  <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                    {firstMile?.walkOnly ? (
                      <Footprints className="w-3.5 h-3.5" />
                    ) : (
                      <CarFront className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                        {lang === 'mr'
                          ? 'सुरुवात · स्टेशन गाठा'
                          : lang === 'hi'
                            ? 'शुरुआत · स्टेशन पहुंचें'
                            : 'Start · Reach Station'}
                      </span>
                      {firstMile && (
                        <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                          {formatDistance(firstMile.distanceKm, { lang })}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-extrabold text-[var(--ink)]">
                      {`${structuredPlan?.origin?.label || 'Your location'} → ${metro?.boardingStation?.name || plan.origin_station.name}`}
                    </div>

                    {firstMile?.walkOnly ? (
                      <div className="rounded-[10px] bg-[var(--blue-soft)]/70 border border-[var(--blue)]/30 px-2.5 py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="font-extrabold text-[var(--blue)] inline-flex items-center gap-1.5">
                          <Footprints className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {lang === 'mr'
                              ? 'फक्त चालत जा (जवळचे स्टेशन)'
                              : lang === 'hi'
                                ? 'सिर्फ पैदल जाएं (स्टेशन पास है)'
                                : 'Easy walk straight to station gate'}
                          </span>
                        </span>
                        <span className="font-extrabold text-[var(--ink)] gt-num shrink-0">
                          ~{firstMile.walkMin} min
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className={`grid ${firstMileWalkFeasible ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5 text-[11px]`}>
                          <div className="rounded-[10px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-2.5 py-1.5 flex items-center justify-between gap-2">
                            <span className="font-extrabold text-[var(--ink)] inline-flex items-center gap-1">
                              <CarFront className="w-3.5 h-3.5 text-[var(--ink)]" />
                              <span>{lang === 'mr' ? 'योग्य रिक्षा' : lang === 'hi' ? 'सही ऑटो' : 'Fair Auto'}</span>
                            </span>
                            <span className="font-extrabold text-[var(--ink)] gt-num text-right">
                              ₹{firstMileAutoInr}{' '}
                              <span className="text-[10px] font-bold text-[var(--muted)]">
                                (₹{firstMileAutoMin}–₹{firstMileAutoMax})
                              </span>
                            </span>
                          </div>

                          {firstMileWalkFeasible && firstMile && (
                            <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-1.5 flex items-center justify-between">
                              <span className="font-extrabold text-[var(--blue)] inline-flex items-center gap-1">
                                <Footprints className="w-3 h-3" />
                                <span>{lang === 'mr' ? 'चालत' : lang === 'hi' ? 'पैदल' : 'Walk'}</span>
                              </span>
                              <span className="font-bold text-[var(--ink)] gt-num">
                                ~{firstMile.walkMin} min
                              </span>
                            </div>
                          )}
                        </div>

                        {firstMileBuses.length > 0 && (
                          <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-1.5 flex flex-wrap items-center gap-1">
                            <span className="text-[10.5px] font-extrabold text-[var(--green)] inline-flex items-center gap-1 mr-1">
                              <BusFront className="w-3 h-3" />
                              <span>PMPML (₹10)</span>
                            </span>
                            {firstMileBuses.map((b) => (
                              <span
                                key={b.routeNumber}
                                className="px-1.5 py-0.5 rounded bg-[var(--green-soft)] text-[var(--green)] text-[10px] font-extrabold gt-num"
                              >
                                {b.routeNumber}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* STEP 2 — BOARD METRO */}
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
                        {metro
                          ? `${metro.stopsCount} stops · ~${metro.estimatedRideMin} min · ₹${metro.estimatedMetroFareInr}`
                          : '₹30'}
                      </span>
                    </div>
                    <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5">
                      {metro
                        ? `${metro.boardingStation.name} → ${metro.alightingStation.name}`
                        : `${plan.origin_station.name} → ${plan.destination_station.name}`}
                    </div>

                    {metro?.boardingPlatform && (
                      <div className="mt-2 rounded-[10px] bg-[var(--white)]/90 border border-[var(--line)] px-2.5 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-extrabold text-[var(--ink)] inline-flex items-center gap-1">
                            <Layers className="w-3.5 h-3.5 text-[var(--pink)] shrink-0" />
                            <span>{metro.boardingPlatform.floorLabel}</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold text-[var(--white)] ${primaryAccent.solid} shrink-0`}
                          >
                            Platform {metro.boardingPlatform.platformNumber}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-[var(--muted)] leading-snug">
                          Towards <strong className="text-[var(--ink)]">{metro.boardingPlatform.towards}</strong> (
                          {metro.boardingPlatform.directionCompass}) · {metro.boardingPlatform.sideHint}
                        </div>
                      </div>
                    )}

                    <div className="text-[11px] font-semibold text-[var(--muted)] mt-1.5">
                      {plan.destination_station.lift_available ? 'Lift & escalator available' : 'Check station lift at gate'}
                      {metro?.headwayNote ? ` · ${metro.headwayNote}` : ''}
                    </div>
                  </div>
                </div>

                {/* STEP 2B — DISTRICT COURT FLOOR CHANGE */}
                {hasLineSwitch && (
                  <div className="relative">
                    <span
                      className={`absolute -left-[37px] top-0 w-7 h-7 rounded-full ${transferAccent.solid} text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center`}
                    >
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
                    <div
                      className={`rounded-[14px] ${transferAccent.bgSoft} border ${transferAccent.border} px-3.5 py-3 space-y-2.5`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[10.5px] font-extrabold uppercase tracking-wider ${transferAccent.text}`}>
                          Change Metro · District Court
                        </span>
                        {metro?.interchangeTransfer?.separateTicketRequired && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--yellow)] text-[var(--ink)] text-[10px] font-extrabold shrink-0">
                            Separate Ticket
                          </span>
                        )}
                      </div>

                      {metro?.interchangeTransfer ? (
                        <>
                          <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--ink)] bg-[var(--white)] border border-[var(--line)] rounded-[12px] px-3 py-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${primaryAccent.bgSoft} ${primaryAccent.text}`}
                            >
                              {metro.interchangeTransfer.fromFloorLabel}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${transferAccent.bgSoft} ${transferAccent.text}`}
                            >
                              {metro.interchangeTransfer.toFloorLabel}
                            </span>
                          </div>

                          <ol className="m-0 pl-4 space-y-1.5 text-xs font-semibold text-[var(--ink)] leading-snug">
                            {metro.interchangeTransfer.stepByStep.map((stepText, idx) => (
                              <li key={idx}>{stepText}</li>
                            ))}
                          </ol>

                          <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-3 py-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                            <span className="font-bold text-[var(--ink)] truncate">
                              Board <strong>Platform {metro.interchangeTransfer.nextPlatform.platformNumber}</strong> · Towards{' '}
                              <strong>{metro.interchangeTransfer.nextPlatform.towards}</strong>
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="text-xs font-semibold text-[var(--ink)] leading-snug">
                          {metro?.interchangeNote ||
                            plan.interchange_note ||
                            'Get off at District Court and follow the signs to your connecting Metro line.'}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 3 — ALIGHT & EXIT STATION */}
                <div className="relative">
                  <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--green-soft)] text-[var(--green)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                    <DoorOpen className="w-3.5 h-3.5" />
                  </span>
                  <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--green)]">
                        {lang === 'mr' ? 'उतरा आणि बाहेर पडा' : lang === 'hi' ? 'उतरें और बाहर निकलें' : 'Alight & Exit'}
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

                {/* STEP 4 — FINAL DESTINATION (Walk-Only <=350m OR 3-Mode Selector >350m) */}
                <div className="relative">
                  <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--pink)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                    <Flag className="w-3.5 h-3.5" />
                  </span>

                  {isLastMileWalkOnly ? (
                    <div className="rounded-[14px] bg-[var(--blue-soft)]/70 border border-[var(--blue)]/35 px-3.5 py-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--blue)] inline-flex items-center gap-1">
                          <Footprints className="w-3.5 h-3.5" />
                          <span>
                            {lang === 'mr'
                              ? 'थेट एक्झिटमधून चालत जा'
                              : lang === 'hi'
                                ? 'एग्जिट से सीधे पैदल जाएं'
                                : 'Walk Directly from Exit'}
                          </span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--blue)] text-[var(--white)] text-[10.5px] font-extrabold gt-num shrink-0">
                          {formatDistance(walkExitKm, { lang })} · ~{walkExitMin} min
                        </span>
                      </div>

                      <div className="text-xs font-extrabold text-[var(--ink)]">
                        {structuredPlan?.destination?.name || plan.destination_station.name}
                      </div>

                      <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--ink)] leading-snug flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[var(--green)] shrink-0 mt-0.5" />
                        <span>
                          {lastMileWalk?.guidanceNote ||
                            (lang === 'mr'
                              ? 'लिफ्ट किंवा पायऱ्यांनी खाली उतरा — तुमचे ठिकाण स्टेशनच्या बाहेर अगदी जवळ आहे. रिक्षा किंवा बसची गरज नाही.'
                              : lang === 'hi'
                                ? 'लिफ्ट या सीढ़ियों से नीचे उतरें — आपकी मंजिल स्टेशन एग्जिट के पास ही है। ऑटो या बस की जरूरत नहीं।'
                                : 'Take the stairs or lift down — your destination is right outside the station exit. No auto or bus needed.')}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-[14px] bg-[var(--pink-soft)]/50 border border-[var(--pink)]/25 px-3 py-2.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--pink)]">
                          {lang === 'mr'
                            ? 'शेवटचा टप्पा · पर्याय निवडा'
                            : lang === 'hi'
                              ? 'अंतिम चरण · विकल्प चुनें'
                              : 'Reach Destination · Choose Final Mode'}
                        </span>
                        <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                          {formatDistance(effectiveLastMileChoice === 'walk' ? walkExitKm : roadKm, { lang })}
                        </span>
                      </div>

                      <div className="text-xs font-extrabold text-[var(--ink)] -mt-1">
                        {structuredPlan?.destination?.name || plan.destination_station.name}
                      </div>

                      {/* Inline Mode Selector (Hide Walk when >1km; always show PMPML Bus & Fair Auto with ±₹20 range) */}
                      <div className={`grid ${showLastMileWalkChoice ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}>
                        {showLastMileWalkChoice && (
                          <button
                            type="button"
                            onClick={() => handleSelectLastMile('walk')}
                            className={`min-h-[68px] rounded-[12px] border px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                              resolvedLastMileChoice === 'walk'
                                ? 'bg-[var(--blue-soft)] border-[var(--blue)] ring-1 ring-[var(--blue)]'
                                : 'bg-[var(--white)] border-[var(--line)]'
                            }`}
                          >
                            <Footprints className="w-4 h-4 text-[var(--blue)]" />
                            <span className="text-[11.5px] font-extrabold text-[var(--ink)]">
                              {lang === 'mr' ? 'चालत' : lang === 'hi' ? 'पैदल' : 'Walk'}
                            </span>
                            <span className="text-[10.5px] font-bold text-[var(--muted)] gt-num">
                              {formatDistance(walkExitKm, { lang, compact: true })}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleSelectLastMile('bus')}
                          className={`min-h-[68px] rounded-[12px] border px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                            resolvedLastMileChoice === 'bus'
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
                          onClick={() => handleSelectLastMile('auto')}
                          className={`min-h-[68px] rounded-[12px] border px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                            resolvedLastMileChoice === 'auto'
                              ? 'bg-[var(--yellow-soft)] border-[var(--yellow)] ring-2 ring-[var(--yellow)]'
                              : 'bg-[var(--yellow-soft)]/55 border-[var(--yellow)]/60'
                          }`}
                        >
                          <CarFront className="w-4 h-4 text-[var(--ink)]" />
                          <span className="text-[11.5px] font-extrabold text-[var(--ink)]">
                            {lang === 'mr' ? 'योग्य रिक्षा' : lang === 'hi' ? 'सही ऑटो' : 'Fair Auto'}
                          </span>
                          <span className="text-[10.5px] font-extrabold text-[var(--ink)] gt-num leading-tight">
                            ₹{fareInr} (₹{fareApproxMin}–{fareApproxMax})
                          </span>
                        </button>
                      </div>

                      <div className="rounded-[12px] bg-[var(--white)] border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--ink)] leading-snug gt-num space-y-1.5">
                        {resolvedLastMileChoice === 'bus' && topBus ? (
                          <div>
                            PMPML <strong>{topBus.routeNumber}</strong>: {topBus.boardingStopName} →{' '}
                            <strong>{topBus.dropStopName}</strong> (₹{topBus.estimatedFareInr} ·{' '}
                            {formatDistance(topBus.walkToDestinationKm, { lang })} walk).
                          </div>
                        ) : resolvedLastMileChoice === 'auto' ? (
                          <div className="space-y-2">
                            <div>
                              Fair RTA meter: <strong>₹{fareInr}</strong> · Approx range{' '}
                              <strong>₹{fareApproxMin}–₹{fareApproxMax}</strong> ({formatDistance(roadKm, { lang })} · ₹30 first 1.5 km + ₹20/km, +25% only 12AM–5AM).
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleSpeakFareInMarathi(fareInr, roadKm)}
                              className="w-full min-h-[40px] rounded-[10px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-3 py-1.5 text-[11px] font-extrabold text-[var(--ink)] inline-flex items-center justify-center gap-1.5"
                            >
                              <Volume2 className={`w-3.5 h-3.5 ${speakingFare ? 'animate-pulse' : ''}`} />
                              <span>मराठीत भाडे ऐका · Speak Fair Fare in Marathi</span>
                            </button>
                          </div>
                        ) : (
                          <div>
                            Walk <strong>{formatDistance(walkExitKm, { lang })}</strong> (~{walkExitMin} min) to{' '}
                            {structuredPlan?.destination?.name || plan.destination_station.name}.
                          </div>
                        )}

                        {allPmpmlBusNumbers.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-[var(--line)]">
                            <span className="text-[10.5px] font-extrabold text-[var(--green)] mr-0.5">
                              All PMPML buses:
                            </span>
                            {allPmpmlBusNumbers.map((num) => (
                              <span
                                key={num}
                                className="px-2 py-0.5 rounded-md bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green)]/25 text-[10px] font-extrabold gt-num"
                              >
                                {num}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* =================================================================== */}
        {/* MODE 2: DIRECT & 1-TRANSFER PMPML BUS TAB                           */}
        {/* =================================================================== */}
        {selectedTopMode === 'direct_bus' && (
          <section
            role="tabpanel"
            aria-label="Direct PMPML bus options"
            className="gt-card p-4 flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--green)] m-0">
                {lang === 'mr'
                  ? 'PMPML थेट बस मार्ग'
                  : lang === 'hi'
                    ? 'PMPML सीधी बस रूट'
                    : 'PMPML Direct & Transfer Bus'}
              </h2>
              {activeDirectBus && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] text-[10.5px] font-extrabold gt-num">
                  {activeDirectBus.kind === 'direct'
                    ? lang === 'mr'
                      ? 'थेट · बदल नाही'
                      : lang === 'hi'
                        ? 'सीधी · कोई बदलाव नहीं'
                        : 'Direct · No Switch'
                    : lang === 'mr'
                      ? '१ बस बदल'
                      : lang === 'hi'
                        ? '1 बस बदलाव'
                        : '1 Bus Switch'}
                </span>
              )}
            </div>

            {!hasDirectBus || !activeDirectBus ? (
              <div className="rounded-[16px] bg-[var(--cream)] border border-[var(--line)] p-4 text-center space-y-3">
                <BusFront className="w-7 h-7 text-[var(--muted)] mx-auto" />
                <div className="space-y-1">
                  <div className="text-xs font-extrabold text-[var(--ink)]">
                    {lang === 'mr'
                      ? 'या मार्गावर थेट PMPML बस सापडली नाही'
                      : lang === 'hi'
                        ? 'इस रूट पर सीधी PMPML बस नहीं मिली'
                        : 'No direct PMPML bus matched right near both ends'}
                  </div>
                  <p className="text-[11.5px] font-semibold text-[var(--muted)] m-0 leading-snug">
                    {lang === 'mr'
                      ? 'मेट्रो + फीडर बस किंवा योग्य मीटर रिक्षा वापरणे अधिक सोयीचे आहे.'
                      : lang === 'hi'
                        ? 'मेट्रो या सही मीटर ऑटो का विकल्प ज़्यादा तेज़ रहेगा।'
                        : 'Metro or direct Auto / Walk is faster and more reliable for this pair.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {!structuredPlan?.skipMetro && (
                    <button
                      type="button"
                      onClick={() => handleSelectTopMode('metro')}
                      className="min-h-[48px] rounded-[12px] bg-[var(--pink-soft)] border border-[var(--pink)] text-xs font-extrabold text-[var(--ink)]"
                    >
                      {tabLabels.metro}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSelectTopMode('auto_walk')}
                    className="min-h-[48px] rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--yellow)] text-xs font-extrabold text-[var(--ink)]"
                  >
                    {tabLabels.autoWalk}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Route Option Switcher Pills when multiple direct/transfer stop groups exist */}
                {directBusItineraries.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {directBusItineraries.map((itin, idx) => {
                      const active = idx === safeBusIdx;
                      const itinNums =
                        itin.allRouteNumbers && itin.allRouteNumbers.length > 0
                          ? itin.allRouteNumbers
                          : itin.legs[0]?.allRouteNumbers && itin.legs[0].allRouteNumbers.length > 0
                            ? itin.legs[0].allRouteNumbers
                            : [itin.legs[0].routeNumber];
                      const label =
                        itin.kind === 'one_transfer' && itin.legs[1]
                          ? `${itin.legs[0].routeNumber} → ${itin.legs[1].routeNumber}`
                          : itinNums.length > 1
                            ? `${itin.legs[0].boardingStopName} (${itinNums.length} buses)`
                            : `Bus ${itinNums[0]}`;
                      return (
                        <button
                          key={`${itin.kind}-${itin.legs.map((l) => l.routeNumber).join('-')}-${idx}`}
                          type="button"
                          onClick={() => handleSelectDirectBusIdx(idx)}
                          className={`min-h-[40px] px-3 py-1.5 rounded-full border text-xs font-extrabold gt-num transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                            active
                              ? 'bg-[var(--green)] text-[var(--white)] border-[var(--green)]'
                              : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--green-soft)]'
                          }`}
                        >
                          {label} · ₹{itin.totalFareInr}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="relative pl-6 ml-3 border-l-2 border-[var(--line)] flex flex-col gap-3.5">
                  {/* BUS STEP 1 — REACH BOARDING STOP */}
                  <div className="relative">
                    <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                      <Footprints className="w-3.5 h-3.5" />
                    </span>
                    <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                          {activeDirectBus.walkToFirstStopKm <= 0.35
                            ? lang === 'mr'
                              ? 'थांब्यापर्यंत चालत जा'
                              : lang === 'hi'
                                ? 'बस स्टॉप तक पैदल जाएं'
                                : 'Walk to Bus Stop'
                            : lang === 'mr'
                              ? 'जवळचा बस थांबा'
                              : lang === 'hi'
                                ? 'नज़दीकी बस स्टॉप'
                                : 'Nearest Bus Stop'}
                        </span>
                        <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                          {formatDistance(activeDirectBus.walkToFirstStopKm, { lang })} · ~
                          {activeDirectBus.walkToFirstStopMin} min
                        </span>
                      </div>
                      <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5">
                        {activeDirectBus.legs[0].boardingStopName}
                      </div>
                    </div>
                  </div>

                  {/* BUS STEP 2 — BOARD ANY MATCHING DIRECT PMPML BUS (GROUPED CHIPS) */}
                  <div className="relative">
                    <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--green)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                      <BusFront className="w-3.5 h-3.5" />
                    </span>
                    <div className="rounded-[14px] bg-[var(--green-soft)] border border-[var(--green)]/35 px-3 py-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--green)] text-[var(--white)] text-[11px] font-extrabold gt-num">
                          {activeDirectBusNumbers.length > 1
                            ? lang === 'mr'
                              ? `${activeDirectBusNumbers.length} थेट PMPML बसेस`
                              : lang === 'hi'
                                ? `${activeDirectBusNumbers.length} सीधी PMPML बसें`
                                : `${activeDirectBusNumbers.length} Direct PMPML Buses`
                            : `PMPML ${activeDirectBus.legs[0].routeNumber}`}
                        </span>
                        <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                          {activeDirectBus.legs[0].stopsCount} stops · ~{activeDirectBus.legs[0].estimatedRideMin} min · ₹
                          {activeDirectBus.legs[0].estimatedFareInr}
                        </span>
                      </div>
                      <div className="text-xs font-extrabold text-[var(--ink)]">
                        {activeDirectBus.legs[0].boardingStopName} → {activeDirectBus.legs[0].dropStopName}
                      </div>

                      {/* All Matching PMPML Bus Numbers as Scannable Chips */}
                      <div className="rounded-[10px] bg-[var(--white)] border border-[var(--green)]/25 p-2 space-y-1.5">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--green)]">
                          {lang === 'mr'
                            ? 'यापैकी कोणतीही बस पकडा'
                            : lang === 'hi'
                              ? 'इनमें से कोई भी बस पकड़ें'
                              : 'Board any of these buses'}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeDirectBusNumbers.map((num) => (
                            <span
                              key={num}
                              className="px-2 py-0.5 rounded-md bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green)]/30 text-[11px] font-extrabold gt-num"
                            >
                              {num}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="text-[11px] font-semibold text-[var(--muted)]">
                        {activeDirectBus.legs[0].frequencyText}
                        {activeDirectBus.legs[0].isAc ? ' · AC / e-Bus (Same PMPML fare)' : ''}
                      </div>
                    </div>
                  </div>

                  {/* BUS STEP 2B — OPTIONAL 1-TRANSFER HUB */}
                  {activeDirectBus.kind === 'one_transfer' && activeDirectBus.legs[1] && (
                    <>
                      <div className="relative">
                        <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--orange)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                        </span>
                        <div className="rounded-[14px] bg-[var(--yellow-soft)] border border-[var(--orange)]/40 px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--orange-ink)]">
                              {lang === 'mr'
                                ? 'बस बदला'
                                : lang === 'hi'
                                  ? 'बस बदलें'
                                  : 'Switch Bus at Hub'}
                            </span>
                            <span className="text-[11px] font-bold text-[var(--ink)] gt-num">
                              ~5–8 min wait
                            </span>
                          </div>
                          <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5">
                            {activeDirectBus.transferStopName || activeDirectBus.legs[1].boardingStopName}
                          </div>
                        </div>
                      </div>

                      <div className="relative">
                        <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--green)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                          <BusFront className="w-3.5 h-3.5" />
                        </span>
                        <div className="rounded-[14px] bg-[var(--green-soft)] border border-[var(--green)]/35 px-3 py-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-[var(--green)] text-[var(--white)] text-[11px] font-extrabold gt-num">
                              PMPML {activeDirectBus.legs[1].routeNumber}
                            </span>
                            <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                              {activeDirectBus.legs[1].stopsCount} stops · ~{activeDirectBus.legs[1].estimatedRideMin} min · ₹
                              {activeDirectBus.legs[1].estimatedFareInr}
                            </span>
                          </div>
                          <div className="text-xs font-extrabold text-[var(--ink)]">
                            {activeDirectBus.legs[1].boardingStopName} → {activeDirectBus.legs[1].dropStopName}
                          </div>
                          <div className="text-[11px] font-semibold text-[var(--muted)]">
                            {activeDirectBus.legs[1].frequencyText}
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {/* BUS STEP 3 — REACH DESTINATION */}
                  <div className="relative">
                    <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--pink)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                      <Flag className="w-3.5 h-3.5" />
                    </span>
                    <div className="rounded-[14px] bg-[var(--pink-soft)]/50 border border-[var(--pink)]/25 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--pink)]">
                          {activeDirectBus.walkFromLastStopKm <= 0.35
                            ? lang === 'mr'
                              ? 'थांब्यावरून चालत जा'
                              : lang === 'hi'
                                ? 'स्टॉप से पैदल पहुंचें'
                                : 'Walk to Destination'
                            : lang === 'mr'
                              ? 'शेवटचे अंतर'
                              : lang === 'hi'
                                ? 'अंतिम दूरी'
                                : 'Reach Destination'}
                        </span>
                        <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                          {formatDistance(activeDirectBus.walkFromLastStopKm, { lang })} · ~
                          {activeDirectBus.walkFromLastStopMin} min
                        </span>
                      </div>
                      <div className="text-xs font-extrabold text-[var(--ink)] mt-0.5">
                        {structuredPlan?.destination?.name || plan.destination_station.name}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-[12px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)] leading-snug">
                  {lang === 'mr'
                    ? 'PMPML अधिकृत तिकीट दर: ०–५ किमी ₹१०, ५–१० किमी ₹२० (साधी व AC बस समान दर). कंडक्टरकडे UPI किंवा रोख तिकीट काढा.'
                    : lang === 'hi'
                      ? 'PMPML आधिकारिक किराया: 0–5 किमी ₹10, 5–10 किमी ₹20 (साधारण और AC बस समान दर)। कंडक्टर को UPI या नकद दें।'
                      : 'Official PMPML fare: ₹10 (0–5 km), ₹20 (5–10 km), uniform across regular & AC/e-Buses. Pay conductor via UPI or cash.'}
                </div>
              </>
            )}
          </section>
        )}

        {/* =================================================================== */}
        {/* MODE 3: DIRECT AUTO / WALK TAB                                      */}
        {/* =================================================================== */}
        {selectedTopMode === 'auto_walk' && (
          <section
            role="tabpanel"
            aria-label="Direct walk and fair meter auto options"
            className="gt-card p-4 flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--muted)] m-0">
                {directPrefersWalk
                  ? lang === 'mr'
                    ? 'थेट चालत आणि योग्य रिक्षा पर्याय'
                    : lang === 'hi'
                      ? 'सीधा पैदल और सही ऑटो विकल्प'
                      : 'Direct Walk & Pune RTA Fair Auto'
                  : lang === 'mr'
                    ? 'पुणे आरटीए योग्य रिक्षा भाडे'
                    : lang === 'hi'
                      ? 'पुणे आरटीए सही ऑटो किराया'
                      : 'Direct Pune RTA Fair Meter Auto'}
              </h2>
            </div>

            {/* Direct Pedestrian Walk Card (Shown FIRST only when <=350m; hidden when >1km) */}
            {showDirectWalkCard && directPrefersWalk && (
              <div className="rounded-[16px] border p-3.5 space-y-2 bg-[var(--blue-soft)]/75 border-[var(--blue)] ring-1 ring-[var(--blue)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--blue)]">
                    <Footprints className="w-4 h-4" />
                    <span>
                      {lang === 'mr'
                        ? 'थेट चालत मार्ग'
                        : lang === 'hi'
                          ? 'सीधा पैदल मार्ग'
                          : 'Direct Walk'}
                    </span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--blue)] text-[var(--white)] text-[11px] font-extrabold gt-num">
                    {lang === 'mr' ? 'मोफत' : lang === 'hi' ? 'मुफ़्त' : 'Free'} · ~{directWalkMin} min
                  </span>
                </div>

                <div className="text-xs font-extrabold text-[var(--ink)]">
                  {structuredPlan?.origin?.label || plan.origin_station.name} →{' '}
                  {structuredPlan?.destination?.name || plan.destination_station.name} (
                  {formatDistance(directWalkKm, { lang })})
                </div>

                <div className="text-[11.5px] font-semibold text-[var(--muted)] leading-snug">
                  {directAutoWalk?.walk.guidanceNote ||
                    (lang === 'mr'
                      ? '३५० मीटरच्या आतच आहे — चालत जाणे सर्वात सोपे आणि जलद आहे.'
                      : lang === 'hi'
                        ? '350 मीटर के भीतर है — पैदल जाना सबसे आसान और तेज़ है।'
                        : 'Under 350 m — walking is the quickest, zero-wait way to get there.')}
                </div>
              </div>
            )}

            {/* Official Pune RTA Fair Meter Auto Card (with Exact Meter + ±₹20 Approx Range Floored at ₹30) */}
            <div className="rounded-[16px] bg-[var(--yellow-soft)] border border-[var(--yellow)] overflow-hidden">
              <div className="bg-[var(--yellow)] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--ink)]">
                  <CarFront className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'mr'
                      ? `₹${directAutoFareInr} योग्य मीटर भाडे`
                      : lang === 'hi'
                        ? `₹${directAutoFareInr} सही मीटर किराया`
                        : `₹${directAutoFareInr} Fair Meter Fare`}
                  </span>
                </span>
                <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num shrink-0">
                  {formatDistance(directAutoKm, { lang })} · ~{directAutoMin} min
                </span>
              </div>

              <div className="p-3.5 space-y-2.5 bg-[var(--white)]">
                {/* Explicit Approx Range Box (Calculated ± ₹20, floored at ₹30 RTA min) */}
                <div className="rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--ink)]">
                    {lang === 'mr'
                      ? 'अंदाजे रिक्षा खर्च (±₹२० फरक)'
                      : lang === 'hi'
                        ? 'अनुमानित ऑटो खर्च (±₹20 अंतर)'
                        : 'Approx Auto Cost (±₹20 buffer)'}
                  </span>
                  <span className="text-sm font-extrabold text-[var(--ink)] gt-num shrink-0">
                    ₹{directAutoApproxMin}–₹{directAutoApproxMax}
                  </span>
                </div>

                <div className="text-xs font-semibold text-[var(--ink)] leading-snug">
                  {directAutoWalk?.auto.nightRuleNote ||
                    'Pune RTA official meter: ₹30 first 1.5 km, ₹20/km after, +25% night surcharge only 12AM–5AM.'}
                </div>

                <button
                  type="button"
                  onClick={() => void handleSpeakFareInMarathi(directAutoFareInr, directAutoKm)}
                  className="w-full min-h-[48px] rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-3 py-2 text-xs font-extrabold text-[var(--ink)] inline-flex items-center justify-center gap-2 hover:brightness-[0.98] active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]"
                >
                  <Volume2 className={`w-4 h-4 ${speakingFare ? 'animate-pulse' : ''}`} />
                  <span>मराठीत भाडे ऐका · Speak Fair Fare in Marathi</span>
                </button>
              </div>
            </div>

            {/* Secondary Walk Option (only shown if 350m–1.0km; never shown for long 3–5km rides) */}
            {showDirectWalkCard && !directPrefersWalk && (
              <div className="rounded-[16px] border p-3.5 space-y-1.5 bg-[var(--cream)] border-[var(--line)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--blue)]">
                    <Footprints className="w-4 h-4" />
                    <span>
                      {lang === 'mr'
                        ? 'चालत पर्याय'
                        : lang === 'hi'
                          ? 'पैदल विकल्प'
                          : 'Optional Walk'}
                    </span>
                  </span>
                  <span className="text-xs font-extrabold text-[var(--ink)] gt-num">
                    {formatDistance(directWalkKm, { lang })} · ~{directWalkMin} min
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-[var(--muted)] leading-snug">
                  {lang === 'mr'
                    ? 'अंतर ३५० मीटरपेक्षा जास्त असल्याने रिक्षा किंवा बस अधिक सोयीची ठरेल.'
                    : lang === 'hi'
                      ? 'दूरी 350 मीटर से ज़्यादा है, इसलिए ऑटो या बस ज़्यादा आरामदायक होगी।'
                      : 'Over 350 m — Auto or PMPML bus is more comfortable, though walkable.'}
                </div>
              </div>
            )}
          </section>
        )}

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
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-3.5 grid grid-cols-2 gap-2.5 lg:flex lg:justify-end lg:gap-3">
        <button
          type="button"
          onClick={handleViewOnMap}
          className="gt-btn gt-btn-secondary text-xs font-extrabold lg:w-[240px]"
        >
          <MapIcon className="w-4 h-4 text-[var(--blue)]" />
          <span>{t.d2dViewOnMapBtn}</span>
        </button>
        <button
          type="button"
          onClick={handleStartTrip}
          className="gt-btn gt-btn-pink text-xs font-extrabold lg:w-[240px]"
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
          <div className="gt-card bg-[var(--white)] w-full max-w-[380px] lg:max-w-[560px] p-5 lg:p-6 flex flex-col gap-3">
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
