import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Navigation,
  TrainFront,
  Footprints,
  BusFront,
  CarFront,
  Flag,
  ArrowLeftRight,
  DoorOpen,
  Volume2,
  ScanLine,
  CheckCircle2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDistance } from '../lib/distance';
import { speakWithGeminiOrBrowser } from '../lib/audio';

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const latMid = ((a.lat + b.lat) * Math.PI) / 360;
  const dy = (b.lat - a.lat) * 111.32;
  const dx = (b.lng - a.lng) * 111.32 * Math.cos(latMid);
  return Math.hypot(dx, dy);
}

function getLineClasses(lineId: string | undefined) {
  if (lineId === 'aqua') {
    return {
      bgSoft: 'bg-[var(--aqua-line-soft)]',
      text: 'text-[var(--aqua-line-ink)]',
      solid: 'bg-[var(--aqua-line-active)]',
      border: 'border-[var(--aqua-line)]/45',
    };
  }
  if (lineId === 'purple') {
    return {
      bgSoft: 'bg-[var(--violet-soft)]',
      text: 'text-[var(--violet)]',
      solid: 'bg-[var(--violet)]',
      border: 'border-[var(--violet)]/35',
    };
  }
  return {
    bgSoft: 'bg-[var(--pink-soft)]',
    text: 'text-[var(--pink)]',
    solid: 'bg-[var(--pink)]',
    border: 'border-[var(--pink)]/35',
  };
}

interface NavStepItem {
  id: string;
  kind: 'first-mile' | 'metro' | 'bus' | 'transfer' | 'exit' | 'final';
  badge: string;
  title: string;
  subtitle: string;
  targetCoords: { lat: number; lng: number };
  lineId?: string;
  busNumbers?: string[];
  autoFareInr?: number;
  autoApproxMinInr?: number;
  autoApproxMaxInr?: number;
  bullets?: string[];
}

function getStepCardTheme(step: NavStepItem) {
  const lineColors = getLineClasses(step.lineId);
  if (step.kind === 'metro' || step.kind === 'transfer') {
    return {
      surface: `${lineColors.bgSoft} ${lineColors.border}`,
      badge: `${lineColors.solid} text-[var(--white)]`,
      accentText: lineColors.text,
    };
  }
  if (step.kind === 'bus' || step.kind === 'exit') {
    return {
      surface: 'bg-[var(--green-soft)]/70 border-[var(--green)]/30',
      badge: 'bg-[var(--green)] text-[var(--white)]',
      accentText: 'text-[var(--green)]',
    };
  }
  if (step.kind === 'final') {
    return {
      surface: 'bg-[var(--pink-soft)]/70 border-[var(--pink)]/30',
      badge: 'bg-[var(--pink)] text-[var(--white)]',
      accentText: 'text-[var(--pink)]',
    };
  }
  return {
    surface: 'bg-[var(--blue-soft)]/60 border-[var(--nav-blue)]/25',
    badge: 'bg-[var(--nav-blue)] text-[var(--white)]',
    accentText: 'text-[var(--nav-blue)]',
  };
}

