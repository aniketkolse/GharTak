import React, { useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CarTaxiFront,
  Clock,
  Footprints,
  Map as MapIcon,
  MapPin,
  Navigation,
  TrainFront,
  Volume2,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import type { DoorToDoorPlan, MetroLineId } from '../../types/doorToDoor';
import type { I18nStrings, Lang } from '../../data/i18n';
import { speakWithGeminiTts } from '../../lib/audio';
import { formatDistance } from '../../lib/distance';
import { JourneyList } from '../../components/JourneyList';

interface DoorToDoorJourneyCardProps {
  plan: DoorToDoorPlan;
  lang: Lang;
  t: I18nStrings;
  onViewOnMap: (plan: DoorToDoorPlan) => void;
}

function getLineBadgeClasses(line: MetroLineId): string {
  if (line === 'pink') {
    return 'bg-[var(--color-rose-whisper)] text-[var(--color-magenta-pop)] border border-[var(--color-magenta-pop)]';
  }
  if (line === 'purple') {
    return 'bg-[var(--color-surface-muted)] text-[var(--color-purple-line)] border border-[var(--color-purple-line)]';
  }
  return 'bg-[var(--color-surface-muted)] text-[var(--color-aqua-line)] border border-[var(--color-aqua-line)]';
}

function formatLineLabel(line: MetroLineId): string {
  if (line === 'pink') return 'Pink Line';
  if (line === 'purple') return 'Purple Line';
  return 'Blue Line (Aqua)';
}

export function DoorToDoorJourneyCard({
  plan,
  lang,
  t,
  onViewOnMap,
}: DoorToDoorJourneyCardProps) {
  const [speaking, setSpeaking] = useState(false);
  const [selectedJourneyIdx, setSelectedJourneyIdx] = useState(0);

  if (plan.status !== 'ok') {
    return (
      <div
        role="status"
        className="gt-card-subtle p-4 space-y-2 border border-[var(--color-accent-warn)]"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle
            className="w-5 h-5 gt-text-danger shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="text-sm font-bold gt-text-primary m-0">
              {plan.status === 'needs_origin'
                ? t.d2dNeedsOriginTitle
                : t.d2dNotFoundTitle}
            </p>
            <p className="text-xs gt-text-secondary m-0 leading-relaxed">
              {plan.errorMessage}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const handleSpeakAutoProof = async () => {
    setSpeaking(true);
    try {
      const speakText =
        lang === 'mr'
          ? `${plan.destination.name} साठी रिक्षाचा योग्य मीटर दर ${plan.autoOption.finalFareInr} रुपये आहे (${plan.autoOption.distanceKm} किमी). पहिल्या दीड किलोमीटरसाठी ३० रुपये आणि त्यानंतर प्रति किलोमीटर २० रुपये.`
          : lang === 'hi'
            ? `${plan.destination.name} के लिए ऑटो का उचित मीटर किराया ${plan.autoOption.finalFareInr} रुपये है (${plan.autoOption.distanceKm} किमी)। पहले 1.5 किमी के लिए 30 रुपये और उसके बाद 20 रुपये प्रति किमी।`
            : `Fair Pune RTA meter auto fare to ${plan.destination.name} is ${plan.autoOption.finalFareInr} rupees for ${plan.autoOption.distanceKm} km. ${plan.autoOption.breakdownText}.`;
      await speakWithGeminiTts({ text: speakText, lang });
    } finally {
      setSpeaking(false);
    }
  };

  const metro = plan.metroLeg;

  return (
    <section
      aria-label={t.d2dHeading}
      className="gt-card p-4 sm:p-5 space-y-4 border border-[var(--color-rose-glow)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--color-mist)]">
        <div className="space-y-1 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide gt-text-pink">
            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.d2dHeading}</span>
          </span>
          <h3 className="text-base sm:text-lg font-extrabold gt-text-primary m-0 break-words">
            {plan.origin.label} → {plan.destination.name}
          </h3>
        </div>

        <button
          type="button"
          onClick={() => onViewOnMap(plan)}
          className="gt-btn gt-btn-plan min-h-[44px] px-3.5 py-2 text-xs shrink-0"
        >
          <MapIcon className="w-4 h-4" aria-hidden="true" />
          <span>{t.d2dViewOnMapBtn}</span>
        </button>
      </div>

      {plan.journeys && plan.journeys.length > 0 && (
        <JourneyList
          journeys={plan.journeys}
          warnings={plan.planWarnings}
          selectedIndex={selectedJourneyIdx}
          onSelect={setSelectedJourneyIdx}
          onViewOnMap={() => onViewOnMap(plan)}
          lang={lang}
        />
      )}

      {/* Direct Trip Notice when <= 2.5 km */}
      {plan.skipMetro && plan.skipMetroReason && (
        <div className="gt-bg-ok-soft p-3.5 rounded-[var(--radius-xs)] text-xs sm:text-sm gt-text-primary font-medium flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 gt-text-ok shrink-0 mt-0.5" aria-hidden="true" />
          <span>{plan.skipMetroReason}</span>
        </div>
      )}

      {/* LEG 1 — First Mile (User GPS -> Nearest Open Metro) */}
      {!plan.skipMetro && plan.firstMile && metro && (
        <div className="gt-card-subtle p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide gt-text-secondary inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 gt-text-pink" aria-hidden="true" />
              <span>{t.d2dLeg1Label}</span>
            </span>
            <span className="text-xs font-bold gt-text-primary tabular-nums">
              {formatDistance(plan.firstMile.distanceKm, { lang })} · ~{plan.firstMile.walkMin} min walk · Auto ~₹
              {plan.firstMile.estimatedAutoInr}
            </span>
          </div>
          <p className="text-sm font-bold gt-text-primary m-0 break-words">
            {plan.origin.label} → {metro.boardingStation.name}
          </p>
        </div>
      )}

      {/* LEG 2 — Metro Ride + Exit Side + Alerts */}
      {!plan.skipMetro && metro && (
        <div className="p-4 rounded-[var(--radius-cards)] bg-[var(--color-pure-white)] border border-[var(--color-hairline)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide gt-text-pink inline-flex items-center gap-1.5">
              <TrainFront className="w-4 h-4" aria-hidden="true" />
              <span>{t.d2dLeg2Label}</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {metro.linesUsed.map((line) => (
                <span
                  key={line}
                  className={`px-2.5 py-0.5 rounded-[var(--radius-buttons)] text-[11px] font-bold ${getLineBadgeClasses(
                    line
                  )}`}
                >
                  {formatLineLabel(line)}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm sm:text-base font-extrabold gt-text-primary m-0 break-words">
              {metro.boardingStation.name} → {metro.alightingStation.name}
            </p>
            <span className="text-xs font-bold gt-text-primary tabular-nums">
              {metro.stopsCount} stops · ~{metro.estimatedRideMin} min · ~₹
              {metro.estimatedMetroFareInr}
            </span>
          </div>

          {/* Timetable Estimates */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs gt-text-secondary tabular-nums">
            <span className="inline-flex items-center gap-1 font-semibold gt-text-primary">
              <Clock className="w-3.5 h-3.5 gt-text-pink" aria-hidden="true" />
              <span>
                {t.metroNextTrains}:{' '}
                {metro.nextDeparturesEstimated.length > 0
                  ? metro.nextDeparturesEstimated.join(', ')
                  : '06:00+'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{metro.headwayNote}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold">
              {t.metroLastTrain}: ~{metro.lastTrainTime}
            </span>
          </div>

          {/* Exact Recommended Exit Side */}
          <div className="p-3 rounded-[var(--radius-xs)] bg-[var(--color-blush-paper)] border border-[var(--color-rose-glow)] space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-extrabold gt-text-pink break-words">
                {t.d2dTakeExitLabel}: {metro.recommendedExit.label} — {metro.recommendedExit.side}
              </span>
              {metro.recommendedExit.hasLift && (
                <span className="px-2 py-0.5 rounded-[var(--radius-buttons)] gt-bg-ok-soft gt-text-ok text-[11px] font-bold">
                  Lift OK
                </span>
              )}
            </div>
            <p className="text-xs gt-text-secondary m-0">{metro.recommendedExit.reason}</p>
          </div>

          {/* Closed station redirect warnings */}
          {metro.closedStationWarnings.length > 0 && (
            <div className="gt-bg-danger-soft p-3 rounded-[var(--radius-xs)] space-y-1 text-xs font-semibold gt-text-danger">
              {metro.closedStationWarnings.map((w, idx) => (
                <p key={idx} className="m-0 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          )}

          {/* District Court Interchange separate ticket notice */}
          {metro.interchangeNote && (
            <div className="gt-bg-warn-soft p-3 rounded-[var(--radius-xs)] text-xs font-semibold gt-text-primary">
              {metro.interchangeNote}
            </div>
          )}

          {/* Live 30-min exit alerts */}
          {metro.liveExitWarnings.length > 0 && (
            <div
              role="status"
              aria-live="polite"
              className="gt-bg-danger-soft p-3 rounded-[var(--radius-xs)] space-y-1 text-xs gt-text-danger"
            >
              {metro.liveExitWarnings.map((al, idx) => (
                <p key={idx} className="m-0 font-semibold">
                  Live alert ({al.exit || 'Exit'}): {al.text}
                </p>
              ))}
              {metro.alternateExitSuggestion && (
                <p className="m-0 font-bold gt-text-primary">{metro.alternateExitSuggestion}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Smart Walk vs PMPML Bus vs Auto Decision Recommendation */}
      {plan.modeRecommendation && (
        <div
          role="note"
          className="p-3.5 rounded-[var(--radius-cards)] bg-[var(--blue-soft)] border border-[var(--blue)]/30 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--navy)] text-[var(--white)] text-[11px] font-extrabold uppercase tracking-wider">
              Smart Choice: {plan.modeRecommendation.recommendedMode}
            </span>
            <span className="text-xs font-extrabold text-[var(--blue)]">
              {plan.modeRecommendation.headline}
            </span>
          </div>
          <p className="text-xs font-semibold gt-text-primary m-0 leading-relaxed">
            {plan.modeRecommendation.reason}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px] font-semibold gt-text-secondary gt-num pt-1 border-t border-[var(--blue)]/15">
            <span>{plan.modeRecommendation.walkSummary}</span>
            <span>{plan.modeRecommendation.busSummary}</span>
            <span>{plan.modeRecommendation.autoSummary}</span>
          </div>
        </div>
      )}

      {/* LEG 3 — Side-by-Side Comparison: All PMPML Buses vs. Fair Meter Auto */}
      <div className="space-y-2.5">
        <h4 className="text-xs font-bold uppercase tracking-wide gt-text-secondary m-0">
          {t.d2dLeg3Label}
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
          {/* Option A: PMPML Bus (All Matching Routes) */}
          <div className="p-4 rounded-[var(--radius-cards)] bg-[var(--color-pure-white)] border border-[var(--color-hairline)] flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold gt-text-primary inline-flex items-center gap-1.5">
                  <Bus className="w-4 h-4 gt-text-pink" aria-hidden="true" />
                  <span>{t.d2dBusOptionTitle}</span>
                </span>
                {plan.pmpmlOption.available && (
                  <span className="px-2 py-0.5 rounded-[var(--radius-buttons)] gt-bg-ok-soft gt-text-ok text-[11px] font-bold">
                    {plan.pmpmlOption.matches.length}{' '}
                    {plan.pmpmlOption.matches.length === 1 ? 'route' : 'routes'}
                  </span>
                )}
              </div>

              {plan.pmpmlOption.matches.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {plan.pmpmlOption.matches.map((bus) => (
                      <span
                        key={`chip-${bus.routeNumber}-${bus.dropStopName}`}
                        className="px-2.5 py-0.5 rounded-[var(--radius-buttons)] bg-[var(--navy)] text-[var(--white)] text-[11px] font-extrabold gt-num"
                      >
                        Bus {bus.routeNumber}
                      </span>
                    ))}
                  </div>

                  <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
                    {plan.pmpmlOption.matches.map((bus) => (
                      <div
                        key={`${bus.routeNumber}-${bus.dropStopName}`}
                        className="gt-card-subtle p-3 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="px-2.5 py-0.5 rounded-[var(--radius-buttons)] bg-[var(--color-magenta-pop)] text-[var(--color-pure-white)] text-xs font-extrabold">
                            Bus {bus.routeNumber}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {bus.source === 'google_transit' && (
                              <span className="px-2 py-0.5 rounded-[var(--radius-buttons)] bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue-border-soft)] text-[10.5px] font-extrabold">
                                {t.googleTransitBadge}
                              </span>
                            )}
                            {bus.isMetroFeeder && (
                              <span className="text-[11px] font-bold gt-text-pink">
                                {t.pmpmlFeederBadge}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-xs font-semibold gt-text-primary m-0 break-words">
                          {bus.boardingStopName} → <strong>{bus.dropStopName}</strong>
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs gt-text-secondary tabular-nums">
                          <span className="inline-flex items-center gap-1 font-bold gt-text-primary">
                            <Footprints className="w-3.5 h-3.5 gt-text-pink" aria-hidden="true" />
                            <span>
                              {t.d2dWalkLabel}: {formatDistance(bus.walkToDestinationKm, { lang })} (~
                              {bus.walkToDestinationMin} min)
                            </span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{bus.stopsCount} stops</span>
                          <span aria-hidden="true">·</span>
                          <span>~₹{bus.estimatedFareInr}</span>
                        </div>
                        <p className="text-[11px] gt-text-secondary m-0 tabular-nums">
                          {bus.liveSchedule?.nextBus
                            ? `${t.nextBusLabel}: Bus ${bus.liveSchedule.nextBus.routeNumber} · ${bus.liveSchedule.nextBus.etaMin} min · ${bus.liveSchedule.nextBus.arrivalTimeText}`
                            : bus.source === 'google_transit'
                              ? bus.frequencyText || t.googleTransitBadge
                              : t.liveGpsUnavailable}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs gt-text-secondary m-0 leading-relaxed">
                  {plan.pmpmlOption.note}
                </p>
              )}
            </div>
          </div>

          {/* Option B: Auto-Rickshaw Fair Meter Fare */}
          <div className="rounded-[var(--radius-cards)] overflow-hidden border border-[var(--color-accent-strong)] bg-[var(--color-pure-white)] flex flex-col justify-between">
            <div className="p-3.5 bg-[var(--color-surface-strong)] text-[var(--color-text-primary)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <CarTaxiFront className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="text-sm font-extrabold truncate">{t.d2dAutoOptionTitle}</span>
              </div>
              <span className="text-xl font-black tabular-nums shrink-0">
                ₹{plan.autoOption.finalFareInr}
              </span>
            </div>

            <div className="p-4 space-y-2.5 flex-1 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold gt-text-primary tabular-nums">
                  <span>
                    {formatDistance(plan.autoOption.distanceKm, { lang })} · ~{plan.autoOption.durationMin} min
                  </span>
                  <span className="text-[11px] font-semibold gt-text-secondary">
                    {plan.autoOption.distanceSource === 'google_routes'
                      ? 'Google Roads'
                      : plan.autoOption.distanceSource === 'osrm'
                        ? 'Road Distance'
                        : 'Estimated'}
                  </span>
                </div>
                <p className="text-xs font-semibold gt-text-primary m-0 leading-relaxed tabular-nums">
                  {plan.autoOption.breakdownText}
                </p>
                <p className="text-[11px] gt-text-secondary m-0 leading-relaxed">
                  {plan.autoOption.nightRuleNote}
                </p>
              </div>

              <button
                type="button"
                disabled={speaking}
                onClick={() => void handleSpeakAutoProof()}
                className="gt-btn gt-btn-surface min-h-[44px] w-full text-xs"
              >
                {speaking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>{t.speakingNow}</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 gt-text-pink" aria-hidden="true" />
                    <span>{t.speakAloudBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
