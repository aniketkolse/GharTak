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
  ExternalLink,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { speakWithGeminiOrBrowser, stopActiveSpeech } from '../lib/audio';
import { formatDistance } from '../lib/distance';
import type { BusLegLiveSchedule, DoorToDoorPlan, GoalRouteOption, TopRouteMode } from '../types/doorToDoor';

type DirectBusSubTab = 'direct' | 'switch';
type FirstMileChoice = 'bus' | 'switch_bus' | 'auto';
type LastMileChoice = 'walk' | 'bus' | 'switch_bus' | 'auto';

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
    textScale,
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

  const getWinningTopMode = (
    sp?: DoorToDoorPlan | null
  ): TopRouteMode =>
    sp?.goalOptions?.find((o) => o.isWinner)?.mode ||
    sp?.recommendedTopMode ||
    (sp?.skipMetro ? 'auto_walk' : 'metro');

  const initialTopMode: TopRouteMode =
    latestTripResult?.preferredTopMode || getWinningTopMode(latestTripResult?.structuredPlan);

  const initialFirstMile: FirstMileChoice =
    latestTripResult?.preferredFirstMile ||
    ((latestTripResult?.structuredPlan?.firstMile?.buses?.length ?? 0) > 0 ? 'bus' : 'auto');

  const narrowLastMileMode = (
    raw?: 'walk' | 'bus' | 'auto' | 'metro',
    hasBuses = false
  ): LastMileChoice =>
    raw === 'walk' || raw === 'bus' || raw === 'auto' ? raw : hasBuses ? 'bus' : 'auto';

  const initialLastMile: LastMileChoice =
    latestTripResult?.structuredPlan?.lastMileWalk?.walkOnly
      ? 'walk'
      : latestTripResult?.preferredLastMile ||
        narrowLastMileMode(
          latestTripResult?.structuredPlan?.modeRecommendation?.recommendedMode,
          (latestTripResult?.structuredPlan?.pmpmlOption?.matches?.length ?? 0) > 0
        );

  const initialDirectBusList =
    latestTripResult?.structuredPlan?.directBusOption?.directItineraries ??
    (latestTripResult?.structuredPlan?.directBusOption?.itineraries ?? []).filter(
      (it) => it.kind === 'direct'
    );
  const initialDirectBusSubTab: DirectBusSubTab =
    latestTripResult?.preferredDirectBusTab ||
    (initialDirectBusList.length > 0 ? 'direct' : 'switch');

  const [selectedTopMode, setSelectedTopMode] = useState<TopRouteMode>(initialTopMode);
  const [selectedDirectBusSubTab, setSelectedDirectBusSubTab] =
    useState<DirectBusSubTab>(initialDirectBusSubTab);
  const [selectedFirstMile, setSelectedFirstMile] = useState<FirstMileChoice>(initialFirstMile);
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
      latestTripResult.preferredTopMode || getWinningTopMode(latestTripResult.structuredPlan);
    const nextFirst: FirstMileChoice =
      latestTripResult.preferredFirstMile ||
      ((latestTripResult.structuredPlan?.firstMile?.buses?.length ?? 0) > 0 ? 'bus' : 'auto');
    const nextLastMile: LastMileChoice =
      latestTripResult.structuredPlan?.lastMileWalk?.walkOnly
        ? 'walk'
        : latestTripResult.preferredLastMile ||
          narrowLastMileMode(
            latestTripResult.structuredPlan?.modeRecommendation?.recommendedMode,
            (latestTripResult.structuredPlan?.pmpmlOption?.matches?.length ?? 0) > 0
          );
    const nextDirectOnly =
      latestTripResult.structuredPlan?.directBusOption?.directItineraries ??
      (latestTripResult.structuredPlan?.directBusOption?.itineraries ?? []).filter(
        (it) => it.kind === 'direct'
      );
    const nextBusSubTab: DirectBusSubTab =
      latestTripResult.preferredDirectBusTab || (nextDirectOnly.length > 0 ? 'direct' : 'switch');
    setSelectedTopMode(nextTop);
    setSelectedDirectBusSubTab(nextBusSubTab);
    setSelectedFirstMile(nextFirst);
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
  const firstMileTransferBuses = firstMile?.transferBuses ?? [];
  const topFirstTransfer = firstMileTransferBuses[0] ?? null;
  const lastMileWalk = structuredPlan?.lastMileWalk ?? null;
  const isLastMileWalkOnly = Boolean(lastMileWalk?.walkOnly);
  const effectiveLastMileChoice: LastMileChoice = isLastMileWalkOnly ? 'walk' : selectedChoice;

  const allPmpmlMatches = structuredPlan?.pmpmlOption?.matches ?? [];
  const lastMileTransferBuses = structuredPlan?.pmpmlOption?.transferMatches ?? [];
  const topLastTransfer = lastMileTransferBuses[0] ?? null;
  const allPmpmlBusNumbers = Array.from(new Set(allPmpmlMatches.map((b) => b.routeNumber)));
  const topBus = allPmpmlMatches[0] ?? null;
  const autoOpt = structuredPlan?.autoOption ?? null;
  const combinedFares = structuredPlan?.combinedFares ?? null;

  const directBusOption = structuredPlan?.directBusOption ?? null;
  const directBusItineraries = directBusOption?.itineraries ?? [];
  const directOnlyItineraries =
    directBusOption?.directItineraries ??
    directBusItineraries.filter((it) => it.kind === 'direct');
  const transferOnlyItineraries =
    directBusOption?.transferItineraries ??
    directBusItineraries.filter((it) => it.kind === 'one_transfer');

  const hasAnyDirectOrSwitchBus =
    directOnlyItineraries.length > 0 || transferOnlyItineraries.length > 0;
  const hasDirectBus = Boolean(directBusOption?.available && hasAnyDirectOrSwitchBus);

  const visibleDirectBusList =
    selectedDirectBusSubTab === 'switch' ? transferOnlyItineraries : directOnlyItineraries;
  const subTabGlobalOffset =
    selectedDirectBusSubTab === 'switch' ? directOnlyItineraries.length : 0;

  const rawLocalIdx = selectedDirectBusIdx - subTabGlobalOffset;
  const safeLocalBusIdx =
    rawLocalIdx >= 0 && rawLocalIdx < visibleDirectBusList.length ? rawLocalIdx : 0;
  const activeDirectBus = visibleDirectBusList[safeLocalBusIdx] ?? null;
  const safeBusIdx = activeDirectBus ? subTabGlobalOffset + safeLocalBusIdx : 0;

  // For the top tab preview badge, prefer the primary direct bus (or switch bus if 0 direct)
  const previewDirectBus = directOnlyItineraries[0] ?? transferOnlyItineraries[0] ?? null;
  const previewDirectBusNumbers = previewDirectBus
    ? previewDirectBus.allRouteNumbers && previewDirectBus.allRouteNumbers.length > 0
      ? previewDirectBus.allRouteNumbers
      : previewDirectBus.legs[0]?.allRouteNumbers && previewDirectBus.legs[0].allRouteNumbers.length > 0
        ? previewDirectBus.legs[0].allRouteNumbers
        : [previewDirectBus.legs[0].routeNumber]
    : [];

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
  const resolvedLastMileChoice: LastMileChoice = (() => {
    if (isLastMileWalkOnly) return 'walk';
    if (!showLastMileWalkChoice && effectiveLastMileChoice === 'walk') {
      return topBus ? 'bus' : 'auto';
    }
    if (effectiveLastMileChoice === 'bus' && !topBus) {
      return topLastTransfer ? 'switch_bus' : 'auto';
    }
    if (effectiveLastMileChoice === 'switch_bus' && !topLastTransfer) {
      return topBus ? 'bus' : 'auto';
    }
    return effectiveLastMileChoice;
  })();

  const firstMileAutoInr = firstMile?.estimatedAutoInr ?? 30;
  const firstMileAutoMin = firstMile?.estimatedAutoApproxMinInr ?? Math.max(30, firstMileAutoInr - 20);
  const firstMileAutoMax = firstMile?.estimatedAutoApproxMaxInr ?? firstMileAutoInr + 20;
  const firstMileWalkFeasible = Boolean(firstMile && !firstMile.walkOnly && firstMile.distanceKm <= 1.0);
  const resolvedFirstMileChoice: FirstMileChoice = firstMile?.walkOnly
    ? 'auto'
    : firstMileBuses.length > 0
      ? selectedFirstMile === 'auto'
        ? 'auto'
        : 'bus'
      : selectedFirstMile === 'switch_bus' && firstMileTransferBuses.length > 0
        ? 'switch_bus'
        : 'auto';
  const topFirstBus = firstMileBuses[0] ?? null;

  const directWalkKm = directAutoWalk?.walk.distanceKm ?? roadKm;
  const directWalkMin = directAutoWalk?.walk.durationMin ?? Math.max(1, Math.round(directWalkKm * 12));
  const directAutoFareInr = directAutoWalk?.auto.finalFareInr ?? fareInr;
  const directAutoApproxMin =
    directAutoWalk?.auto.approxMinInr ?? Math.max(30, directAutoFareInr - 20);
  const directAutoApproxMax =
    directAutoWalk?.auto.approxMaxInr ?? directAutoFareInr + 20;
  const directAutoKm = directAutoWalk?.auto.distanceKm ?? roadKm;
  const directAutoMin = directAutoWalk?.auto.durationMin ?? Math.max(4, Math.round(directAutoKm * 3.5));
  const directPrefersWalk = Boolean(directAutoWalk?.preferWalk && directWalkKm <= 0.35);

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
      : resolvedFirstMileChoice === 'bus' && topFirstBus
        ? Math.max(4, Math.round((topFirstBus.estimatedRideMin ?? firstMile.distanceKm * 3.8) + 3))
        : resolvedFirstMileChoice === 'switch_bus' && topFirstTransfer
          ? topFirstTransfer.totalDurationMin
          : Math.max(4, Math.round(firstMile.distanceKm * 3.5));

  const firstMileEffectiveFare = !firstMile || firstMile.walkOnly
    ? 0
    : resolvedFirstMileChoice === 'bus' && topFirstBus
      ? topFirstBus.estimatedFareInr
      : resolvedFirstMileChoice === 'switch_bus' && topFirstTransfer
        ? topFirstTransfer.totalFareInr
        : firstMileAutoInr;

  const lastMileEffectiveFare = isLastMileWalkOnly
    ? 0
    : resolvedLastMileChoice === 'walk'
      ? 0
      : resolvedLastMileChoice === 'bus' && topBus
        ? topBus.estimatedFareInr
        : resolvedLastMileChoice === 'switch_bus' && topLastTransfer
          ? topLastTransfer.totalFareInr
          : fareInr;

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
          : resolvedLastMileChoice === 'switch_bus' && topLastTransfer
            ? topLastTransfer.totalDurationMin
            : autoOpt?.durationMin ?? 6);

  const metroTotalDistanceKm =
    (firstMile?.distanceKm ?? 0) +
    (metro ? Math.max(1.2, (metro.stopsCount || 1) * 1.15) : 0) +
    (resolvedLastMileChoice === 'walk' ? walkExitKm : roadKm);

  const metroTotalFareNum =
    firstMileEffectiveFare + (metro?.estimatedMetroFareInr ?? 20) + lastMileEffectiveFare;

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
    nextLastMile: LastMileChoice = resolvedLastMileChoice,
    nextBusIdx: number = safeBusIdx,
    nextFirstMile: FirstMileChoice = resolvedFirstMileChoice,
    nextBusSubTab: DirectBusSubTab = selectedDirectBusSubTab
  ) => {
    setLatestTripResult({
      ...latestTripResult,
      preferredTopMode: nextTopMode,
      preferredDirectBusTab: nextBusSubTab,
      preferredFirstMile: nextFirstMile,
      preferredLastMile: nextLastMile,
      selectedDirectBusIndex: nextBusIdx,
    });
  };

  const handleSelectTopMode = (mode: TopRouteMode) => {
    setSelectedTopMode(mode);
    persistSelection(
      mode,
      resolvedLastMileChoice,
      safeBusIdx,
      resolvedFirstMileChoice,
      selectedDirectBusSubTab
    );
  };

  const handleSelectDirectBusSubTab = (subTab: DirectBusSubTab) => {
    const nextGlobalIdx = subTab === 'switch' ? directOnlyItineraries.length : 0;
    setSelectedDirectBusSubTab(subTab);
    setSelectedDirectBusIdx(nextGlobalIdx);
    persistSelection(
      'direct_bus',
      resolvedLastMileChoice,
      nextGlobalIdx,
      resolvedFirstMileChoice,
      subTab
    );
  };

  const handleSelectFirstMile = (choice: FirstMileChoice) => {
    setSelectedFirstMile(choice);
    persistSelection(
      selectedTopMode,
      resolvedLastMileChoice,
      safeBusIdx,
      choice,
      selectedDirectBusSubTab
    );
  };

  const handleSelectLastMile = (choice: LastMileChoice) => {
    setSelectedChoice(choice);
    persistSelection(
      selectedTopMode,
      choice,
      safeBusIdx,
      resolvedFirstMileChoice,
      selectedDirectBusSubTab
    );
  };

  const handleSelectDirectBusIdx = (globalIdx: number) => {
    setSelectedDirectBusIdx(globalIdx);
    persistSelection(
      'direct_bus',
      resolvedLastMileChoice,
      globalIdx,
      resolvedFirstMileChoice,
      selectedDirectBusSubTab
    );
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

  const handleSpeakFare = async (
    amountInr: number,
    approxMinInr: number,
    approxMaxInr: number,
    distKm: number
  ) => {
    if (speakingFare) return;
    setSpeakingFare(true);
    try {
      const distTextMr =
        distKm < 1 ? `${Math.round(distKm * 1000)} मीटर` : `${distKm.toFixed(1)} किलोमीटर`;
      const distTextHi =
        distKm < 1 ? `${Math.round(distKm * 1000)} मीटर` : `${distKm.toFixed(1)} किलोमीटर`;
      const distTextEn =
        distKm < 1 ? `${Math.round(distKm * 1000)} meters` : `${distKm.toFixed(1)} kilometers`;

      const spokenText =
        lang === 'mr'
          ? `पुणे आरटीए नियमाप्रमाणे ${distTextMr} अंतराचे रिक्षा मीटर भाडे ${amountInr} रुपये आहे, आणि अंदाजे भाडे ${approxMinInr} ते ${approxMaxInr} रुपये राहील. पहिले दीड किलोमीटर ३० रुपये आणि त्यानंतर २० रुपये प्रति किलोमीटर. रात्री १२ ते पहाटे ५ या वेळेतच २५ टक्के जादा भाडे लागू असते.`
          : lang === 'hi'
            ? `पुणे आरटीए नियमों के अनुसार ${distTextHi} की दूरी का असली मीटर ऑटो किराया ${amountInr} रुपये है, और अनुमानित किराया ${approxMinInr} से ${approxMaxInr} रुपये रहेगा। पहले 1.5 किलोमीटर के लिए 30 रुपये और उसके बाद 20 रुपये प्रति किलोमीटर है, तथा रात 12 से सुबह 5 बजे तक ही 25 प्रतिशत अतिरिक्त शुल्क लागू होता है।`
            : `Under Pune RTA meter rules, the exact auto fare for ${distTextEn} is ${amountInr} rupees, with an approximate fare of ${approxMinInr} to ${approxMaxInr} rupees. Base fare is 30 rupees for the first 1.5 kilometers and 20 rupees per kilometer after, with a 25 percent night surcharge only from 12 AM to 5 AM.`;

      await speakWithGeminiOrBrowser({
        text: spokenText,
        lang,
      });
    } finally {
      setSpeakingFare(false);
    }
  };

  const speakFareLabel =
    lang === 'mr' ? 'योग्य भाडे ऐका' : lang === 'hi' ? 'सही किराया सुनें' : 'Speak Fair Fare';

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
    persistSelection(selectedTopMode, effectiveLastMileChoice, safeBusIdx, resolvedFirstMileChoice);
    setSelectedStationId(alightingId);
    navigate('/map');
  };

  const handleStartTrip = () => {
    persistSelection(selectedTopMode, effectiveLastMileChoice, safeBusIdx, resolvedFirstMileChoice);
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
  };

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Crisp Executive Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-2.5 flex items-center justify-between gap-2">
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
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3 flex flex-col gap-3">
        {/* Closed Station Warning Banner (GharTak Verified Local Data) */}
        {isClosedRedirect && selectedTopMode === 'metro' && (
          <div className="rounded-[16px] bg-[var(--yellow-soft)] text-[var(--ink)] border border-[var(--orange)] px-3.5 py-2.5 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--orange-ink)] shrink-0" />
            <div className="text-xs font-extrabold leading-snug">
              {metro?.closedStationWarnings[0] || plan.origin_station.warning}
            </div>
          </div>
        )}

        {/* Goal-Tagged Route Comparison Strip (2–3 compact cards, or 2 large 56px+ pills in Extra Help) */}
        {(() => {
          const isExtraHelpMode = textScale === 'lg';
          const fallbackOptions: GoalRouteOption[] = [];
          if (!structuredPlan?.skipMetro) {
            fallbackOptions.push({
              id: 'metro',
              tag: recommendedTopMode === 'metro' ? 'best_overall' : 'fastest_metro',
              mode: 'metro',
              metroLines: linesUsed.filter(
                (l): l is 'pink' | 'purple' | 'aqua' =>
                  l === 'pink' || l === 'purple' || l === 'aqua'
              ),
              usesBus: firstMileBuses.length > 0 || allPmpmlMatches.length > 0,
              usesWalk: Boolean(firstMile?.walkOnly || isLastMileWalkOnly),
              usesAuto: firstMileBuses.length === 0 || allPmpmlMatches.length === 0,
              totalDurationMin: metroTotalMinutes,
              totalFareInr: metroTotalFareNum,
              totalWalkKm: lastMileWalk?.distanceKm ?? 0.5,
              transfers: (firstMileBuses.length > 0 ? 1 : 0) + (allPmpmlMatches.length > 0 ? 1 : 0),
              isWinner: recommendedTopMode === 'metro',
              isLeastWalking: recommendedTopMode === 'metro',
            });
          }
          if (hasDirectBus && previewDirectBus) {
            fallbackOptions.push({
              id: 'direct_bus',
              tag: recommendedTopMode === 'direct_bus' ? 'best_overall' : 'zero_transfers',
              mode: 'direct_bus',
              subTab: previewDirectBus.kind === 'one_transfer' ? 'switch' : 'direct',
              usesBus: true,
              usesWalk: true,
              usesAuto: false,
              totalDurationMin: previewDirectBus.totalDurationMin,
              totalFareInr: previewDirectBus.totalFareInr,
              totalWalkKm: previewDirectBus.walkToFirstStopKm + previewDirectBus.walkFromLastStopKm,
              transfers: previewDirectBus.kind === 'one_transfer' ? 1 : 0,
              isWinner: recommendedTopMode === 'direct_bus',
              isLeastWalking: recommendedTopMode === 'direct_bus',
            });
          }
          fallbackOptions.push({
            id: 'auto_walk',
            tag: recommendedTopMode === 'auto_walk' ? 'best_overall' : 'direct_auto',
            mode: 'auto_walk',
            usesBus: false,
            usesWalk: directPrefersWalk,
            usesAuto: !directPrefersWalk,
            totalDurationMin: directPrefersWalk ? directWalkMin : directAutoMin,
            totalFareInr: directPrefersWalk ? 0 : directAutoFareInr,
            totalWalkKm: directPrefersWalk ? directWalkKm : 0,
            transfers: 0,
            isWinner: recommendedTopMode === 'auto_walk',
          });

          const stripOptions =
            structuredPlan?.goalOptions && structuredPlan.goalOptions.length >= 2
              ? structuredPlan.goalOptions
              : fallbackOptions;

          const getModeTitle = (opt: GoalRouteOption): string => {
            if (opt.mode === 'metro') return tabLabels.metro;
            if (opt.mode === 'direct_bus') {
              return opt.transfers > 0 || opt.subTab === 'switch'
                ? lang === 'mr'
                  ? 'बस बदल'
                  : lang === 'hi'
                    ? 'बस बदलें'
                    : 'Bus Switch'
                : lang === 'mr'
                  ? 'थेट बस'
                  : lang === 'hi'
                    ? 'सीधी बस'
                    : 'Direct Bus';
            }
            return directPrefersWalk ? tabLabels.autoWalk : t.goalDirectAuto;
          };

          const renderClassicModeLogo = (opt: GoalRouteOption, sizeClass = 'w-5 h-5') => {
            if (opt.mode === 'metro') {
              return <TrainFront className={`${sizeClass} text-[var(--pink)]`} />;
            }
            if (opt.mode === 'direct_bus') {
              return <BusFront className={`${sizeClass} text-[var(--green)]`} />;
            }
            if (opt.usesWalk) {
              return <Footprints className={`${sizeClass} text-[var(--blue)]`} />;
            }
            return <CarFront className={`${sizeClass} text-[var(--ink)]`} />;
          };

          const handleSelectGoalOption = (opt: GoalRouteOption) => {
            // Layer 2 Frontend Guard: switches purely in-memory with 0 /api/plan re-fetches
            // and atomically persists mode + bus sub-tab so the Live Map switches immediately.
            const nextSubTab: DirectBusSubTab =
              opt.mode === 'direct_bus' && opt.subTab ? opt.subTab : selectedDirectBusSubTab;
            const nextBusIdx =
              opt.mode === 'direct_bus' && opt.subTab
                ? opt.subTab === 'switch'
                  ? directOnlyItineraries.length
                  : 0
                : safeBusIdx;
            setSelectedTopMode(opt.mode);
            if (opt.mode === 'direct_bus' && opt.subTab) {
              setSelectedDirectBusSubTab(opt.subTab);
              setSelectedDirectBusIdx(nextBusIdx);
            }
            persistSelection(
              opt.mode,
              resolvedLastMileChoice,
              nextBusIdx,
              resolvedFirstMileChoice,
              nextSubTab
            );
          };

          if (isExtraHelpMode) {
            const leastWalkingOpt =
              stripOptions.find((o) => o.isLeastWalking) ??
              stripOptions.find((o) => o.mode !== 'auto_walk') ??
              stripOptions[0];
            const directAutoOpt =
              stripOptions.find((o) => o.mode === 'auto_walk') ?? stripOptions[stripOptions.length - 1];
            const extraHelpPair = [
              { opt: leastWalkingOpt, label: getModeTitle(leastWalkingOpt), isRecommended: true },
              { opt: directAutoOpt, label: getModeTitle(directAutoOpt), isRecommended: false },
            ].filter(
              (item, idx, arr) =>
                Boolean(item.opt) && arr.findIndex((x) => x.opt?.id === item.opt?.id) === idx
            );

            return (
              <div
                role="tablist"
                aria-label={
                  lang === 'mr'
                    ? 'प्रवासाचा पर्याय निवडा'
                    : lang === 'hi'
                      ? 'यात्रा विकल्प चुनें'
                      : 'Choose travel option'
                }
                className="grid grid-cols-2 gap-2.5 items-stretch"
              >
                {extraHelpPair.map(({ opt, label, isRecommended }) => {
                  const isActive = selectedTopMode === opt.mode;
                  const cardClasses = isRecommended
                    ? isActive
                      ? 'bg-[var(--pink-soft)] border-[var(--pink)] ring-2 ring-[var(--pink)] shadow-[var(--shadow-sm)]'
                      : 'bg-[var(--pink-soft)] border-[var(--pink)] hover:bg-[var(--pink-soft)]'
                    : isActive
                      ? 'bg-[var(--blue-soft)] border-[var(--nav-blue)] ring-2 ring-[var(--nav-blue)] shadow-[var(--shadow-sm)]'
                      : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--cream)]';

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => handleSelectGoalOption(opt)}
                      className={`min-h-[84px] rounded-[18px] border-2 px-3 py-3 flex flex-col items-center justify-center gap-1.5 text-center transition-all focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${cardClasses}`}
                    >
                      <div className="flex items-center gap-2">
                        {renderClassicModeLogo(opt, 'w-5 h-5')}
                        <span className="text-sm font-extrabold text-[var(--ink)] leading-tight whitespace-nowrap">
                          {label}
                        </span>
                      </div>
                      <span className="text-xs font-extrabold text-[var(--muted)] gt-num whitespace-nowrap">
                        ~{opt.totalDurationMin}m ·{' '}
                        {opt.totalFareInr === 0
                          ? lang === 'mr'
                            ? 'मोफत'
                            : lang === 'hi'
                              ? 'मुफ़्त'
                              : 'Free'
                          : `₹${opt.totalFareInr}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          }

          return (
            <div
              role="tablist"
              aria-label={
                lang === 'mr'
                  ? 'प्रवासाचा पर्याय निवडा'
                  : lang === 'hi'
                    ? 'यात्रा विकल्प चुनें'
                    : 'Choose travel option'
              }
              className={`grid gap-2 items-stretch ${stripOptions.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}
            >
              {stripOptions.map((opt) => {
                const isActive = selectedTopMode === opt.mode;
                const isRecommended = opt.tag === 'best_overall' || opt.isWinner;
                // Pink highlight box ALWAYS belongs exclusively to the top recommended option.
                // Selecting another mode highlights it in Google Maps blue without moving the pink box.
                const cardClasses = isRecommended
                  ? isActive
                    ? 'bg-[var(--pink-soft)] border-[var(--pink)] ring-2 ring-[var(--pink)] shadow-[var(--shadow-sm)]'
                    : 'bg-[var(--pink-soft)] border-[var(--pink)] hover:bg-[var(--pink-soft)]'
                  : isActive
                    ? 'bg-[var(--blue-soft)] border-[var(--nav-blue)] ring-2 ring-[var(--nav-blue)] shadow-[var(--shadow-sm)]'
                    : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--cream)]';

                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectGoalOption(opt)}
                    className={`min-h-[96px] relative rounded-[16px] border-2 px-2 py-2.5 flex flex-col items-center justify-between text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${cardClasses}`}
                  >
                    <div className="w-full flex flex-col items-center justify-between gap-1 h-full">
                      {/* Symmetrical Top Slot: Recommended kicker on winner, clean mode title */}
                      <span
                        className={`text-[10px] font-extrabold leading-none truncate max-w-full min-h-[12px] ${
                          isRecommended
                            ? 'text-[var(--pink)]'
                            : isActive
                              ? 'text-[var(--nav-blue)]'
                              : 'text-transparent select-none'
                        }`}
                      >
                        {isRecommended ? `★ ${t.recommendedSpecBadge}` : isActive ? '●' : '·'}
                      </span>

                      {/* Classic Uniform Mode Emblem */}
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          isRecommended
                            ? 'bg-[var(--white)] border border-[var(--pink)]/25'
                            : isActive
                              ? 'bg-[var(--white)] border border-[var(--nav-blue)]/25'
                              : 'bg-[var(--cream)] border border-[var(--line)]'
                        }`}
                        aria-hidden="true"
                      >
                        {renderClassicModeLogo(opt, 'w-4.5 h-4.5')}
                      </span>

                      {/* Clean Mode Name: Metro / Direct Bus / Direct Auto */}
                      <span className="text-xs font-extrabold text-[var(--ink)] leading-tight whitespace-nowrap truncate max-w-full">
                        {getModeTitle(opt)}
                      </span>

                      {/* Symmetrical Duration · Fare */}
                      <span className="text-[11px] font-bold text-[var(--muted)] gt-num leading-none whitespace-nowrap">
                        ~{opt.totalDurationMin}m ·{' '}
                        {opt.totalFareInr === 0
                          ? lang === 'mr'
                            ? 'मोफत'
                            : lang === 'hi'
                              ? 'मुफ़्त'
                              : 'Free'
                          : `₹${opt.totalFareInr}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          );
        })()}

        {/* Isolated Google Transit Fallback Card (GMP ToS Compliant: distinct border, unmodified "Google Maps" attribution, text-only steps, zero local data mixed in) */}
        {structuredPlan?.googleTransitFallback?.accepted &&
          structuredPlan.googleTransitFallback.card && (
            <section
              aria-label="Google Maps transit fallback"
              className="rounded-[18px] bg-[var(--white)] border-2 border-[var(--blue)] px-3.5 py-3 shadow-[var(--shadow-sm)] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--blue)]">
                  <span>{t.googleTransitCardSubtitle}</span>
                  <span translate="no" className="font-extrabold">
                    Google Maps
                  </span>
                </div>
                <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num">
                  ~{structuredPlan.googleTransitFallback.card.totalDurationMin} min
                </span>
              </div>
              <ol className="m-0 p-0 list-none space-y-1.5">
                {structuredPlan.googleTransitFallback.card.steps.map((step, idx) => (
                  <li
                    key={`${step.routeNumber}-${idx}`}
                    className="rounded-[12px] bg-[var(--blue-soft)]/50 border border-[var(--blue-border-soft)] px-2.5 py-2 text-xs text-[var(--ink)]"
                  >
                    <div className="font-extrabold gt-num">
                      {step.routeNumber} · ~{step.estimatedRideMin} min ({step.stopsCount}{' '}
                      {lang === 'mr' ? 'थांबे' : lang === 'hi' ? 'स्टॉप' : 'stops'})
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--muted)] mt-0.5">
                      {step.boardingStopName} → {step.dropStopName}
                    </div>
                  </li>
                ))}
              </ol>
              <div className="text-[10.5px] font-semibold text-[var(--muted)] gt-num">
                {formatDistance(structuredPlan.googleTransitFallback.card.walkToFirstStopKm, { lang })}{' '}
                +{' '}
                {formatDistance(structuredPlan.googleTransitFallback.card.walkFromLastStopKm, {
                  lang,
                })}{' '}
                {lang === 'mr' ? 'चालणे' : lang === 'hi' ? 'पैदल' : 'walk'}
              </div>
            </section>
          )}

        {/* Free "Open in Google Maps" Deep Link when Layer 3/4 throttled or hard-trip fallback bypassed */}
        {structuredPlan?.googleTransitFallback &&
          !structuredPlan.googleTransitFallback.accepted &&
          (structuredPlan.googleTransitFallback.throttled ||
            (structuredPlan.googleTransitFallback.qualityGateReasons?.length ?? 0) > 0) && (
            <div className="rounded-[14px] bg-[var(--white)] border border-[var(--line)] px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--muted)] leading-snug">
                {t.googleTransitThrottledNote}
              </span>
              <a
                href={structuredPlan.googleTransitFallback.googleMapsDeepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue-border-soft)] text-[11px] font-extrabold shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]"
              >
                <span>{t.openInGoogleMapsLabel}</span>
                <span translate="no">Google Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

        {/* Crisp White 4-Cell KPI Summary Card with 3-Line Accent Bar */}
        <section
          aria-label="Trip summary metrics"
          className="rounded-[20px] bg-[var(--white)] text-[var(--ink)] overflow-hidden shadow-[var(--shadow-sm)] border border-[var(--line)]"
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
                {/* STEP 1 — START / FIRST MILE (Strict <=350m Walk-Only; Interactive Bus | Auto beyond 350m) */}
                <div className="relative">
                  <span
                    className={`absolute -left-[37px] top-0 w-7 h-7 rounded-full border-2 border-[var(--white)] shadow-sm flex items-center justify-center ${
                      firstMile?.walkOnly
                        ? 'bg-[var(--blue-soft)] text-[var(--blue)]'
                        : resolvedFirstMileChoice === 'bus'
                          ? 'bg-[var(--green-soft)] text-[var(--green)]'
                          : 'bg-[var(--blue-soft)] text-[var(--blue)]'
                    }`}
                  >
                    {firstMile?.walkOnly ? (
                      <Footprints className="w-3.5 h-3.5" />
                    ) : resolvedFirstMileChoice === 'bus' ? (
                      <BusFront className="w-3.5 h-3.5" />
                    ) : (
                      <CarFront className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                        {lang === 'mr'
                          ? 'पायरी १ · स्टेशन गाठा'
                          : lang === 'hi'
                            ? 'चरण 1 · स्टेशन पहुंचें'
                            : 'Step 1 · Reach Station'}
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
                    <div className="space-y-2">
                        {firstMileBuses.length > 0 ? (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleSelectFirstMile('bus')}
                              aria-pressed={resolvedFirstMileChoice === 'bus'}
                              className={`min-h-[54px] rounded-[12px] border px-2.5 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${
                                resolvedFirstMileChoice === 'bus'
                                  ? 'bg-[var(--green-soft)] border-[var(--green)] ring-1 ring-[var(--green)]'
                                  : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--green-soft)]/40'
                              }`}
                            >
                              <div className="inline-flex items-center gap-1 text-[11.5px] font-extrabold text-[var(--ink)]">
                                <BusFront className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
                                <span>
                                  {lang === 'mr' ? 'थेट PMPML बस' : lang === 'hi' ? 'सीधी PMPML बस' : 'Direct Bus'}
                                </span>
                              </div>
                              <span className="text-[10.5px] font-bold text-[var(--green)] gt-num">
                                ₹{topFirstBus?.estimatedFareInr ?? 10} · {firstMileBuses[0].routeNumber}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSelectFirstMile('auto')}
                              aria-pressed={resolvedFirstMileChoice === 'auto'}
                              className={`min-h-[54px] rounded-[12px] border px-2.5 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${
                                resolvedFirstMileChoice === 'auto'
                                  ? 'bg-[var(--yellow-soft)] border-[var(--yellow)] ring-2 ring-[var(--yellow)]'
                                  : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--yellow-soft)]/50'
                              }`}
                            >
                              <div className="inline-flex items-center gap-1 text-[11.5px] font-extrabold text-[var(--ink)]">
                                <CarFront className="w-3.5 h-3.5 text-[var(--ink)] shrink-0" />
                                <span>
                                  {lang === 'mr' ? 'रिक्षा' : lang === 'hi' ? 'ऑटो' : 'Auto'}
                                </span>
                              </div>
                              <span className="text-[10.5px] font-extrabold text-[var(--ink)] gt-num">
                                ₹{firstMileAutoInr} · ₹{firstMileAutoMin}–₹{firstMileAutoMax}
                              </span>
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {/* Explicit No Direct Bus Notice -> Switch Bus -> Auto */}
                            <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--muted)] leading-snug">
                              {lang === 'mr'
                                ? `${metro?.boardingStation?.name || plan.origin_station.name} मेट्रोसाठी थेट PMPML बस नाही.`
                                : lang === 'hi'
                                  ? `${metro?.boardingStation?.name || plan.origin_station.name} मेट्रो के लिए सीधी PMPML बस नहीं है।`
                                  : firstMile?.noDirectBusNote ||
                                    `No direct PMPML bus reaches ${metro?.boardingStation?.name || plan.origin_station.name} Metro.`}
                            </div>

                            {firstMileTransferBuses.length > 0 ? (
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleSelectFirstMile('switch_bus')}
                                  aria-pressed={resolvedFirstMileChoice === 'switch_bus'}
                                  className={`min-h-[54px] rounded-[12px] border px-2.5 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${
                                    resolvedFirstMileChoice === 'switch_bus'
                                      ? 'bg-[var(--yellow-soft)] border-[var(--orange)] ring-1 ring-[var(--orange)]'
                                      : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--yellow-soft)]/40'
                                  }`}
                                >
                                  <div className="inline-flex items-center gap-1 text-[11.5px] font-extrabold text-[var(--ink)]">
                                    <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--orange-ink)] shrink-0" />
                                    <span>
                                      {lang === 'mr' ? 'बस बदला' : lang === 'hi' ? 'बस बदलें' : 'Switch Bus'}
                                    </span>
                                  </div>
                                  <span className="text-[10.5px] font-bold text-[var(--orange-ink)] gt-num">
                                    {topFirstTransfer?.legs[0].routeNumber}→{topFirstTransfer?.legs[1]?.routeNumber} · ₹
                                    {topFirstTransfer?.totalFareInr ?? 20}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleSelectFirstMile('auto')}
                                  aria-pressed={resolvedFirstMileChoice === 'auto'}
                                  className={`min-h-[54px] rounded-[12px] border px-2.5 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] active:scale-[0.98] ${
                                    resolvedFirstMileChoice === 'auto'
                                      ? 'bg-[var(--yellow-soft)] border-[var(--yellow)] ring-2 ring-[var(--yellow)]'
                                      : 'bg-[var(--white)] border-[var(--line)] hover:bg-[var(--yellow-soft)]/50'
                                  }`}
                                >
                                  <div className="inline-flex items-center gap-1 text-[11.5px] font-extrabold text-[var(--ink)]">
                                    <CarFront className="w-3.5 h-3.5 text-[var(--ink)] shrink-0" />
                                    <span>
                                      {lang === 'mr' ? 'रिक्षा' : lang === 'hi' ? 'ऑटो' : 'Auto'}
                                    </span>
                                  </div>
                                  <span className="text-[10.5px] font-extrabold text-[var(--ink)] gt-num">
                                    ₹{firstMileAutoInr} · ₹{firstMileAutoMin}–₹{firstMileAutoMax}
                                  </span>
                                </button>
                              </div>
                            ) : (
                              <div className="rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                                <span className="font-extrabold text-[var(--ink)] inline-flex items-center gap-1.5">
                                  <CarFront className="w-3.5 h-3.5 text-[var(--ink)]" />
                                  <span>{lang === 'mr' ? 'रिक्षा' : lang === 'hi' ? 'ऑटो' : 'Fair Auto'}</span>
                                </span>
                                <span className="font-extrabold text-[var(--ink)] gt-num text-right">
                                  ₹{firstMileAutoInr} · ₹{firstMileAutoMin}–₹{firstMileAutoMax}
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        {resolvedFirstMileChoice === 'bus' && topFirstBus && (
                          <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-2 space-y-1.5">
                            <div className="text-[11px] font-semibold text-[var(--ink)] leading-snug gt-num">
                              {lang === 'mr'
                                ? `${topFirstBus.boardingStopName} थांब्यापर्यंत चालत जा (${topFirstBus.boardingWalkMeters} मी) → ${topFirstBus.dropStopName}`
                                : lang === 'hi'
                                  ? `${topFirstBus.boardingStopName} स्टॉप तक पैदल (${topFirstBus.boardingWalkMeters} मी) → ${topFirstBus.dropStopName}`
                                  : `Walk ${topFirstBus.boardingWalkMeters} m to ${topFirstBus.boardingStopName} → Bus to ${topFirstBus.dropStopName}`}
                            </div>
                            {/* Immediate Boarding Leg: Clean 1st / 2nd / 3rd Upcoming Bus Board */}
                            {(() => {
                              const sched: BusLegLiveSchedule | undefined = topFirstBus.liveSchedule;
                              const arrivals = sched?.liveArrivals?.slice(0, 3) ?? [];
                              const rankLabels = [t.firstBusLabel, t.secondBusLabel, t.thirdBusLabel];
                              const extraHelpOn = textScale === 'lg';
                              const shownArrivals = extraHelpOn ? arrivals.slice(0, 1) : arrivals;
                              const otherRoutes = firstMileBuses
                                .map((b) => b.routeNumber)
                                .filter((rn, i, arr) => arr.indexOf(rn) === i);

                              return (
                                <div className="space-y-1.5">
                                  {shownArrivals.length > 0 ? (
                                    <div className="rounded-[10px] border border-[var(--green)]/25 bg-[var(--white)] overflow-hidden divide-y divide-[var(--line)]">
                                      {shownArrivals.map((arr, idx) => (
                                        <div
                                          key={`${arr.vehicleId}-${idx}`}
                                          className={`px-2.5 py-2 flex items-center justify-between gap-2 gt-num ${
                                            idx === 0 ? 'bg-[var(--green-soft)]/50' : ''
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <span
                                              className={`text-[10.5px] font-extrabold whitespace-nowrap ${
                                                idx === 0 ? 'text-[var(--green)]' : 'text-[var(--muted)]'
                                              }`}
                                            >
                                              {rankLabels[idx] ?? `#${idx + 1}`}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-[6px] bg-[var(--green)] text-[var(--white)] text-[11px] font-extrabold leading-none">
                                              {arr.routeNumber}
                                            </span>
                                          </div>
                                          <div className="text-right shrink-0">
                                            <div className="text-xs font-extrabold text-[var(--ink)] leading-tight">
                                              {t.inMinutesTemplate.replace('{m}', String(arr.etaMin))}
                                            </div>
                                            <div className="text-[10.5px] font-semibold text-[var(--muted)] leading-tight">
                                              {arr.arrivalTimeText}
                                              {idx > 0 && typeof arr.gapAfterPrevMin === 'number'
                                                ? ` · ${t.afterFirstMinTemplate.replace('{m}', String(arr.gapAfterPrevMin))}`
                                                : ''}
                                            </div>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-semibold text-[var(--muted)] gt-num">
                                      <span>{topFirstBus.frequencyText}</span>
                                      <span>{t.scheduledLiveGpsUnavailable}</span>
                                    </div>
                                  )}

                                  {!extraHelpOn && otherRoutes.length > 0 && (
                                    <div className="text-[11px] font-semibold text-[var(--muted)] gt-num">
                                      <span>{t.otherRoutesOnCorridor}: </span>
                                      <span className="font-extrabold text-[var(--ink)]">
                                        {otherRoutes.slice(0, 8).join(' · ')}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                            {liveReports.some(
                              (r) =>
                                r.stationId === metro?.boardingStation?.id &&
                                r.problemType === 'BUS_LATE'
                            ) && (
                              <div className="rounded-[8px] bg-[var(--yellow-soft)] border border-[var(--orange)]/45 px-2 py-1 text-[10.5px] font-extrabold text-[var(--orange-ink)]">
                                {t.busLateAlertFused}
                              </div>
                            )}
                          </div>
                        )}

                        {resolvedFirstMileChoice === 'switch_bus' && topFirstTransfer && topFirstTransfer.legs[1] && (
                          <div className="rounded-[10px] bg-[var(--white)] border border-[var(--orange)]/35 px-2.5 py-2 space-y-1 text-[11px] font-semibold text-[var(--ink)] leading-snug gt-num">
                            <div>
                              <strong>Bus {topFirstTransfer.legs[0].routeNumber}</strong>:{' '}
                              {topFirstTransfer.legs[0].boardingStopName} →{' '}
                              <strong>{topFirstTransfer.transferStopName}</strong>
                            </div>
                            <div className="text-[var(--orange-ink)]">
                              {lang === 'mr'
                                ? `बदल थांबा: ${topFirstTransfer.transferStopName} → बस ${topFirstTransfer.legs[1].routeNumber} → ${topFirstTransfer.legs[1].dropStopName}`
                                : lang === 'hi'
                                  ? `बस बदलें: ${topFirstTransfer.transferStopName} → बस ${topFirstTransfer.legs[1].routeNumber} → ${topFirstTransfer.legs[1].dropStopName}`
                                  : `Switch at ${topFirstTransfer.transferStopName} → Bus ${topFirstTransfer.legs[1].routeNumber} → ${topFirstTransfer.legs[1].dropStopName}`}
                            </div>
                          </div>
                        )}

                        {resolvedFirstMileChoice === 'auto' &&
                          (firstMileBuses.length > 0 || firstMileTransferBuses.length > 0) && (
                            <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] gt-num">
                              {lang === 'mr'
                                ? `थेट रिक्षा: ₹${firstMileAutoInr} (अंदाजे ₹${firstMileAutoMin}–₹${firstMileAutoMax})`
                                : lang === 'hi'
                                  ? `सीधा ऑटो: ₹${firstMileAutoInr} (अनुमानित ₹${firstMileAutoMin}–₹${firstMileAutoMax})`
                                  : `Direct auto: ₹${firstMileAutoInr} meter (approx ₹${firstMileAutoMin}–₹${firstMileAutoMax})`}
                            </div>
                          )}

                        {firstMileWalkFeasible && firstMile && (
                          <div className="text-[10.5px] font-semibold text-[var(--muted)] gt-num px-0.5">
                            {lang === 'mr'
                              ? `चालत अंतर तुलना: ~${firstMile.walkMin} मि (${formatDistance(firstMile.distanceKm, { lang })})`
                              : lang === 'hi'
                                ? `पैदल दूरी तुलना: ~${firstMile.walkMin} मि (${formatDistance(firstMile.distanceKm, { lang })})`
                                : `Walk distance: ${formatDistance(firstMile.distanceKm, { lang })} (~${firstMile.walkMin} min)`}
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

                      {/* Explicit No Direct Bus Notice when zero direct buses serve the exit */}
                      {!topBus && (
                        <div className="rounded-[10px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--muted)] leading-snug">
                          {lang === 'mr'
                            ? `${metro?.alightingStation?.name || plan.destination_station.name} मधून थेट PMPML बस नाही.`
                            : lang === 'hi'
                              ? `${metro?.alightingStation?.name || plan.destination_station.name} से सीधी PMPML बस नहीं है।`
                              : structuredPlan?.pmpmlOption?.noDirectBusNote ||
                                `No direct PMPML bus from ${metro?.alightingStation?.name || plan.destination_station.name} reaches your destination.`}
                        </div>
                      )}

                      {/* Inline Mode Selector: Direct Bus (if available) OR Switch Bus (if no direct) + Fair Auto (+ Walk if <=1km) */}
                      <div
                        className={`grid ${
                          showLastMileWalkChoice && (topBus || topLastTransfer)
                            ? 'grid-cols-3'
                            : showLastMileWalkChoice || topBus || topLastTransfer
                              ? 'grid-cols-2'
                              : 'grid-cols-1'
                        } gap-2`}
                      >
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

                        {topBus ? (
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
                                : `Bus ${topBus.routeNumber}`}
                            </span>
                            <span className="text-[10.5px] font-bold text-[var(--green)] gt-num">
                              {formatDistance(topBus.busDistanceKm, { lang, compact: true })} · ₹{topBus.estimatedFareInr}
                            </span>
                          </button>
                        ) : topLastTransfer ? (
                          <button
                            type="button"
                            onClick={() => handleSelectLastMile('switch_bus')}
                            className={`min-h-[68px] rounded-[12px] border px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                              resolvedLastMileChoice === 'switch_bus'
                                ? 'bg-[var(--yellow-soft)] border-[var(--orange)] ring-1 ring-[var(--orange)]'
                                : 'bg-[var(--white)] border-[var(--line)]'
                            }`}
                          >
                            <ArrowLeftRight className="w-4 h-4 text-[var(--orange-ink)]" />
                            <span className="text-[11.5px] font-extrabold text-[var(--ink)] truncate max-w-full">
                              {lang === 'mr' ? 'बस बदला' : lang === 'hi' ? 'बस बदलें' : 'Switch Bus'}
                            </span>
                            <span className="text-[10.5px] font-bold text-[var(--orange-ink)] gt-num">
                              {topLastTransfer.legs[0].routeNumber}→{topLastTransfer.legs[1]?.routeNumber} · ₹
                              {topLastTransfer.totalFareInr}
                            </span>
                          </button>
                        ) : null}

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
                          <div className="space-y-1.5">
                            {topBus.source === 'google_transit' && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue-border-soft)] text-[10px] font-extrabold">
                                  <span translate="no">Google Maps</span>
                                </span>
                                <span className="text-[10.5px] font-semibold text-[var(--muted)]">
                                  {t.googleTransitNote}
                                </span>
                              </div>
                            )}
                            <div>
                              PMPML{' '}
                              <strong>
                                {allPmpmlBusNumbers.length > 1
                                  ? allPmpmlBusNumbers.slice(0, 6).join(', ')
                                  : topBus.routeNumber}
                              </strong>
                              : {topBus.boardingStopName} → <strong>{topBus.dropStopName}</strong> (₹
                              {topBus.estimatedFareInr} ·{' '}
                              {formatDistance(topBus.walkToDestinationKm, { lang })} walk).
                            </div>
                            {/* Rule (b) Downstream Leg (after Metro): combined routes + GTFS frequency primary, live GPS clearly labeled as "Active now at [Stop] · refreshes on arrival" */}
                            <div className="text-[11px] font-semibold text-[var(--ink)] gt-num space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-[var(--green)]">
                                  {topBus.frequencyText || t.pmpmlVerifiedNote}
                                </span>
                                {!topBus.liveSchedule?.nextBus && topBus.source !== 'google_transit' && (
                                  <span className="px-1.5 py-0.5 rounded bg-[var(--cream)] border border-[var(--line)] text-[10px] font-bold text-[var(--muted)]">
                                    {t.scheduledLiveGpsUnavailable}
                                  </span>
                                )}
                              </div>
                              {topBus.liveSchedule?.nextBus && (
                                <div className="text-[10.5px] font-semibold text-[var(--muted)]">
                                  {t.downstreamActiveAtTemplate.replace(
                                    '{stop}',
                                    topBus.boardingStopName
                                  )}{' '}
                                  (Bus {topBus.liveSchedule.nextBus.routeNumber} ·{' '}
                                  {topBus.liveSchedule.nextBus.etaMin} min)
                                </div>
                              )}
                            </div>
                            {liveReports.some(
                              (r) =>
                                r.stationId === alightingId && r.problemType === 'BUS_LATE'
                            ) && (
                              <div className="rounded-[8px] bg-[var(--yellow-soft)] border border-[var(--orange)]/45 px-2 py-1 text-[10.5px] font-extrabold text-[var(--orange-ink)]">
                                {t.busLateAlertFused}
                              </div>
                            )}
                          </div>
                        ) : resolvedLastMileChoice === 'switch_bus' && topLastTransfer && topLastTransfer.legs[1] ? (
                          <div className="space-y-1">
                            {topLastTransfer.source === 'google_transit' && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue-border-soft)] text-[10px] font-extrabold">
                                  {t.googleTransitBadge}
                                </span>
                                <span className="text-[10.5px] font-semibold text-[var(--muted)]">
                                  {t.googleTransitNote}
                                </span>
                              </div>
                            )}
                            <div>
                              <strong>Bus {topLastTransfer.legs[0].routeNumber}</strong>:{' '}
                              {topLastTransfer.legs[0].boardingStopName} →{' '}
                              <strong>{topLastTransfer.transferStopName}</strong>
                            </div>
                            <div className="text-[var(--orange-ink)]">
                              {lang === 'mr'
                                ? `बदल थांबा: ${topLastTransfer.transferStopName} → बस ${topLastTransfer.legs[1].routeNumber} → ${topLastTransfer.legs[1].dropStopName} (₹${topLastTransfer.totalFareInr})`
                                : lang === 'hi'
                                  ? `बस बदलें: ${topLastTransfer.transferStopName} → बस ${topLastTransfer.legs[1].routeNumber} → ${topLastTransfer.legs[1].dropStopName} (₹${topLastTransfer.totalFareInr})`
                                  : `Switch at ${topLastTransfer.transferStopName} → Bus ${topLastTransfer.legs[1].routeNumber} → ${topLastTransfer.legs[1].dropStopName} (₹${topLastTransfer.totalFareInr})`}
                            </div>
                            <div className="text-[11px] font-semibold text-[var(--muted)] gt-num">
                              {typeof topLastTransfer.transferWaitMin === 'number'
                                ? t.switchWaitTemplate.replace(
                                    '{m}',
                                    String(topLastTransfer.transferWaitMin)
                                  )
                                : t.waitUnknownLabel}
                            </div>
                          </div>
                        ) : resolvedLastMileChoice === 'auto' ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-2 divide-x divide-[var(--line)] rounded-[10px] bg-[var(--yellow-soft)]/55 border border-[var(--yellow)] overflow-hidden">
                              <div className="px-2.5 py-2 text-center">
                                <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                                  {lang === 'mr' ? 'मीटर भाडे' : lang === 'hi' ? 'असली किराया' : 'Real Fare'}
                                </div>
                                <div className="text-base font-extrabold text-[var(--ink)] gt-num mt-0.5">
                                  ₹{fareInr}
                                </div>
                              </div>
                              <div className="px-2.5 py-2 text-center">
                                <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                                  {lang === 'mr' ? 'अंदाजे भाडे' : lang === 'hi' ? 'अनुमानित किराया' : 'Approx Fare'}
                                </div>
                                <div className="text-base font-extrabold text-[var(--ink)] gt-num mt-0.5">
                                  ₹{fareApproxMin}–₹{fareApproxMax}
                                </div>
                              </div>
                            </div>
                            <div className="text-[11px] font-semibold text-[var(--muted)] leading-snug">
                              {formatDistance(roadKm, { lang })} ·{' '}
                              {lang === 'mr'
                                ? 'पहिले १.५ किमी ₹३०, पुढे ₹२०/किमी · रात्री १२–५ फक्त +२५%'
                                : lang === 'hi'
                                  ? 'पहले 1.5 किमी ₹30, बाद में ₹20/किमी · रात 12–5 केवल +25%'
                                  : '₹30 first 1.5 km · ₹20/km after · +25% only 12AM–5AM'}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void handleSpeakFare(fareInr, fareApproxMin, fareApproxMax, roadKm)
                              }
                              className="w-full min-h-[42px] rounded-[10px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-3 py-1.5 text-[11px] font-extrabold text-[var(--ink)] inline-flex items-center justify-center gap-1.5 hover:brightness-[0.98] active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]"
                            >
                              <Volume2 className={`w-3.5 h-3.5 ${speakingFare ? 'animate-pulse' : ''}`} />
                              <span>{speakFareLabel}</span>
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
                  ? 'PMPML बस मार्ग'
                  : lang === 'hi'
                    ? 'PMPML बस रूट'
                    : 'PMPML Bus Routes'}
              </h2>
              {activeDirectBus && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold gt-num ${
                    activeDirectBus.kind === 'direct'
                      ? 'bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green)]/30'
                      : 'bg-[var(--yellow-soft)] text-[var(--orange-ink)] border border-[var(--orange)]/40'
                  }`}
                >
                  {activeDirectBus.kind === 'direct'
                    ? lang === 'mr'
                      ? 'थेट बस · बदल नाही'
                      : lang === 'hi'
                        ? 'सीधी बस · कोई बदलाव नहीं'
                        : 'Direct Bus · No Switch'
                    : lang === 'mr'
                      ? '१ बस बदल मार्ग'
                      : lang === 'hi'
                        ? '1 बस बदलाव रूट'
                        : '1 Bus Switch'}
                </span>
              )}
            </div>

            {/* Dedicated 2-Sub-Tab Control: Direct Buses | Switch Bus */}
            <div
              role="tablist"
              aria-label="Bus route type"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-[14px] bg-[var(--cream)] border border-[var(--line)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedDirectBusSubTab === 'direct'}
                onClick={() => handleSelectDirectBusSubTab('direct')}
                className={`min-h-[44px] rounded-[10px] px-2.5 py-1.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                  selectedDirectBusSubTab === 'direct'
                    ? 'bg-[var(--green)] text-[var(--white)] shadow-sm'
                    : 'bg-transparent text-[var(--ink)] hover:bg-[var(--white)]'
                }`}
              >
                <BusFront className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lang === 'mr' ? 'थेट बसेस' : lang === 'hi' ? 'सीधी बसें' : 'Direct Buses'}
                </span>
                <span className="gt-num opacity-90">({directOnlyItineraries.length})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={selectedDirectBusSubTab === 'switch'}
                onClick={() => handleSelectDirectBusSubTab('switch')}
                className={`min-h-[44px] rounded-[10px] px-2.5 py-1.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                  selectedDirectBusSubTab === 'switch'
                    ? 'bg-[var(--orange)] text-[var(--white)] shadow-sm'
                    : 'bg-transparent text-[var(--ink)] hover:bg-[var(--white)]'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lang === 'mr' ? 'बस बदला' : lang === 'hi' ? 'बस बदलें' : 'Switch Bus'}
                </span>
                <span className="gt-num opacity-90">({transferOnlyItineraries.length})</span>
              </button>
            </div>

            {!activeDirectBus ? (
              <div className="rounded-[16px] bg-[var(--cream)] border border-[var(--line)] p-4 text-center space-y-3">
                <BusFront className="w-7 h-7 text-[var(--muted)] mx-auto" />
                <div className="space-y-1">
                  <div className="text-xs font-extrabold text-[var(--ink)]">
                    {selectedDirectBusSubTab === 'direct'
                      ? lang === 'mr'
                        ? 'थेट PMPML बस सापडली नाही'
                        : lang === 'hi'
                          ? 'सीधी PMPML बस नहीं मिली'
                          : 'No single direct PMPML bus matched nearby'
                      : lang === 'mr'
                        ? `${t.notAvailableLabel} · या मार्गासाठी १-बदल बस मार्ग सापडला नाही`
                        : lang === 'hi'
                          ? `${t.notAvailableLabel} · इस रूट पर 1-बदलाव बस विकल्प नहीं मिला`
                          : `${t.notAvailableLabel} · No 1-switch PMPML bus itinerary matched this trip`}
                  </div>
                  <p className="text-[11.5px] font-semibold text-[var(--muted)] m-0 leading-snug">
                    {selectedDirectBusSubTab === 'direct' && transferOnlyItineraries.length > 0
                      ? lang === 'mr'
                        ? 'खालील ‘बस बदला’ पर्यायाने १ बस बदलून पोहोचता येईल किंवा मेट्रो / रिक्षा निवडा.'
                        : lang === 'hi'
                          ? 'आप ‘बस बदलें’ विकल्प से 1 बस बदलकर जा सकते हैं या मेट्रो / ऑटो चुनें।'
                          : 'Try the Switch Bus tab for a verified 2-bus connection, or use Metro / Auto.'
                      : lang === 'mr'
                        ? 'मेट्रो किंवा योग्य मीटर रिक्षा वापरणे अधिक सोयीचे आहे.'
                        : lang === 'hi'
                          ? 'मेट्रो या सही मीटर ऑटो का विकल्प ज़्यादा तेज़ रहेगा।'
                          : 'Metro or direct Auto / Walk is faster and more reliable for this pair.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {selectedDirectBusSubTab === 'direct' && transferOnlyItineraries.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => handleSelectDirectBusSubTab('switch')}
                      className="min-h-[48px] rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--orange)] text-xs font-extrabold text-[var(--orange-ink)]"
                    >
                      {lang === 'mr'
                        ? `बस बदला पहा (${transferOnlyItineraries.length})`
                        : lang === 'hi'
                          ? `बस बदलें देखें (${transferOnlyItineraries.length})`
                          : `View Switch Bus (${transferOnlyItineraries.length})`}
                    </button>
                  ) : !structuredPlan?.skipMetro ? (
                    <button
                      type="button"
                      onClick={() => handleSelectTopMode('metro')}
                      className="min-h-[48px] rounded-[12px] bg-[var(--pink-soft)] border border-[var(--pink)] text-xs font-extrabold text-[var(--ink)]"
                    >
                      {tabLabels.metro}
                    </button>
                  ) : null}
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
                {/* Outer-corridor transparency note (1–1.5 km drop/board walk) */}
                {activeDirectBus.kind === 'direct' && activeDirectBus.directTier === 'outer_corridor' && (
                  <div className="rounded-[12px] bg-[var(--yellow-soft)]/70 border border-[var(--orange)]/40 px-3 py-2 text-[11.5px] font-semibold text-[var(--ink)] leading-snug">
                    {lang === 'mr'
                      ? `थेट बस मुख्य रस्त्यापर्यंत जाते (पुढे ${formatDistance(activeDirectBus.walkFromLastStopKm, { lang })} चालत किंवा रिक्षा). कमी चालायचे असल्यास ‘बस बदला’ पहा.`
                      : lang === 'hi'
                        ? `सीधी बस मुख्य सड़क तक जाती है (आगे ${formatDistance(activeDirectBus.walkFromLastStopKm, { lang })} पैदल या ऑटो)। कम पैदल के लिए ‘बस बदलें’ देखें।`
                        : `Nearest direct corridor bus (${formatDistance(activeDirectBus.walkFromLastStopKm, { lang })} remaining walk or short auto). Check Switch Bus for closer stops.`}
                  </div>
                )}

                {/* Route Option Switcher Pills strictly scoped to the active sub-tab */}
                {visibleDirectBusList.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {visibleDirectBusList.map((itin, localIdx) => {
                      const globalIdx = subTabGlobalOffset + localIdx;
                      const active = localIdx === safeLocalBusIdx;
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
                      const nextEtaTag = itin.liveSchedule?.nextBus
                        ? ` · ${itin.liveSchedule.nextBus.etaMin}m`
                        : '';
                      return (
                        <button
                          key={`${itin.kind}-${itin.legs.map((l) => l.routeNumber).join('-')}-${localIdx}`}
                          type="button"
                          onClick={() => handleSelectDirectBusIdx(globalIdx)}
                          className={`min-h-[40px] px-3 py-1.5 rounded-full border text-xs font-extrabold gt-num transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                            active
                              ? itin.kind === 'one_transfer'
                                ? 'bg-[var(--orange)] text-[var(--white)] border-[var(--orange)]'
                                : 'bg-[var(--green)] text-[var(--white)] border-[var(--green)]'
                              : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--green-soft)]'
                          }`}
                        >
                          {label} · ₹{itin.totalFareInr}
                          {nextEtaTag}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="relative pl-6 ml-3 border-l-2 border-[var(--line)] flex flex-col gap-3.5">
                  {/* BUS STEP 1 — WALK TO BOARDING STOP */}
                  <div className="relative">
                    <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                      <Footprints className="w-3.5 h-3.5" />
                    </span>
                    <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                          {lang === 'mr'
                            ? 'थांब्यापर्यंत चालत जा'
                            : lang === 'hi'
                              ? 'बस स्टॉप तक पैदल जाएं'
                              : 'Walk to Bus Stop'}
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

                  {/* BUS STEP 2 — LUXURY SYMMETRICAL DIRECT BUS / LEG 1 CARD */}
                  <div className="relative">
                    <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--green)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                      <BusFront className="w-3.5 h-3.5" />
                    </span>
                    <div className="rounded-[16px] bg-[var(--green-soft)] border border-[var(--green)]/35 overflow-hidden">
                      <div className="px-3.5 pt-3 pb-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2.5 py-0.5 rounded-md bg-[var(--green)] text-[var(--white)] text-[10.5px] font-extrabold gt-num uppercase tracking-wide">
                              {activeDirectBus.kind === 'one_transfer'
                                ? `Leg 1 · PMPML ${activeDirectBus.legs[0].routeNumber}`
                                : activeDirectBusNumbers.length > 1
                                  ? lang === 'mr'
                                    ? `${activeDirectBusNumbers.length} थेट बसेस`
                                    : lang === 'hi'
                                      ? `${activeDirectBusNumbers.length} सीधी बसें`
                                      : `${activeDirectBusNumbers.length} Direct Buses`
                                  : `Direct · PMPML ${activeDirectBus.legs[0].routeNumber}`}
                            </span>
                            {activeDirectBus.source === 'google_transit' && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue-border-soft)] text-[10px] font-extrabold">
                                {t.googleTransitBadge}
                              </span>
                            )}
                          </div>
                          <span className="text-[10.5px] font-bold text-[var(--muted)] truncate gt-num">
                            {(() => {
                              const leg1Sched =
                                activeDirectBus.legs[0].liveSchedule ?? activeDirectBus.liveSchedule;
                              if (leg1Sched?.nextBus) {
                                return `${t.nextBusLabel}: ${leg1Sched.nextBus.routeNumber} · ${leg1Sched.nextBus.etaMin} min`;
                              }
                              return activeDirectBus.source === 'google_transit'
                                ? activeDirectBus.legs[0].frequencyText || t.googleTransitBadge
                                : t.liveGpsUnavailable;
                            })()}
                          </span>
                        </div>
                        <div className="text-[13px] font-extrabold text-[var(--ink)] leading-snug">
                          {activeDirectBus.legs[0].boardingStopName} → {activeDirectBus.legs[0].dropStopName}
                        </div>
                      </div>

                      {/* Symmetrical 3-Column Stops · Time · Fare Grid */}
                      <div className="grid grid-cols-3 divide-x divide-[var(--green)]/20 border-y border-[var(--green)]/20 bg-[var(--white)]/90">
                        <div className="px-2 py-2 text-center">
                          <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                            {lang === 'mr' ? 'थांबे' : lang === 'hi' ? 'स्टॉप' : 'Stops'}
                          </div>
                          <div className="text-sm font-extrabold text-[var(--ink)] gt-num mt-0.5">
                            {activeDirectBus.legs[0].stopsCount}
                          </div>
                        </div>
                        <div className="px-2 py-2 text-center">
                          <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                            {lang === 'mr' ? 'प्रवास वेळ' : lang === 'hi' ? 'यात्रा समय' : 'Ride Time'}
                          </div>
                          <div className="text-sm font-extrabold text-[var(--ink)] gt-num mt-0.5">
                            ~{activeDirectBus.legs[0].estimatedRideMin} min
                          </div>
                        </div>
                        <div className="px-2 py-2 text-center">
                          <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                            {lang === 'mr' ? 'तिकीट' : lang === 'hi' ? 'किराया' : 'Fare'}
                          </div>
                          <div className="text-sm font-extrabold text-[var(--green)] gt-num mt-0.5">
                            ₹{activeDirectBus.legs[0].estimatedFareInr}
                          </div>
                        </div>
                      </div>

                      {/* Clean, Beginner-Friendly 1st / 2nd / 3rd Upcoming Bus Board */}
                      {(() => {
                        const leg1Sched =
                          activeDirectBus.legs[0].liveSchedule ?? activeDirectBus.liveSchedule;
                        const liveArrivals = leg1Sched?.liveArrivals ?? [];
                        const topThree = liveArrivals.slice(0, 3);
                        const noGpsRoutes =
                          leg1Sched && liveArrivals.length > 0
                            ? leg1Sched.routesWithoutLiveGps
                            : activeDirectBusNumbers;

                        const isExtraHelpMode = textScale === 'lg';
                        const shownRows = isExtraHelpMode ? topThree.slice(0, 1) : topThree;
                        const rankLabels = [t.firstBusLabel, t.secondBusLabel, t.thirdBusLabel];
                        const hasBusLateAlert = liveReports.some((r) => r.problemType === 'BUS_LATE');

                        return (
                          <div className="p-3 space-y-2.5">
                            {shownRows.length > 0 ? (
                              <div className="rounded-[12px] bg-[var(--white)] border border-[var(--green)]/25 overflow-hidden">
                                {/* Clean Board Header (no nested pills) */}
                                <div className="px-3 py-2 bg-[var(--cream)]/70 border-b border-[var(--line)] flex items-center justify-between gap-2">
                                  <span className="text-xs font-extrabold text-[var(--ink)]">
                                    {t.upcomingBusesHeading}
                                  </span>
                                  <span className="text-[11px] font-bold text-[var(--green)]">
                                    Live GPS
                                  </span>
                                </div>

                                {/* 1st · 2nd · 3rd Coming Buses */}
                                <ol className="m-0 p-0 list-none divide-y divide-[var(--line)]">
                                  {shownRows.map((arr, idx) => (
                                    <li
                                      key={`${arr.vehicleId}-${idx}`}
                                      className={`px-3 py-2.5 flex items-center justify-between gap-3 gt-num ${
                                        idx === 0 ? 'bg-[var(--green-soft)]/45' : ''
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <span
                                          className={`text-xs font-extrabold whitespace-nowrap w-[54px] shrink-0 ${
                                            idx === 0 ? 'text-[var(--green)]' : 'text-[var(--muted)]'
                                          }`}
                                        >
                                          {rankLabels[idx] ?? `#${idx + 1}`}
                                        </span>
                                        <span className="px-2.5 py-1 rounded-[8px] bg-[var(--green)] text-[var(--white)] text-xs font-extrabold leading-none shrink-0">
                                          {arr.routeNumber}
                                        </span>
                                      </div>

                                      <div className="text-right shrink-0">
                                        <div className="text-xs font-extrabold text-[var(--ink)] leading-tight">
                                          {t.inMinutesTemplate.replace('{m}', String(arr.etaMin))}
                                          <span className="font-bold text-[var(--green)]">
                                            {' '}
                                            · {arr.arrivalTimeText}
                                          </span>
                                        </div>
                                        {idx > 0 && typeof arr.gapAfterPrevMin === 'number' && (
                                          <div className="text-[11px] font-semibold text-[var(--muted)] leading-tight mt-0.5">
                                            {t.afterFirstMinTemplate.replace(
                                              '{m}',
                                              String(arr.gapAfterPrevMin)
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    </li>
                                  ))}
                                </ol>

                                {!isExtraHelpMode && topThree.length < 3 && (
                                  <div className="px-3 py-1.5 bg-[var(--cream)]/40 border-t border-[var(--line)] text-[11px] font-semibold text-[var(--muted)]">
                                    {t.noMoreLiveBusesNote}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="rounded-[12px] bg-[var(--white)] border border-[var(--green)]/20 px-3 py-2.5 flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-[var(--muted)]">
                                <span className="font-bold text-[var(--ink)]">
                                  {activeDirectBus.source === 'google_transit'
                                    ? activeDirectBus.legs[0].frequencyText || t.googleTransitNote
                                    : activeDirectBus.legs[0].frequencyText || t.liveTimingUnavailable}
                                </span>
                                {activeDirectBus.source !== 'google_transit' && (
                                  <span className="text-[11px] font-semibold text-[var(--muted)]">
                                    {t.scheduledLiveGpsUnavailable}
                                  </span>
                                )}
                              </div>
                            )}

                            {hasBusLateAlert && (
                              <div className="rounded-[8px] bg-[var(--yellow-soft)] border border-[var(--orange)]/45 px-2.5 py-1.5 text-[11px] font-extrabold text-[var(--orange-ink)]">
                                {t.busLateAlertFused}
                              </div>
                            )}

                            {!isExtraHelpMode && noGpsRoutes.length > 0 && (
                              <div className="text-[11px] font-semibold text-[var(--muted)] gt-num leading-relaxed">
                                <span>{t.otherRoutesOnCorridor}: </span>
                                <span className="font-extrabold text-[var(--ink)]">
                                  {noGpsRoutes.slice(0, 10).join(' · ')}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* BUS STEP 2B — ONLY SHOWN WHEN 0 OR 1 DIRECT BUS EXISTS */}
                  {activeDirectBus.kind === 'one_transfer' && activeDirectBus.legs[1] && (
                    <>
                      <div className="relative">
                        <span className="absolute -left-[37px] top-0 w-7 h-7 rounded-full bg-[var(--orange)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm flex items-center justify-center">
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                        </span>
                        <div className="rounded-[14px] bg-[var(--yellow-soft)] border border-[var(--orange)]/45 px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--orange-ink)]">
                              {lang === 'mr'
                                ? 'दुसरी बस बदला'
                                : lang === 'hi'
                                  ? 'दूसरी बस बदलें'
                                  : 'Switch to 2nd Bus'}
                            </span>
                            <span className="text-[11px] font-bold text-[var(--ink)] gt-num">
                              {typeof activeDirectBus.transferWaitMin === 'number'
                                ? t.switchWaitTemplate.replace(
                                    '{m}',
                                    String(activeDirectBus.transferWaitMin)
                                  )
                                : t.waitUnknownLabel}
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
                        <div className="rounded-[16px] bg-[var(--green-soft)] border border-[var(--green)]/35 overflow-hidden">
                          <div className="px-3.5 pt-2.5 pb-2 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="px-2.5 py-0.5 rounded-md bg-[var(--green)] text-[var(--white)] text-[10.5px] font-extrabold gt-num uppercase">
                                Leg 2 · PMPML {activeDirectBus.legs[1].routeNumber}
                              </span>
                              <span className="text-[10.5px] font-bold text-[var(--muted)] gt-num">
                                {activeDirectBus.legs[1].liveSchedule?.nextBus
                                  ? `${t.nextBusLabel}: ${activeDirectBus.legs[1].liveSchedule.nextBus.routeNumber} · ${activeDirectBus.legs[1].liveSchedule.nextBus.etaMin} min`
                                  : t.liveGpsUnavailable}
                              </span>
                            </div>
                            <div className="text-[13px] font-extrabold text-[var(--ink)] leading-snug">
                              {activeDirectBus.legs[1].boardingStopName} → {activeDirectBus.legs[1].dropStopName}
                            </div>
                          </div>
                          <div className="grid grid-cols-3 divide-x divide-[var(--green)]/20 border-t border-[var(--green)]/20 bg-[var(--white)]/90">
                            <div className="px-2 py-2 text-center">
                              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                                {lang === 'mr' ? 'थांबे' : lang === 'hi' ? 'स्टॉप' : 'Stops'}
                              </div>
                              <div className="text-sm font-extrabold text-[var(--ink)] gt-num mt-0.5">
                                {activeDirectBus.legs[1].stopsCount}
                              </div>
                            </div>
                            <div className="px-2 py-2 text-center">
                              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                                {lang === 'mr' ? 'प्रवास वेळ' : lang === 'hi' ? 'यात्रा समय' : 'Ride Time'}
                              </div>
                              <div className="text-sm font-extrabold text-[var(--ink)] gt-num mt-0.5">
                                ~{activeDirectBus.legs[1].estimatedRideMin} min
                              </div>
                            </div>
                            <div className="px-2 py-2 text-center">
                              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                                {lang === 'mr' ? 'तिकीट' : lang === 'hi' ? 'किराया' : 'Fare'}
                              </div>
                              <div className="text-sm font-extrabold text-[var(--green)] gt-num mt-0.5">
                                ₹{activeDirectBus.legs[1].estimatedFareInr}
                              </div>
                            </div>
                          </div>
                          {/* Rule (b) Downstream Leg (Bus 2 in Switch Bus): GTFS frequency primary, live ping clearly labeled as "Active now at [Stop] · refreshes on arrival" */}
                          <div className="px-3 py-2 border-t border-[var(--green)]/20 bg-[var(--white)]/75 text-[11px] font-semibold text-[var(--ink)] gt-num space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold text-[var(--green)]">
                                {activeDirectBus.legs[1].frequencyText || t.pmpmlVerifiedNote}
                              </span>
                              {!activeDirectBus.legs[1].liveSchedule?.nextBus && (
                                <span className="px-1.5 py-0.5 rounded bg-[var(--cream)] border border-[var(--line)] text-[10px] font-bold text-[var(--muted)]">
                                  {t.scheduledLiveGpsUnavailable}
                                </span>
                              )}
                            </div>
                            {activeDirectBus.legs[1].liveSchedule?.nextBus && (
                              <div className="text-[10.5px] font-semibold text-[var(--muted)]">
                                {t.downstreamActiveAtTemplate.replace(
                                  '{stop}',
                                  activeDirectBus.legs[1].boardingStopName
                                )}{' '}
                                (Bus {activeDirectBus.legs[1].liveSchedule.nextBus.routeNumber} ·{' '}
                                {activeDirectBus.legs[1].liveSchedule.nextBus.etaMin} min)
                              </div>
                            )}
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

            {/* Direct Pedestrian Walk Card (Shown ONLY when <=350m) */}
            {directPrefersWalk && (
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
                      ? '३५० मीटरच्या आतच आहे — चालत जाणे सोपे आहे.'
                      : lang === 'hi'
                        ? '350 मीटर के भीतर है — पैदल जाना आसान है।'
                        : 'Under 350 m — easy pedestrian walk.')}
                </div>
              </div>
            )}

            {/* Luxury Symmetrical Pune RTA Fair Meter Auto Card (Real Fare vs Approx Fare) */}
            <div className="rounded-[18px] bg-[var(--white)] border border-[var(--yellow)] overflow-hidden shadow-[var(--shadow-sm)]">
              <div className="bg-[var(--yellow)] px-4 py-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--ink)]">
                  <CarFront className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'mr'
                      ? 'पुणे आरटीए रिक्षा भाडे'
                      : lang === 'hi'
                        ? 'पुणे आरटीए ऑटो किराया'
                        : 'Pune RTA Meter Auto'}
                  </span>
                </span>
                <span className="text-[11px] font-extrabold text-[var(--ink)] gt-num shrink-0">
                  {formatDistance(directAutoKm, { lang })} · ~{directAutoMin} min
                </span>
              </div>

              <div className="grid grid-cols-2 divide-x divide-[var(--line)] bg-[var(--yellow-soft)]/50 border-b border-[var(--line)]">
                <div className="px-3.5 py-3 text-center">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                    {lang === 'mr' ? 'रिक्षा मीटर भाडे' : lang === 'hi' ? 'असली मीटर किराया' : 'Real Fare'}
                  </div>
                  <div className="text-xl font-extrabold text-[var(--ink)] gt-num mt-0.5 leading-tight">
                    ₹{directAutoFareInr}
                  </div>
                </div>
                <div className="px-3.5 py-3 text-center">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                    {lang === 'mr' ? 'अंदाजे भाडे' : lang === 'hi' ? 'अनुमानित किराया' : 'Approx Fare'}
                  </div>
                  <div className="text-xl font-extrabold text-[var(--ink)] gt-num mt-0.5 leading-tight">
                    ₹{directAutoApproxMin}–₹{directAutoApproxMax}
                  </div>
                </div>
              </div>

              <div className="p-3.5 space-y-2.5 bg-[var(--white)]">
                <div className="text-[11.5px] font-semibold text-[var(--muted)] leading-snug text-center">
                  {lang === 'mr'
                    ? 'पहिले १.५ किमी ₹३० · त्यानंतर ₹२०/किमी · रात्री १२–५ फक्त +२५%'
                    : lang === 'hi'
                      ? 'पहले 1.5 किमी ₹30 · बाद में ₹20/किमी · रात 12–5 केवल +25%'
                      : '₹30 first 1.5 km · ₹20/km after · +25% night rule 12AM–5AM'}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void handleSpeakFare(
                      directAutoFareInr,
                      directAutoApproxMin,
                      directAutoApproxMax,
                      directAutoKm
                    )
                  }
                  className="w-full min-h-[48px] rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-3 py-2 text-xs font-extrabold text-[var(--ink)] inline-flex items-center justify-center gap-2 hover:brightness-[0.98] active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]"
                >
                  <Volume2 className={`w-4 h-4 ${speakingFare ? 'animate-pulse' : ''}`} />
                  <span>{speakFareLabel}</span>
                </button>
              </div>
            </div>

            {/* Compact Walk vs. Auto Distance Comparison Card (>350 m; informational only, never recommended as Best) */}
            {!directPrefersWalk && (
              <div className="rounded-[16px] border border-[var(--line)] bg-[var(--cream)] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[var(--line)] flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                    <Footprints className="w-3.5 h-3.5 text-[var(--blue)]" />
                    <span>
                      {lang === 'mr'
                        ? 'अंतर तुलना · चालत विरुद्ध रिक्षा'
                        : lang === 'hi'
                          ? 'दूरी तुलना · पैदल बनाम ऑटो'
                          : 'Distance Comparison · Walk vs. Auto'}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-2 divide-x divide-[var(--line)] bg-[var(--white)]">
                  <div className="px-3 py-2.5 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--blue)]">
                      {lang === 'mr' ? 'चालत मार्ग' : lang === 'hi' ? 'पैदल रास्ता' : 'Walk Route'}
                    </div>
                    <div className="text-sm font-extrabold text-[var(--ink)] gt-num mt-0.5">
                      {formatDistance(directWalkKm, { lang })}
                    </div>
                    <div className="text-[10.5px] font-semibold text-[var(--muted)] gt-num">
                      ~{directWalkMin} min
                    </div>
                  </div>
                  <div className="px-3 py-2.5 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink)]">
                      {lang === 'mr' ? 'रिक्षा रस्ता' : lang === 'hi' ? 'ऑटो सड़क' : 'Auto Road'}
                    </div>
                    <div className="text-sm font-extrabold text-[var(--ink)] gt-num mt-0.5">
                      {formatDistance(directAutoKm, { lang })}
                    </div>
                    <div className="text-[10.5px] font-semibold text-[var(--muted)] gt-num">
                      ~{directAutoMin} min
                    </div>
                  </div>
                </div>
                {directAutoKm - directWalkKm >= 0.12 && (
                  <div className="px-3.5 py-1.5 text-[11px] font-semibold text-[var(--muted)] text-center border-t border-[var(--line)] gt-num">
                    {lang === 'mr'
                      ? `चालत रस्ता रिक्षा रस्त्यापेक्षा ${formatDistance(directAutoKm - directWalkKm, { lang })} जवळचा आहे`
                      : lang === 'hi'
                        ? `पैदल रास्ता सड़क मार्ग से ${formatDistance(directAutoKm - directWalkKm, { lang })} छोटा है`
                        : `Walk shortcut is ${formatDistance(directAutoKm - directWalkKm, { lang })} shorter than the auto road route`}
                  </div>
                )}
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
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-4 py-2.5 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleViewOnMap}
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