export const ActiveTripDrawer: React.FC = () => {
  const {
    lang,
    t,
    activeDoorToDoorPlan,
    latestTripResult,
    userLocation,
    endActiveTrip,
    navigate,
  } = useApp();

  const [expanded, setExpanded] = useState(false);
  const [manualStepIdx, setManualStepIdx] = useState<number | null>(null);
  const [speaking, setSpeaking] = useState(false);

  const plan = activeDoorToDoorPlan;
  const selectedTopMode =
    latestTripResult?.preferredTopMode ||
    plan?.goalOptions?.find((o) => o.isWinner)?.mode ||
    plan?.recommendedTopMode ||
    (plan?.skipMetro ? 'auto_walk' : 'metro');
  const selectedDirectBusIdx = latestTripResult?.selectedDirectBusIndex ?? 0;
  const preferredFirstMile: 'walk' | 'bus' | 'switch_bus' | 'auto' =
    plan?.firstMile?.walkOnly || (plan?.firstMile?.distanceKm ?? 0) <= 0.35
      ? 'walk'
      : latestTripResult?.preferredFirstMile === 'auto'
        ? 'auto'
        : latestTripResult?.preferredFirstMile === 'switch_bus' &&
            (plan?.firstMile?.transferBuses?.length ?? 0) > 0
          ? 'switch_bus'
          : latestTripResult?.preferredFirstMile === 'bus' &&
              (plan?.firstMile?.buses?.length ?? 0) > 0
            ? 'bus'
            : (plan?.firstMile?.buses?.length ?? 0) > 0
              ? 'bus'
              : 'auto';
  const recModeRaw = plan?.modeRecommendation?.recommendedMode;
  const narrowedRecLastMile: 'walk' | 'bus' | 'auto' =
    recModeRaw === 'walk' || recModeRaw === 'bus' || recModeRaw === 'auto'
      ? recModeRaw
      : (plan?.pmpmlOption?.matches?.length ?? 0) > 0
        ? 'bus'
        : 'auto';
  const preferredLastMile: 'walk' | 'bus' | 'switch_bus' | 'auto' =
    plan?.lastMileWalk?.walkOnly
      ? 'walk'
      : latestTripResult?.preferredLastMile || narrowedRecLastMile;

  useEffect(() => {
    setManualStepIdx(null);
  }, [
    plan?.destination.name,
    plan?.origin.label,
    selectedTopMode,
    selectedDirectBusIdx,
    preferredFirstMile,
    preferredLastMile,
  ]);

  const steps = useMemo<NavStepItem[]>(() => {
    if (!plan || plan.status !== 'ok') return [];
    const list: NavStepItem[] = [];
    const metro = plan.metroLeg;
    const firstMile = plan.firstMile;
    const lastMileWalk = plan.lastMileWalk;
    const isLastMileWalkOnly = Boolean(lastMileWalk?.walkOnly);
    const allLastBuses = Array.from(new Set((plan.pmpmlOption?.matches ?? []).map((b) => b.routeNumber)));
    const firstBuses = Array.from(new Set((firstMile?.buses ?? []).map((b) => b.routeNumber)));
    const topLastBus = plan.pmpmlOption?.matches?.[0] ?? null;

    // ── MODE A: DIRECT / 1-TRANSFER PMPML BUS ──────────────────────────
    const directItins = plan.directBusOption?.itineraries ?? [];
    const chosenBusItin = directItins[selectedDirectBusIdx] ?? directItins[0] ?? null;
    if (selectedTopMode === 'direct_bus' && chosenBusItin && chosenBusItin.legs.length > 0) {
      const leg1 = chosenBusItin.legs[0];
      const leg2 = chosenBusItin.legs[1];
      const lastLeg = leg2 ?? leg1;

      const leg1Nums =
        chosenBusItin.allRouteNumbers && chosenBusItin.allRouteNumbers.length > 0
          ? chosenBusItin.allRouteNumbers
          : leg1.allRouteNumbers && leg1.allRouteNumbers.length > 0
            ? leg1.allRouteNumbers
            : [leg1.routeNumber];

      list.push({
        id: 'bus-walk-start',
        kind: 'first-mile',
        badge: lang === 'mr' ? 'पायरी १' : lang === 'hi' ? 'चरण 1' : 'Step 1',
        title:
          chosenBusItin.walkToFirstStopKm <= 0.35
            ? `Walk to ${leg1.boardingStopName}`
            : `Reach ${leg1.boardingStopName}`,
        subtitle: `${formatDistance(chosenBusItin.walkToFirstStopKm, { lang })} · ~${chosenBusItin.walkToFirstStopMin} min`,
        targetCoords: leg1.boardingStopCoords,
      });

      list.push({
        id: 'bus-leg-1',
        kind: 'bus',
        badge: leg1Nums.length > 1 ? `PMPML (${leg1Nums.length} buses)` : `PMPML ${leg1Nums[0]}`,
        title: `${leg1.boardingStopName} → ${leg1.dropStopName}`,
        subtitle: `${leg1.stopsCount} stops · ~${leg1.estimatedRideMin} min · ₹${leg1.estimatedFareInr}`,
        targetCoords: leg1.dropStopCoords,
        busNumbers: leg1Nums,
      });

      if (chosenBusItin.kind === 'one_transfer' && leg2) {
        list.push({
          id: 'bus-switch',
          kind: 'transfer',
          badge: lang === 'mr' ? 'बस बदला' : lang === 'hi' ? 'बस बदलें' : 'Bus Switch',
          title: `Switch at ${chosenBusItin.transferStopName || leg2.boardingStopName}`,
          subtitle: `Board PMPML ${leg2.routeNumber} → ${leg2.dropStopName} (₹${leg2.estimatedFareInr})`,
          targetCoords: leg2.boardingStopCoords,
          busNumbers: [leg2.routeNumber],
        });
      }

      list.push({
        id: 'bus-final',
        kind: 'final',
        badge: lang === 'mr' ? 'पोहोचा' : lang === 'hi' ? 'पहुंचें' : 'Arrive',
        title: plan.destination.name,
        subtitle: `${chosenBusItin.walkFromLastStopKm <= 0.35 ? 'Walk ' : ''}${formatDistance(chosenBusItin.walkFromLastStopKm, { lang })} (~${chosenBusItin.walkFromLastStopMin} min) from ${lastLeg.dropStopName}`,
        targetCoords: plan.destination.coords,
      });
      return list;
    }

    // ── MODE B: DIRECT AUTO / WALK (or Metro Skipped <1.5km) ───────────
    if (selectedTopMode === 'auto_walk' || plan.skipMetro || !metro) {
      const directOpt = plan.directAutoWalkOption;
      const preferWalk = Boolean(directOpt?.preferWalk);
      const walkKm = directOpt?.walk.distanceKm ?? plan.autoOption.distanceKm;
      const walkMin = directOpt?.walk.durationMin ?? Math.max(2, Math.round(walkKm * 12));
      const autoKm = directOpt?.auto.distanceKm ?? plan.autoOption.distanceKm;
      const autoFare = directOpt?.auto.finalFareInr ?? plan.autoOption.finalFareInr;
      const autoMin = directOpt?.auto.approxMinInr ?? Math.max(30, autoFare - 20);
      const autoMax = directOpt?.auto.approxMaxInr ?? autoFare + 20;

      const directSubtitle = preferWalk
        ? `Walk ${formatDistance(walkKm, { lang })} · ~${walkMin} min (Free)`
        : `${formatDistance(autoKm, { lang })} · Fair Auto ₹${autoFare} (Approx ₹${autoMin}–₹${autoMax})`;

      list.push({
        id: 'direct',
        kind: 'final',
        badge: preferWalk
          ? lang === 'mr'
            ? 'थेट चालत'
            : lang === 'hi'
              ? 'सीधा पैदल'
              : 'Direct Walk'
          : lang === 'mr'
            ? 'थेट रिक्षा'
            : lang === 'hi'
              ? 'सीधा ऑटो'
              : 'Direct Auto',
        title: plan.destination.name,
        subtitle: directSubtitle,
        targetCoords: plan.destination.coords,
        autoFareInr: preferWalk ? undefined : autoFare,
        autoApproxMinInr: preferWalk ? undefined : autoMin,
        autoApproxMaxInr: preferWalk ? undefined : autoMax,
      });
      return list;
    }

    // ── MODE C: METRO JOURNEY ──────────────────────────────────────────
    // 1. First mile to boarding station (strict <=350m walk-only; Bus/Switch Bus/Auto beyond 350m)
    const walkOnlyStart = Boolean(firstMile && (firstMile.walkOnly || firstMile.distanceKm <= 0.35));
    const fmAutoInr = firstMile?.estimatedAutoInr ?? 30;
    const fmAutoMin = firstMile?.estimatedAutoApproxMinInr ?? Math.max(30, fmAutoInr - 20);
    const fmAutoMax = firstMile?.estimatedAutoApproxMaxInr ?? fmAutoInr + 20;
    const fmTopBus = firstMile?.buses?.[0] ?? null;
    const fmTopTransfer = firstMile?.transferBuses?.[0] ?? null;
    const useFirstMileBus = !walkOnlyStart && preferredFirstMile === 'bus' && fmTopBus !== null;
    const useFirstMileSwitch =
      !walkOnlyStart && preferredFirstMile === 'switch_bus' && fmTopTransfer !== null;
    list.push({
      id: 'first-mile',
      kind: 'first-mile',
      badge: lang === 'mr' ? 'पायरी १' : lang === 'hi' ? 'चरण 1' : 'Step 1',
      title: walkOnlyStart
        ? `${metro.boardingStation.name} Metro`
        : `Reach ${metro.boardingStation.name} Metro`,
      subtitle: walkOnlyStart
        ? `Walk ${formatDistance(firstMile?.distanceKm ?? 0.15, { lang })} (~${firstMile?.walkMin ?? 2} min) to gate`
        : useFirstMileBus && fmTopBus
          ? `${formatDistance(firstMile?.distanceKm ?? 0, { lang })} · PMPML Bus ${fmTopBus.routeNumber} from ${fmTopBus.boardingStopName} (₹${fmTopBus.estimatedFareInr})`
          : useFirstMileSwitch && fmTopTransfer && fmTopTransfer.legs[1]
            ? `Switch Bus ${fmTopTransfer.legs[0].routeNumber} → ${fmTopTransfer.legs[1].routeNumber} via ${fmTopTransfer.transferStopName} (₹${fmTopTransfer.totalFareInr})`
            : firstMile
              ? `${formatDistance(firstMile.distanceKm, { lang })} · Fair Auto ₹${fmAutoInr} (Approx ₹${fmAutoMin}–₹${fmAutoMax})`
              : `Head to ${metro.boardingStation.name}`,
      targetCoords: { lat: metro.boardingStation.lat, lng: metro.boardingStation.lng },
      busNumbers: useFirstMileBus
        ? firstBuses
        : useFirstMileSwitch && fmTopTransfer
          ? fmTopTransfer.legs.map((l) => l.routeNumber)
          : undefined,
      autoFareInr: !walkOnlyStart && !useFirstMileBus && !useFirstMileSwitch ? fmAutoInr : undefined,
      autoApproxMinInr: !walkOnlyStart && !useFirstMileBus && !useFirstMileSwitch ? fmAutoMin : undefined,
      autoApproxMaxInr: !walkOnlyStart && !useFirstMileBus && !useFirstMileSwitch ? fmAutoMax : undefined,
    });

    // 2. Metro ride
    const primaryLine = metro.linesUsed[0] || metro.boardingStation.line;
    list.push({
      id: 'metro-ride',
      kind: 'metro',
      badge:
        primaryLine === 'aqua'
          ? 'Blue Line'
          : primaryLine === 'purple'
            ? 'Purple Line'
            : 'Pink Line',
      title: `Platform ${metro.boardingPlatform?.platformNumber ?? 1} · ${metro.boardingPlatform?.towards || metro.alightingStation.name}`,
      subtitle: `${metro.stopsCount} stops · ~${metro.estimatedRideMin} min · ₹${metro.estimatedMetroFareInr}`,
      targetCoords: metro.interchangeTransfer
        ? { lat: 18.5269, lng: 73.858 }
        : { lat: metro.alightingStation.lat, lng: metro.alightingStation.lng },
      lineId: primaryLine,
    });

    // 3. Optional District Court floor change
    if (metro.linesUsed.length > 1 || metro.interchangeTransfer) {
      const nextLine = metro.linesUsed[1] || metro.alightingStation.line;
      const tr = metro.interchangeTransfer;
      list.push({
        id: 'transfer',
        kind: 'transfer',
        badge: 'District Court Switch',
        title: tr
          ? `${tr.fromFloorLabel} → ${tr.toFloorLabel}`
          : 'Switch line at District Court',
        subtitle: tr
          ? `Platform ${tr.nextPlatform.platformNumber} · ${tr.nextPlatform.towards}`
          : metro.interchangeNote || 'Follow interchange signs',
        targetCoords: { lat: 18.5269, lng: 73.858 },
        lineId: nextLine,
        bullets: tr?.stepByStep,
      });
    }

    // 4. Alight & Exit
    list.push({
      id: 'exit',
      kind: 'exit',
      badge: 'Exit Station',
      title: `${metro.alightingStation.name} · ${metro.recommendedExit.label}`,
      subtitle: metro.recommendedExit.side,
      targetCoords: metro.recommendedExit.coords,
    });

    // 5. Final destination (clean Walk-Only <=350m without auto/bus clutter)
    if (isLastMileWalkOnly) {
      const exitWalkKm = lastMileWalk?.distanceKm ?? plan.autoOption.distanceKm;
      const exitWalkMin = lastMileWalk?.durationMin ?? Math.max(1, Math.round(exitWalkKm * 12));
      list.push({
        id: 'final',
        kind: 'final',
        badge: lang === 'mr' ? 'चालत पोहोचा' : lang === 'hi' ? 'पैदल पहुंचें' : 'Walk from Exit',
        title: plan.destination.name,
        subtitle:
          lastMileWalk?.guidanceNote ||
          `Walk ${formatDistance(exitWalkKm, { lang })} (~${exitWalkMin} min) from station exit`,
        targetCoords: plan.destination.coords,
      });
    } else {
      const lastAutoInr = plan.autoOption.finalFareInr;
      const lastAutoMin = plan.autoOption.approxMinInr ?? Math.max(30, lastAutoInr - 20);
      const lastAutoMax = plan.autoOption.approxMaxInr ?? lastAutoInr + 20;
      const topLastTransfer = plan.pmpmlOption?.transferMatches?.[0] ?? null;
      const finalSubtitle =
        preferredLastMile === 'walk' && (lastMileWalk?.distanceKm ?? plan.autoOption.distanceKm) <= 1.0
          ? `Walk ${formatDistance(lastMileWalk?.distanceKm ?? plan.autoOption.distanceKm, { lang })}`
          : preferredLastMile === 'bus' && topLastBus
            ? `Bus ${topLastBus.routeNumber} (₹${topLastBus.estimatedFareInr})`
            : preferredLastMile === 'switch_bus' && topLastTransfer && topLastTransfer.legs[1]
              ? `Switch Bus ${topLastTransfer.legs[0].routeNumber} → ${topLastTransfer.legs[1].routeNumber} via ${topLastTransfer.transferStopName} (₹${topLastTransfer.totalFareInr})`
              : `${formatDistance(plan.autoOption.distanceKm, { lang })} · Auto ₹${lastAutoInr} (₹${lastAutoMin}–₹${lastAutoMax})`;

      list.push({
        id: 'final',
        kind: 'final',
        badge: lang === 'mr' ? 'शेवटचा टप्पा' : lang === 'hi' ? 'अंतिम चरण' : 'Arrive',
        title: plan.destination.name,
        subtitle: finalSubtitle,
        targetCoords: plan.destination.coords,
        busNumbers:
          preferredLastMile === 'switch_bus' && topLastTransfer
            ? topLastTransfer.legs.map((l) => l.routeNumber)
            : allLastBuses,
        autoFareInr: lastAutoInr,
        autoApproxMinInr: lastAutoMin,
        autoApproxMaxInr: lastAutoMax,
      });
    }

    return list;
  }, [plan, lang, preferredFirstMile, preferredLastMile, selectedTopMode, selectedDirectBusIdx]);

  // Live GPS proximity step detection
  const liveProgress = useMemo(() => {
    if (!plan || plan.status !== 'ok' || !steps.length) {
      return { autoIdx: 0, distToDestKm: null as number | null, arrived: false };
    }
    if (!userLocation) {
      return { autoIdx: 0, distToDestKm: null as number | null, arrived: false };
    }
    const distDest = haversineKm(userLocation, plan.destination.coords);
    if (distDest <= 0.14) {
      return { autoIdx: steps.length - 1, distToDestKm: distDest, arrived: true };
    }
    if (!plan.skipMetro && plan.metroLeg) {
      const distBoard = haversineKm(userLocation, {
        lat: plan.metroLeg.boardingStation.lat,
        lng: plan.metroLeg.boardingStation.lng,
      });
      const distAlight = haversineKm(userLocation, {
        lat: plan.metroLeg.alightingStation.lat,
        lng: plan.metroLeg.alightingStation.lng,
      });
      if (distAlight <= 0.35) {
        return { autoIdx: steps.length - 1, distToDestKm: distDest, arrived: false };
      }
      if (distBoard <= 0.25) {
        return { autoIdx: Math.min(1, steps.length - 1), distToDestKm: distDest, arrived: false };
      }
    }
    return { autoIdx: 0, distToDestKm: distDest, arrived: false };
  }, [plan, steps.length, userLocation]);

  if (!plan || plan.status !== 'ok' || steps.length === 0) return null;

  const activeIdx =
    manualStepIdx !== null && manualStepIdx >= 0 && manualStepIdx < steps.length
      ? manualStepIdx
      : liveProgress.autoIdx;
  const activeStep = steps[activeIdx];
  const activeTheme = getStepCardTheme(activeStep);

  const distToActiveKm = userLocation
    ? haversineKm(userLocation, activeStep.targetCoords)
    : null;

  const endTripLabel =
    lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip';

  const handleSpeakCurrentStep = async () => {
    if (speaking) return;
    setSpeaking(true);
    try {
      const spoken = `${activeStep.title}. ${activeStep.subtitle}`;
      await speakWithGeminiOrBrowser({ text: spoken, lang });
    } finally {
      setSpeaking(false);
    }
  };

  return (
    <section
      aria-label="Live trip navigation drawer"
      className={`shrink-0 bg-[var(--white)] border-t border-[var(--line)] rounded-t-[20px] shadow-[0_-8px_24px_rgba(22,22,34,0.1)] flex flex-col overflow-hidden transition-all duration-300 z-30 lg:absolute lg:bottom-4 lg:left-4 lg:z-30 lg:w-[430px] lg:rounded-[20px] lg:border lg:shadow-[var(--shadow-hard)] ${
        expanded ? 'max-h-[68%] lg:max-h-[68dvh]' : 'max-h-[38%] lg:max-h-[52dvh]'
      }`}
    >
      {/* Slim Top Handle Bar */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-label={expanded ? 'Collapse trip steps' : 'Expand all steps'}
        className="shrink-0 w-full min-h-[42px] px-3.5 py-2 border-b border-[var(--line)] flex items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-full bg-[var(--nav-blue)] text-[var(--white)] flex items-center justify-center shrink-0">
            {liveProgress.arrived ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <Navigation className="w-3 h-3" />
            )}
          </span>
          <div className="min-w-0 flex items-baseline gap-1.5">
            <span className="text-xs font-extrabold text-[var(--ink)] truncate">
              {plan.destination.name}
            </span>
            {liveProgress.distToDestKm !== null && (
              <span className="text-[11px] font-semibold text-[var(--muted)] gt-num shrink-0">
                · {formatDistance(liveProgress.distToDestKm, { lang, compact: true })}
              </span>
            )}
          </div>
        </div>

        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--ink)] shrink-0">
          <span>{expanded ? 'Hide' : `Steps (${steps.length})`}</span>
          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </span>
      </button>

      {/* Scrollable Body (Active Step OR Full Timeline) + Always-Visible Pinned Footer */}
      {!expanded ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto gt-no-scrollbar px-3.5 py-2">
            <div className={`rounded-[14px] border px-3 py-2 flex items-start justify-between gap-2 ${activeTheme.surface}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] font-bold">
                  <span className={activeTheme.accentText}>{activeStep.badge}</span>
                  <span className="text-[var(--muted)] gt-num">
                    · {activeIdx + 1}/{steps.length}
                  </span>
                  {distToActiveKm !== null && (
                    <span className="text-[var(--muted)] gt-num">
                      · {formatDistance(distToActiveKm, { lang, compact: true })}
                    </span>
                  )}
                </div>

                <div className="text-[13px] font-extrabold text-[var(--ink)] mt-0.5 leading-snug">
                  {activeStep.title}
                </div>
                <div className="text-[11.5px] font-medium text-[var(--muted)] leading-snug">
                  {activeStep.subtitle}
                </div>

                {(typeof activeStep.autoFareInr === 'number' ||
                  (activeStep.busNumbers && activeStep.busNumbers.length > 0)) && (
                  <div className="flex flex-wrap items-center gap-1 mt-1.5">
                    {typeof activeStep.autoFareInr === 'number' && (
                      <span className="px-2 py-0.5 rounded bg-[var(--yellow-soft)] border border-[var(--yellow)] text-[var(--ink)] text-[10px] font-extrabold inline-flex items-center gap-1 gt-num">
                        <CarFront className="w-3 h-3" />
                        <span>
                          ₹{activeStep.autoFareInr}
                          {typeof activeStep.autoApproxMinInr === 'number' &&
                          typeof activeStep.autoApproxMaxInr === 'number'
                            ? ` (₹${activeStep.autoApproxMinInr}–₹${activeStep.autoApproxMaxInr})`
                            : ''}
                        </span>
                      </span>
                    )}
                    {activeStep.busNumbers && activeStep.busNumbers.length > 0 && (
                      <>
                        <BusFront className="w-3 h-3 text-[var(--green)] ml-0.5 shrink-0" />
                        {activeStep.busNumbers.map((num) => (
                          <span
                            key={num}
                            className="px-1.5 py-0.5 rounded bg-[var(--white)] text-[var(--green)] border border-[var(--green)]/30 text-[10px] font-extrabold gt-num"
                          >
                            {num}
                          </span>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigate('/guide')}
                    aria-label={t.guideTitle}
                    className="gt-icon-btn !w-9 !h-9 !bg-[var(--white)] !text-[var(--ink)] !border-[var(--line)] hover:!bg-[var(--track)]"
                  >
                    <ScanLine className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSpeakCurrentStep()}
                    aria-label="Speak current step"
                    className="gt-icon-btn !w-9 !h-9 !bg-[var(--white)] !text-[var(--ink)] !border-[var(--line)] hover:!bg-[var(--track)]"
                  >
                    <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse text-[var(--nav-blue)]' : ''}`} />
                  </button>
                </div>
                {steps.length > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={activeIdx === 0}
                      onClick={() => setManualStepIdx(Math.max(0, activeIdx - 1))}
                      aria-label="Previous step"
                      className="w-7 h-7 rounded-full bg-[var(--white)] border border-[var(--line)] text-[var(--ink)] inline-flex items-center justify-center disabled:opacity-35"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={activeIdx >= steps.length - 1}
                      onClick={() => setManualStepIdx(Math.min(steps.length - 1, activeIdx + 1))}
                      aria-label="Next step"
                      className="w-7 h-7 rounded-full bg-[var(--white)] border border-[var(--line)] text-[var(--ink)] inline-flex items-center justify-center disabled:opacity-35"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Always-Visible Pinned Bottom Action Bar */}
          <div className="shrink-0 px-3.5 py-2 border-t border-[var(--line)] bg-[var(--white)] grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => navigate('/plan/result')}
              className="min-h-[42px] rounded-[12px] bg-[var(--cream)] border border-[var(--line)] text-xs font-bold text-[var(--ink)] inline-flex items-center justify-center active:scale-[0.98] transition-transform"
            >
              {latestTripResult ? 'Full Plan' : 'Details'}
            </button>
            <button
              type="button"
              onClick={() => endActiveTrip()}
              className="gt-btn-end-trip min-h-[42px] rounded-[12px] text-xs inline-flex items-center justify-center"
            >
              {endTripLabel}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pt-2 pb-4 space-y-2 gt-no-scrollbar">
            {steps.map((step, idx) => {
              const isCurrent = idx === activeIdx;
              const lineColors = getLineClasses(step.lineId);
              const theme = getStepCardTheme(step);

              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setManualStepIdx(idx)}
                  className={`w-full text-left rounded-[14px] border p-2.5 transition-all flex items-start gap-2.5 ${
                    isCurrent
                      ? `${theme.surface} ring-1 ring-[var(--ink)]/20`
                      : 'bg-[var(--cream)] border-[var(--line)]'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                      step.kind === 'final'
                        ? 'bg-[var(--pink)] text-[var(--white)]'
                        : step.kind === 'metro' || step.kind === 'transfer'
                          ? `${lineColors.solid} text-[var(--white)]`
                          : step.kind === 'bus' || step.kind === 'exit'
                            ? 'bg-[var(--green)] text-[var(--white)]'
                            : 'bg-[var(--nav-blue)] text-[var(--white)]'
                    }`}
                  >
                    {step.kind === 'first-mile' ? (
                      typeof step.autoFareInr === 'number' ? (
                        <CarFront className="w-3 h-3" />
                      ) : step.busNumbers && step.busNumbers.length > 0 ? (
                        <BusFront className="w-3 h-3" />
                      ) : (
                        <Footprints className="w-3 h-3" />
                      )
                    ) : step.kind === 'metro' ? (
                      <TrainFront className="w-3 h-3" />
                    ) : step.kind === 'bus' ? (
                      <BusFront className="w-3 h-3" />
                    ) : step.kind === 'transfer' ? (
                      <ArrowLeftRight className="w-3 h-3" />
                    ) : step.kind === 'exit' ? (
                      <DoorOpen className="w-3 h-3" />
                    ) : (
                      <Flag className="w-3 h-3" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold">
                      <span
                        className={
                          step.kind === 'final'
                            ? 'text-[var(--pink)]'
                            : step.kind === 'metro' || step.kind === 'transfer'
                              ? lineColors.text
                              : step.kind === 'bus' || step.kind === 'exit'
                                ? 'text-[var(--green)]'
                                : 'text-[var(--nav-blue)]'
                        }
                      >
                        {step.badge}
                      </span>
                      {isCurrent && (
                        <span className="text-[var(--nav-blue)] font-extrabold">Now</span>
                      )}
                    </div>

                    <div className="text-xs font-extrabold text-[var(--ink)] leading-snug">
                      {step.title}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--muted)] leading-snug">
                      {step.subtitle}
                    </div>

                    {step.bullets && step.bullets.length > 0 && (
                      <ol className="m-0 pl-4 space-y-0.5 text-[11px] font-medium text-[var(--ink)] pt-0.5">
                        {step.bullets.map((b, bIdx) => (
                          <li key={bIdx}>{b}</li>
                        ))}
                      </ol>
                    )}

                    {(typeof step.autoFareInr === 'number' ||
                      (step.busNumbers && step.busNumbers.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-1 pt-1">
                        {typeof step.autoFareInr === 'number' && (
                          <span className="px-2 py-0.5 rounded bg-[var(--yellow-soft)] border border-[var(--yellow)] text-[var(--ink)] text-[10px] font-extrabold inline-flex items-center gap-1 gt-num">
                            <CarFront className="w-3 h-3" />
                            <span>
                              ₹{step.autoFareInr}
                              {typeof step.autoApproxMinInr === 'number' &&
                              typeof step.autoApproxMaxInr === 'number'
                                ? ` (₹${step.autoApproxMinInr}–₹${step.autoApproxMaxInr})`
                                : ''}
                            </span>
                          </span>
                        )}
                        {step.busNumbers && step.busNumbers.length > 0 && (
                          <>
                            <BusFront className="w-3 h-3 text-[var(--green)] shrink-0" />
                            {step.busNumbers.map((num) => (
                              <span
                                key={num}
                                className="px-1.5 py-0.5 rounded bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green)]/25 text-[10px] font-extrabold gt-num"
                              >
                                {num}
                              </span>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="shrink-0 px-3.5 py-2 border-t border-[var(--line)] bg-[var(--white)] grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleSpeakCurrentStep()}
              className="min-h-[42px] rounded-[12px] bg-[var(--white)] border border-[var(--line)] text-xs font-bold text-[var(--ink)] inline-flex items-center justify-center gap-1.5 hover:bg-[var(--cream)]"
            >
              <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse text-[var(--nav-blue)]' : ''}`} />
              <span>Speak Step</span>
            </button>
            <button
              type="button"
              onClick={() => endActiveTrip()}
              className="gt-btn-end-trip min-h-[42px] rounded-[12px] text-xs inline-flex items-center justify-center"
            >
              {endTripLabel}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
