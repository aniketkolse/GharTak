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
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { speakWithGeminiOrBrowser } from '../lib/audio';

type LastMileChoice = 'walk' | 'bus' | 'auto';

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
  const firstMileBuses = structuredPlan?.firstMile?.buses ?? [];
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
  const corridorBadges = (
    metro?.linesUsed?.length ? metro.linesUsed : ['pink']
  ).map((line) =>
    line === 'aqua' ? t.mapAquaLine : line === 'purple' ? t.mapPurpleLine : t.mapPinkLine
  );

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
      {/* Crisp Elevated Header */}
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
            <h1 className="text-[15px] font-extrabold text-[var(--ink)] leading-tight truncate">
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

      {/* Scrollable Route Content */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3 flex flex-col gap-3">
        {/* Closed Station Warning Banner */}
        {isClosedRedirect && (
          <div className="rounded-[14px] bg-[var(--yellow-soft)] text-[var(--ink)] border border-[var(--orange)] px-3.5 py-2.5 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--orange-ink)] shrink-0" />
            <div className="text-xs font-extrabold leading-snug">
              {metro?.closedStationWarnings[0] || plan.origin_station.warning}
            </div>
          </div>
        )}

        {/* Restrained Summary Card with Tabular Time & Fare */}
        <section className="gt-card p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--pink)]">
              Door-to-Door Estimate
            </div>
            <div className="text-2xl font-extrabold text-[var(--ink)] gt-num leading-tight mt-0.5">
              {structuredPlan?.skipMetro
                ? `Direct · ${roadKm} km`
                : `~${(metro?.estimatedRideMin ?? 12) + (structuredPlan?.firstMile?.walkMin ?? 6)} min total`}
            </div>
            <div className="text-xs font-semibold text-[var(--muted)] mt-0.5 truncate">
              {plan.train_estimate}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span className="px-3 py-1 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] text-xs font-extrabold gt-num">
              Metro ₹{metro?.estimatedMetroFareInr ?? 30}
            </span>
            {combinedFares ? (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--track)] text-[var(--ink)] text-[11px] font-bold gt-num">
                Total ₹{combinedFares.busTotalInr}–₹{combinedFares.autoTotalInr}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--track)] text-[var(--muted)] text-[11px] font-bold">
                {corridorBadges.join(' · ')}
              </span>
            )}
          </div>
        </section>

        {/* Vertical Timeline Stepper + Last Stretch Comparison */}
        <section className="gt-card p-4 flex flex-col gap-3">
          <div className="relative pl-4 border-l-2 border-[var(--line)] flex flex-col gap-3.5 ml-3">
            {/* Step 1: First Mile */}
            <div className="relative">
              <span className="absolute -left-[29px] top-0 w-7 h-7 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--white)] flex items-center justify-center">
                <Footprints className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 pl-2">
                <div className="text-xs font-extrabold text-[var(--ink)]">
                  {structuredPlan?.skipMetro
                    ? `Start from ${structuredPlan.origin.label}`
                    : `To ${metro?.boardingStation?.name || plan.origin_station.name}`}
                </div>
                <div className="text-[11px] font-semibold text-[var(--muted)] gt-num mt-0.5">
                  {structuredPlan?.firstMile
                    ? `${structuredPlan.firstMile.walkMin} min walk (${structuredPlan.firstMile.distanceKm} km) · Auto ~₹${structuredPlan.firstMile.estimatedAutoInr}`
                    : 'Walk or feeder auto to station'}
                </div>
                {firstMileBuses.length > 0 && (
                  <div className="text-[11px] font-bold text-[var(--pink)] mt-0.5">
                    PMPML feeder buses: {firstMileBuses.map((b) => b.routeNumber).join(', ')}
                  </div>
                )}
              </div>
            </div>

            {/* Step 2: Metro Line */}
            {!structuredPlan?.skipMetro && (
              <div className="relative">
                <span className="absolute -left-[29px] top-0 w-7 h-7 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] border border-[var(--white)] flex items-center justify-center">
                  <TrainFront className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 pl-2">
                  <div className="text-xs font-extrabold text-[var(--ink)] gt-num">
                    {metro
                      ? `Metro → ${metro.alightingStation.name} (${metro.stopsCount} stops · ~${metro.estimatedRideMin} min)`
                      : `${plan.origin_station.name} → ${plan.destination_station.name}`}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    {corridorBadges.map((badgeLabel) => (
                      <span
                        key={badgeLabel}
                        className="px-2 py-0.5 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] text-[11px] font-bold"
                      >
                        {badgeLabel}
                      </span>
                    ))}
                    <span className="px-2 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] text-[11px] font-bold">
                      {plan.destination_station.lift_available ? 'Lift ready' : 'Check gate'}
                    </span>
                    {(metro?.interchangeNote || plan.interchange_note) && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--orange-soft)] text-[var(--orange-ink)] text-[11px] font-bold">
                        {metro?.interchangeNote || plan.interchange_note}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Exact Exit */}
            <div className="relative">
              <span className="absolute -left-[29px] top-0 w-7 h-7 rounded-full bg-[var(--orange-soft)] text-[var(--orange-ink)] border border-[var(--white)] flex items-center justify-center">
                <DoorOpen className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 pl-2">
                <div className="text-xs font-extrabold text-[var(--ink)]">
                  Exit: {metro?.alightingStation?.name || plan.destination_station.name}
                </div>
                <div className="text-[11px] font-semibold text-[var(--muted)] mt-0.5">
                  {metro
                    ? `${metro.recommendedExit.label} (${metro.recommendedExit.side})`
                    : plan.destination_station.recommended_exit}
                </div>
              </div>
            </div>
          </div>

          {/* Smart Mode Recommendation Banner */}
          {modeRec && (
            <div className="mt-1 rounded-[14px] bg-[var(--blue-soft)] border border-[var(--blue)]/25 px-3 py-2.5 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded-full bg-[var(--navy)] text-[var(--white)] text-[10px] font-extrabold uppercase tracking-wider">
                  Best: {modeRec.recommendedMode}
                </span>
                <span className="text-[11px] font-extrabold text-[var(--blue)] truncate">
                  {modeRec.headline}
                </span>
              </div>
              <p className="text-xs font-semibold text-[var(--ink)] leading-snug m-0">
                {modeRec.reason}
              </p>
            </div>
          )}

          {/* Last Stretch Picker */}
          <div className="pt-3 border-t border-[var(--line)]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-extrabold text-[var(--ink)]">
                Last stretch · compare walk vs bus vs auto
              </span>
              {replyText && (
                <button
                  type="button"
                  onClick={() => setDetailsOpen(true)}
                  className="text-xs font-extrabold text-[var(--pink)] hover:underline"
                >
                  Full guide
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSelectedChoice('walk')}
                className={`min-h-[68px] rounded-[14px] border px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-center transition-colors ${
                  selectedChoice === 'walk'
                    ? 'bg-[var(--pink-soft)] border-[var(--pink)]'
                    : 'bg-[var(--cream)] border-[var(--line)]'
                }`}
              >
                <Footprints className="w-4 h-4 text-[var(--ink)]" />
                <span className="text-xs font-extrabold text-[var(--ink)]">Walk</span>
                <span className="text-[11px] font-bold text-[var(--muted)] gt-num">{roadKm} km</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedChoice('bus')}
                className={`min-h-[68px] rounded-[14px] border px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-center transition-colors ${
                  selectedChoice === 'bus'
                    ? 'bg-[var(--pink-soft)] border-[var(--pink)]'
                    : 'bg-[var(--cream)] border-[var(--line)]'
                }`}
              >
                <BusFront className="w-4 h-4 text-[var(--pink)]" />
                <span className="text-xs font-extrabold text-[var(--ink)] truncate max-w-full">
                  {allPmpmlBusNumbers.length > 1
                    ? `${allPmpmlBusNumbers.length} Buses`
                    : topBus
                      ? `Bus ${topBus.routeNumber}`
                      : 'Bus'}
                </span>
                <span className="text-[11px] font-bold text-[var(--muted)] gt-num">
                  {topBus
                    ? `${topBus.busDistanceKm} km · ₹${topBus.estimatedFareInr}`
                    : 'Check bay'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedChoice('auto')}
                className={`min-h-[68px] rounded-[14px] border px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-center transition-colors ${
                  selectedChoice === 'auto'
                    ? 'bg-[var(--pink-soft)] border-[var(--pink)]'
                    : 'bg-[var(--cream)] border-[var(--line)]'
                }`}
              >
                <CarFront className="w-4 h-4 text-[var(--green)]" />
                <span className="text-xs font-extrabold text-[var(--ink)]">Auto</span>
                <span className="text-[11px] font-extrabold text-[var(--green)] gt-num">
                  ~₹{fareInr} fair
                </span>
              </button>
            </div>

            <div className="mt-2.5 rounded-[12px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--ink)] leading-snug gt-num space-y-1.5">
              {selectedChoice === 'bus' && topBus ? (
                <>
                  <div>
                    PMPML <strong>{topBus.routeNumber}</strong>: {topBus.boardingStopName} →{' '}
                    <strong>{topBus.dropStopName}</strong> (~₹{topBus.estimatedFareInr} ·{' '}
                    {topBus.walkToDestinationKm} km walk).
                  </div>
                  {allPmpmlBusNumbers.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[var(--line)]">
                      <span className="text-[11px] font-bold text-[var(--muted)]">
                        All route buses:
                      </span>
                      {allPmpmlBusNumbers.map((num) => (
                        <span
                          key={num}
                          className="px-2 py-0.5 rounded-full bg-[var(--navy)] text-[var(--white)] text-[10px] font-extrabold"
                        >
                          {num}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : selectedChoice === 'auto' ? (
                <div>
                  Fair meter: <strong>₹{fareInr}</strong> ({roadKm} km road · ₹30 first 1.5 km + ₹20/km).
                </div>
              ) : (
                <div>
                  Walk <strong>{roadKm} km</strong> from{' '}
                  {metro?.recommendedExit?.label || plan.destination_station.recommended_exit} to{' '}
                  {structuredPlan?.destination?.name || plan.destination_station.name}.
                </div>
              )}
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
          className="w-full min-h-[46px] text-left rounded-[16px] bg-[var(--green-soft)] border border-[var(--green)]/25 px-3.5 py-2.5 flex items-center gap-2.5"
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
              <h2 className="text-base font-extrabold text-[var(--ink)]">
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
