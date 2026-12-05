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
  CircleStop,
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
  kind: 'first-mile' | 'metro' | 'transfer' | 'exit' | 'final';
  badge: string;
  title: string;
  subtitle: string;
  targetCoords: { lat: number; lng: number };
  lineId?: string;
  busNumbers?: string[];
  autoFareInr?: number;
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
  if (step.kind === 'exit') {
    return {
      surface: 'bg-[var(--green-soft)]/75 border-[var(--green)]/35',
      badge: 'bg-[var(--green)] text-[var(--white)]',
      accentText: 'text-[var(--green)]',
    };
  }
  if (step.kind === 'final') {
    return {
      surface: 'bg-[var(--pink-soft)]/75 border-[var(--pink)]/35',
      badge: 'bg-[var(--pink)] text-[var(--white)]',
      accentText: 'text-[var(--pink)]',
    };
  }
  return {
    surface: 'bg-[var(--blue-soft)]/65 border-[var(--nav-blue)]/30',
    badge: 'bg-[var(--nav-blue)] text-[var(--white)]',
    accentText: 'text-[var(--nav-blue)]',
  };
}

export const ActiveTripDrawer: React.FC = () => {
  const {
    lang,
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
  const preferredLastMile =
    latestTripResult?.preferredLastMile ||
    plan?.modeRecommendation?.recommendedMode ||
    'auto';

  useEffect(() => {
    setManualStepIdx(null);
  }, [plan?.destination.name, plan?.origin.label]);

  const steps = useMemo<NavStepItem[]>(() => {
    if (!plan || plan.status !== 'ok') return [];
    const list: NavStepItem[] = [];
    const metro = plan.metroLeg;
    const firstMile = plan.firstMile;
    const allLastBuses = Array.from(new Set((plan.pmpmlOption?.matches ?? []).map((b) => b.routeNumber)));
    const firstBuses = Array.from(new Set((firstMile?.buses ?? []).map((b) => b.routeNumber)));
    const topLastBus = plan.pmpmlOption?.matches?.[0] ?? null;

    if (plan.skipMetro || !metro) {
      const directSubtitle =
        preferredLastMile === 'walk'
          ? `Walk ${formatDistance(plan.autoOption.distanceKm, { lang })} (~${Math.max(3, Math.round(plan.autoOption.distanceKm * 12))} min)`
          : preferredLastMile === 'bus' && topLastBus
            ? `PMPML ${topLastBus.routeNumber} → ${plan.destination.name} (~₹${topLastBus.estimatedFareInr})`
            : `${formatDistance(plan.autoOption.distanceKm, { lang })} · Fair Auto ~₹${plan.autoOption.finalFareInr}`;
      list.push({
        id: 'direct',
        kind: 'final',
        badge: lang === 'mr' ? 'थेट प्रवास' : lang === 'hi' ? 'सीधा रास्ता' : 'Direct Route',
        title: `Arrive at ${plan.destination.name}`,
        subtitle: directSubtitle,
        targetCoords: plan.destination.coords,
        busNumbers: allLastBuses,
        autoFareInr: plan.autoOption.finalFareInr,
      });
      return list;
    }

    // 1. First mile to boarding station
    const nearBoardingStation = Boolean(firstMile && firstMile.distanceKm <= 0.15);
    list.push({
      id: 'first-mile',
      kind: 'first-mile',
      badge: lang === 'mr' ? 'पायरी १ · सुरुवात' : lang === 'hi' ? 'चरण 1 · शुरुआत' : 'Step 1 · Reach Metro',
      title: nearBoardingStation
        ? `At ${metro.boardingStation.name} Metro`
        : `Reach ${metro.boardingStation.name} Metro`,
      subtitle: nearBoardingStation
        ? `Enter station gate (~${firstMile?.walkMin ?? 2} min walk)`
        : firstMile
          ? `${formatDistance(firstMile.distanceKm, { lang })} · Walk ~${firstMile.walkMin}m or Auto ~₹${firstMile.estimatedAutoInr}`
          : `Head towards ${metro.boardingStation.name} Metro`,
      targetCoords: { lat: metro.boardingStation.lat, lng: metro.boardingStation.lng },
      busNumbers: firstBuses,
      autoFareInr: nearBoardingStation ? undefined : firstMile?.estimatedAutoInr,
    });

    // 2. Metro ride
    const primaryLine = metro.linesUsed[0] || metro.boardingStation.line;
    list.push({
      id: 'metro-ride',
      kind: 'metro',
      badge:
        primaryLine === 'aqua'
          ? 'Blue Line Metro'
          : primaryLine === 'purple'
            ? 'Purple Line Metro'
            : 'Pink Line Metro',
      title: `Board Platform ${metro.boardingPlatform?.platformNumber ?? 1} · Towards ${metro.boardingPlatform?.towards || metro.alightingStation.name}`,
      subtitle: `${metro.boardingPlatform?.floorLabel || 'Station Platform'} · ${metro.stopsCount} stops (~${metro.estimatedRideMin} min · ₹${metro.estimatedMetroFareInr})`,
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
        badge: 'Change Metro · District Court',
        title: tr
          ? `${tr.fromFloorLabel} → ${tr.toFloorLabel}`
          : 'Switch lines at District Court',
        subtitle: tr
          ? `Board Platform ${tr.nextPlatform.platformNumber} towards ${tr.nextPlatform.towards}`
          : metro.interchangeNote || 'Follow station signs to connecting line',
        targetCoords: { lat: 18.5269, lng: 73.858 },
        lineId: nextLine,
        bullets: tr?.stepByStep,
      });
    }

    // 4. Alight & Exit
    list.push({
      id: 'exit',
      kind: 'exit',
      badge: 'Alight & Exit',
      title: `Get off at ${metro.alightingStation.name} · ${metro.recommendedExit.label}`,
      subtitle: `${metro.recommendedExit.side}${metro.alightingFloorLabel ? ` · ${metro.alightingFloorLabel}` : ''}`,
      targetCoords: metro.recommendedExit.coords,
    });

    // 5. Final destination (no duplicate station header)
    const finalSubtitle =
      preferredLastMile === 'walk'
        ? `Walk ${formatDistance(plan.autoOption.distanceKm, { lang })} (~${Math.max(3, Math.round(plan.autoOption.distanceKm * 12))} min)`
        : preferredLastMile === 'bus' && topLastBus
          ? `Take PMPML ${topLastBus.routeNumber} (~₹${topLastBus.estimatedFareInr}) · ${formatDistance(topLastBus.walkToDestinationKm, { lang })} walk`
          : `${formatDistance(plan.autoOption.distanceKm, { lang })} · Fair Auto ~₹${plan.autoOption.finalFareInr}`;

    list.push({
      id: 'final',
      kind: 'final',
      badge: lang === 'mr' ? 'अंतिम टप्पा' : lang === 'hi' ? 'अंतिम चरण' : 'Final Stretch',
      title: `Arrive at ${plan.destination.name}`,
      subtitle: finalSubtitle,
      targetCoords: plan.destination.coords,
      busNumbers: allLastBuses,
      autoFareInr: plan.autoOption.finalFareInr,
    });

    return list;
  }, [plan, lang, preferredLastMile]);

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
  const nextStep = activeIdx < steps.length - 1 ? steps[activeIdx + 1] : null;
  const activeTheme = getStepCardTheme(activeStep);

  const distToActiveKm = userLocation
    ? haversineKm(userLocation, activeStep.targetCoords)
    : null;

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
      className={`shrink-0 bg-[var(--white)] border-t border-[var(--line)] rounded-t-[22px] shadow-[0_-8px_28px_rgba(22,22,34,0.12)] flex flex-col transition-all duration-300 z-30 ${
        expanded ? 'h-[62%]' : 'max-h-[37%]'
      }`}
    >
      {/* Top 3-Line Accent & Drag/Toggle Handle */}
      <div className="shrink-0">
        <div className="grid grid-cols-3 h-1 w-full rounded-t-[22px] overflow-hidden" aria-hidden="true">
          <span className="bg-[var(--violet)]" />
          <span className="bg-[var(--aqua-line)]" />
          <span className="bg-[var(--pink)]" />
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse trip steps' : 'Expand all door-to-door steps'}
          className="w-full min-h-[40px] px-3.5 py-1.5 flex items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-full bg-[var(--nav-blue)] text-[var(--white)] flex items-center justify-center shrink-0">
              {liveProgress.arrived ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Navigation className="w-3.5 h-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--nav-blue)]">
                  {liveProgress.arrived
                    ? lang === 'mr'
                      ? 'तुम्ही पोहोचलात'
                      : lang === 'hi'
                        ? 'आप पहुँच गए'
                        : 'Arrived'
                    : lang === 'mr'
                      ? 'लाइव्ह नेव्हिगेशन'
                      : lang === 'hi'
                        ? 'लाइव नेविगेशन'
                        : 'Live Navigation'}
                </span>
                {liveProgress.distToDestKm !== null && (
                  <span className="text-[10.5px] font-extrabold text-[var(--muted)] gt-num">
                    · {formatDistance(liveProgress.distToDestKm, { lang, compact: true })} left
                  </span>
                )}
              </div>
              <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                {plan.destination.name}
              </div>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--cream)] border border-[var(--line)] text-[11px] font-extrabold text-[var(--ink)] shrink-0">
            <span>{expanded ? 'Hide steps' : `All ${steps.length} steps`}</span>
            {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </span>
        </button>
      </div>

      {/* Collapsed Active Step View OR Expanded Full Timeline */}
      {!expanded ? (
        <div className="px-3.5 pb-2.5 flex flex-col gap-2">
          <div className={`rounded-[16px] border px-3 py-2.5 flex items-start justify-between gap-2 ${activeTheme.surface}`}>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${activeTheme.badge}`}>
                  {activeStep.badge}
                </span>
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--white)]/90 border border-[var(--line)] text-[10px] font-extrabold text-[var(--ink)] gt-num">
                  {activeIdx + 1}/{steps.length}
                </span>
                {distToActiveKm !== null && (
                  <span className={`text-[10.5px] font-extrabold gt-num ${activeTheme.accentText}`}>
                    {formatDistance(distToActiveKm, { lang, compact: true })}
                  </span>
                )}
              </div>

              <div className="text-[13.5px] font-extrabold text-[var(--ink)] mt-1 leading-snug">
                {activeStep.title}
              </div>
              <div className="text-[11.5px] font-semibold text-[var(--muted)] mt-0.5 leading-snug">
                {activeStep.subtitle}
              </div>

              {(typeof activeStep.autoFareInr === 'number' ||
                (activeStep.busNumbers && activeStep.busNumbers.length > 0)) && (
                <div className="flex flex-wrap items-center gap-1 mt-1.5">
                  {typeof activeStep.autoFareInr === 'number' && (
                    <span className="px-2 py-0.5 rounded-md bg-[var(--yellow-soft)] border border-[var(--yellow)] text-[var(--ink)] text-[10px] font-extrabold inline-flex items-center gap-1 gt-num">
                      <CarFront className="w-3 h-3" />
                      <span>Auto ~₹{activeStep.autoFareInr}</span>
                    </span>
                  )}
                  {activeStep.busNumbers && activeStep.busNumbers.length > 0 && (
                    <>
                      <BusFront className="w-3 h-3 text-[var(--green)] ml-0.5" />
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

              {nextStep && (
                <div className="text-[11px] font-bold text-[var(--pink)] mt-1 truncate">
                  Next: {nextStep.title}
                </div>
              )}
            </div>

            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleSpeakCurrentStep()}
                aria-label="Speak current step"
                className="gt-icon-btn !w-9 !h-9 !bg-[var(--pink)] !text-[var(--white)] !border-[var(--pink)]"
              >
                <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse' : ''}`} />
              </button>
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

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => navigate('/plan/result')}
              className="min-h-[40px] rounded-[13px] bg-[var(--cream)] border border-[var(--line)] text-xs font-extrabold text-[var(--ink)] inline-flex items-center justify-center gap-1.5"
            >
              <span>{latestTripResult ? 'Full Plan' : 'View Details'}</span>
            </button>
            <button
              type="button"
              onClick={() => endActiveTrip()}
              className="min-h-[40px] rounded-[13px] bg-[var(--red-soft)] border border-[var(--red)]/30 text-xs font-extrabold text-[var(--red)] inline-flex items-center justify-center gap-1.5"
            >
              <CircleStop className="w-4 h-4" />
              <span>{lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2 space-y-2.5 gt-no-scrollbar">
            {steps.map((step, idx) => {
              const isCurrent = idx === activeIdx;
              const lineColors = getLineClasses(step.lineId);
              const theme = getStepCardTheme(step);

              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setManualStepIdx(idx)}
                  className={`w-full text-left rounded-[16px] border p-3 transition-all flex items-start gap-2.5 ${
                    isCurrent
                      ? `${theme.surface} ring-1 ring-[var(--ink)]/25`
                      : 'bg-[var(--cream)] border-[var(--line)]'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                      step.kind === 'final'
                        ? 'bg-[var(--pink)] text-[var(--white)]'
                        : step.kind === 'metro' || step.kind === 'transfer'
                          ? `${lineColors.solid} text-[var(--white)]`
                          : step.kind === 'exit'
                            ? 'bg-[var(--green)] text-[var(--white)]'
                            : 'bg-[var(--nav-blue)] text-[var(--white)]'
                    }`}
                  >
                    {step.kind === 'first-mile' ? (
                      <Footprints className="w-3.5 h-3.5" />
                    ) : step.kind === 'metro' ? (
                      <TrainFront className="w-3.5 h-3.5" />
                    ) : step.kind === 'transfer' ? (
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    ) : step.kind === 'exit' ? (
                      <DoorOpen className="w-3.5 h-3.5" />
                    ) : (
                      <Flag className="w-3.5 h-3.5" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-extrabold uppercase tracking-wider ${
                          step.kind === 'final'
                            ? 'text-[var(--pink)]'
                            : step.kind === 'metro' || step.kind === 'transfer'
                              ? lineColors.text
                              : step.kind === 'exit'
                                ? 'text-[var(--green)]'
                                : 'text-[var(--nav-blue)]'
                        }`}
                      >
                        {step.badge}
                      </span>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--nav-blue)] text-[var(--white)] text-[9.5px] font-extrabold">
                          Now
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-extrabold text-[var(--ink)] leading-snug">
                      {step.title}
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--muted)] leading-snug">
                      {step.subtitle}
                    </div>

                    {step.bullets && step.bullets.length > 0 && (
                      <ol className="m-0 pl-4 space-y-0.5 text-[11px] font-semibold text-[var(--ink)]">
                        {step.bullets.map((b, bIdx) => (
                          <li key={bIdx}>{b}</li>
                        ))}
                      </ol>
                    )}

                    {(step.autoFareInr || (step.busNumbers && step.busNumbers.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {typeof step.autoFareInr === 'number' && (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--yellow-soft)] border border-[var(--yellow)] text-[var(--ink)] text-[10px] font-extrabold inline-flex items-center gap-1 gt-num">
                            <CarFront className="w-3 h-3" />
                            <span>Auto ~₹{step.autoFareInr}</span>
                          </span>
                        )}
                        {step.busNumbers && step.busNumbers.length > 0 && (
                          <>
                            <span className="text-[10px] font-extrabold text-[var(--green)] inline-flex items-center gap-0.5">
                              <BusFront className="w-3 h-3" />
                            </span>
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
              className="min-h-[42px] rounded-[13px] bg-[var(--pink-soft)] border border-[var(--pink)]/25 text-xs font-extrabold text-[var(--pink)] inline-flex items-center justify-center gap-1.5"
            >
              <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse' : ''}`} />
              <span>Speak Step</span>
            </button>
            <button
              type="button"
              onClick={() => endActiveTrip()}
              className="min-h-[42px] rounded-[13px] bg-[var(--red-soft)] border border-[var(--red)]/30 text-xs font-extrabold text-[var(--red)] inline-flex items-center justify-center gap-1.5"
            >
              <CircleStop className="w-4 h-4" />
              <span>{lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip'}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
