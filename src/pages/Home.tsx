import React, { useEffect, useRef, useState } from 'react';
import {
  MapPin,
  Mic,
  ScanLine,
  Megaphone,
  AlertTriangle,
  X,
  Navigation,
  ChevronRight,
  TrainFront,
  Search,
  ArrowRight,
  Bookmark,
  Menu,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { safeFetchJson } from '../lib/api';
import {
  fetchPlaceDetails,
  fetchPlacesAutocomplete,
  getInstantLocalPlaceSuggestions,
  type PlaceSuggestion,
} from '../lib/transitApi';
import { formatDistance } from '../lib/distance';
import { RoutePlanningLoader } from '../components/RoutePlanningLoader';
import { fetchPlanWithProgress, type PlanProgressStep } from '../lib/planStream';
import { TakuMascot } from '../components/TakuMascot';
import type { DoorToDoorPlan } from '../types/doorToDoor';

const FEATURED_STATION_IDS = [
  'district-court',
  'shivajinagar',
  'swargate',
  'pcmc',
  'vanaz',
  'ramwadi',
  'pune-railway-station',
  'deccan-gymkhana',
  'hinjawadi-ph1',
  'wakad-chowk',
  'aundh',
  'pune-university',
];

export const Home: React.FC = () => {
  const {
    lang,
    t,
    navigate,
    stations,
    nearestStation,
    nearestDistanceKm,
    nearestStreet,
    userLocation,
    geoStatus,
    requestLocation,
    manualOriginText,
    setManualOriginText,
    manualOriginCoords,
    setManualOriginCoords,
    liveReports,
    lastPlannedTrip,
    savedTripsList,
    setPrefillPlanQuery,
    setLatestTripResult,
    setActiveDoorToDoorPlan,
    activeDoorToDoorPlan,
    isTripNavigating,
    activeTripStartedAtMs,
    setSelectedStationId,
    setTargetStationId,
    openMetroAiSession,
  } = useApp();

  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const [goingSavedTrip, setGoingSavedTrip] = useState(false);
  const [savedTripPct, setSavedTripPct] = useState(8);
  const [savedTripStage, setSavedTripStage] = useState<PlanProgressStep>('intent');
  const [savedTripCompleted, setSavedTripCompleted] = useState(false);
  const savedTripFinishRef = useRef<(() => void) | null>(null);
  const [originDraft, setOriginDraft] = useState(manualOriginText);
  const [originSuggestions, setOriginSuggestions] = useState<PlaceSuggestion[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!locationSheetOpen) {
      setOriginSuggestions([]);
      return;
    }
    const q = originDraft.trim();
    if (q.length < 2) {
      setOriginSuggestions([]);
      return;
    }
    let active = true;
    const instant = getInstantLocalPlaceSuggestions(q);
    if (instant.length > 0) {
      setOriginSuggestions(instant);
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchPlacesAutocomplete(q, userLocation, (partial) => {
          if (active) setOriginSuggestions(partial);
        });
        if (active) setOriginSuggestions(res.suggestions || []);
      } catch {
        if (active && instant.length === 0) setOriginSuggestions([]);
      }
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [locationSheetOpen, originDraft, userLocation]);

  useEffect(() => {
    if (!isTripNavigating) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [isTripNavigating]);

  const getGreeting = () => {
    const hr = new Date().getHours();
    if (lang === 'mr') return hr < 12 ? 'शुभ सकाळ' : hr < 17 ? 'नमस्कार' : 'शुभ संध्या';
    if (lang === 'hi') return hr < 12 ? 'शुभ प्रभात' : hr < 17 ? 'नमस्ते' : 'शुभ संध्या';
    return hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  };

  const handleGoLastPlannedTrip = async () => {
    if (!lastPlannedTrip || goingSavedTrip) return;
    setGoingSavedTrip(true);
    setSavedTripPct(8);
    setSavedTripStage('intent');
    setSavedTripCompleted(false);
    try {
      const originCoords =
        manualOriginCoords || (userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null);
      const { ok, data } = await fetchPlanWithProgress({
        body: {
          query: lastPlannedTrip.query,
          lang,
          userCoords: originCoords,
          originText: manualOriginText || lastPlannedTrip.originName,
          activeAlerts: liveReports,
        },
        onProgress: (pct, step) => {
          setSavedTripPct(pct);
          setSavedTripStage(step);
        },
      });
      if (ok && data.plan) {
        setActiveDoorToDoorPlan(data.structuredPlan ?? null);
        setLatestTripResult({
          query: lastPlannedTrip.query,
          replyText: data.replyText || '',
          plan: data.plan as never,
          structuredPlan: data.structuredPlan ?? null,
          updatedAtMs: Date.now(),
        });
        setSavedTripPct(100);
        setSavedTripStage('ready');
        setSavedTripCompleted(true);
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            savedTripFinishRef.current = null;
            resolve();
          };
          savedTripFinishRef.current = finish;
          window.setTimeout(finish, 2400);
        });
        navigate('/plan/result');
        return;
      }
    } catch {
      // Fallback below
    } finally {
      savedTripFinishRef.current = null;
      setGoingSavedTrip(false);
      setSavedTripCompleted(false);
    }
    setPrefillPlanQuery(lastPlannedTrip.query);
    navigate('/plan');
  };

  const handleSelectOriginSuggestion = async (s: PlaceSuggestion) => {
    setOriginDraft(s.mainText || s.fullText);
    setManualOriginText(s.mainText || s.fullText);
    setOriginSuggestions([]);
    try {
      if (typeof s.lat === 'number' && typeof s.lng === 'number') {
        setManualOriginCoords({ lat: s.lat, lng: s.lng });
      } else {
        const details = await fetchPlaceDetails(s.placeId, s.fullText);
        setManualOriginCoords({ lat: details.lat, lng: details.lng });
      }
    } catch {
      setManualOriginCoords(null);
    }
    setLocationSheetOpen(false);
  };

  const currentLocationLabel =
    manualOriginText ||
    nearestStreet ||
    (userLocation && nearestStation
      ? nearestStation.name[lang] || nearestStation.name.en
      : geoStatus === 'locating'
        ? t.gpsLocatingLabel
        : t.gpsDeniedLabel);

  const nearestLineLabel =
    nearestStation?.lineId === 'aqua'
      ? t.mapAquaLine
      : nearestStation?.lineId === 'purple'
        ? t.mapPurpleLine
        : t.mapPinkLine;

  const openStations = stations.filter((s) => s.status === 'OPEN');
  const featuredStations = [
    ...FEATURED_STATION_IDS.map((id) => openStations.find((s) => s.id === id)).filter(
      (s): s is NonNullable<typeof s> => Boolean(s)
    ),
    ...openStations.filter((s) => !FEATURED_STATION_IDS.includes(s.id)).slice(0, 6),
  ].slice(0, 14);

  const hasActivePlan = activeDoorToDoorPlan?.status === 'ok';
  const activeTripMinutes = activeTripStartedAtMs
    ? Math.max(1, Math.round((nowMs - activeTripStartedAtMs) / 60_000))
    : null;
  const metroRideMinutes = activeDoorToDoorPlan?.metroLeg?.estimatedRideMin ?? null;
  const resumeSubtitle = isTripNavigating
    ? activeTripMinutes !== null
      ? `${t.resumeTripStartedPrefix} ${activeTripMinutes} ${t.minsAgo}`
      : ''
    : metroRideMinutes !== null
      ? `${t.resumeMetroRide} · ${metroRideMinutes} ${t.metroMinutesUnit}`
      : '';

  const handleResumeActiveTrip = () => {
    if (!hasActivePlan) return;
    const alightingId = activeDoorToDoorPlan?.metroLeg?.alightingStation?.id;
    if (alightingId) {
      setSelectedStationId(alightingId);
      setTargetStationId(alightingId);
    }
    navigate(isTripNavigating ? '/map' : '/plan/result');
  };

  return (
    <div className="h-full min-h-0 flex flex-col bg-[var(--cream)] overflow-hidden">
      {/* Balanced Luxury Header: Tri-Line Accent + Brand Logo + Current Location */}
      <header className="gt-navy-header px-4 pt-3.5 pb-3.5 shrink-0 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -right-8 -top-10 w-30 h-30 rounded-full bg-[var(--violet)] opacity-20 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute right-10 -bottom-10 w-22 h-22 rounded-full bg-[var(--pink)] opacity-20 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -right-2 -bottom-8 w-18 h-18 rounded-full bg-[var(--aqua-line)] opacity-22 pointer-events-none"
        />

        <div className="relative z-10 flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="w-9 h-9 rounded-full bg-[var(--pink-soft)] border border-[var(--white)]/85 shadow-[var(--shadow-hard-small)] flex items-center justify-center shrink-0 overflow-hidden"
              >
                <TakuMascot variant="pink-happy" size="xs" className="w-7 h-7" />
              </span>
              <h1 className="text-[19px] sm:text-[20px] font-extrabold text-[var(--white)] leading-tight truncate m-0 tracking-tight">
                {getGreeting()}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => {
                setOriginDraft(manualOriginText);
                setLocationSheetOpen(true);
              }}
              className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--navy-muted)] hover:text-[var(--white)] transition-colors min-h-[32px] max-w-full text-left"
            >
              <span className="w-5.5 h-5.5 rounded-full bg-[var(--navy-surface)] border border-[var(--navy-line)] flex items-center justify-center shrink-0">
                <MapPin className="w-3 h-3 text-[var(--yellow)]" />
              </span>
              <span className="truncate gt-num text-[var(--white)] font-bold">
                {currentLocationLabel}
                {!manualOriginText && userLocation?.accuracy && userLocation.accuracy > 450
                  ? ` · Approx. ±${formatDistance(userLocation.accuracy / 1000, { lang, compact: true })}`
                  : nearestDistanceKm !== null && nearestStation
                    ? ` · ${formatDistance(nearestDistanceKm, { lang })}`
                    : ''}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--navy-muted)] shrink-0" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label={t.menuBtnLabel}
            className="w-[42px] h-[42px] rounded-[13px] bg-[var(--navy-surface)]/95 border border-[var(--navy-line)] text-[var(--white)] inline-flex items-center justify-center active:scale-95 transition-transform shrink-0 shadow-[var(--shadow-hard-small)]"
          >
            <Menu className="w-5 h-5 text-[var(--white)]" />
          </button>
        </div>

        <div
          aria-hidden="true"
          className="absolute bottom-0 inset-x-0 h-[3px] grid grid-cols-3 pointer-events-none"
        >
          <span className="bg-[var(--violet)]" />
          <span className="bg-[var(--pink)]" />
          <span className="bg-[var(--aqua-line)]" />
        </div>
      </header>

      {/* Balanced Zero-Scroll Home Stack: Blue Plan · Pink Guide + Orange Report · Purple My Trip */}
      <div className="flex-1 min-h-0 overflow-y-auto gt-no-scrollbar px-4 pt-3.5 pb-3 flex flex-col gap-3">
        {/* 1. Primary Plan Card (Blue) + Metro AI Mic */}
        <section
          aria-label={t.planTitle}
          className="gt-card p-4 border-t-[4px] border-t-[var(--blue)] flex flex-col gap-2.5 shrink-0"
        >
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                <Navigation className="w-3.5 h-3.5" />
                <span>{t.planTitle}</span>
              </div>
              <h2 className="text-[19px] font-extrabold text-[var(--ink)] leading-snug mt-0.5 m-0">
                {t.whereToGoLabel}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => openMetroAiSession({ autoMic: true, mode: 'plan' })}
              aria-label={t.tapMicToSpeak}
              className="w-[46px] h-[46px] rounded-full bg-[var(--blue-soft)] text-[var(--blue-deep)] border border-[var(--blue-border-soft)] shadow-[var(--shadow-hard-small)] flex items-center justify-center hover:border-[var(--blue)] active:scale-95 transition-all shrink-0"
            >
              <Mic className="w-5 h-5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/plan')}
            className="w-full min-h-[48px] px-4 rounded-[15px] bg-[var(--blue-soft)]/75 border border-[var(--blue)]/25 flex items-center justify-between gap-2 text-left hover:border-[var(--blue)] transition-colors"
          >
            <span className="inline-flex items-center gap-2.5 text-[13.5px] font-semibold text-[var(--slate)] truncate">
              <Search className="w-4 h-4 text-[var(--blue)] shrink-0" />
              <span className="truncate">{t.whereToGoPlaceholder}</span>
            </span>
            <ArrowRight className="w-4 h-4 text-[var(--blue)] shrink-0" />
          </button>

          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--muted)] gt-num">
            <span className="truncate font-semibold">
              {nearestStation
                ? `${t.nearestStationLabel}: ${nearestStation.name[lang] || nearestStation.name.en} (${nearestLineLabel})`
                : 'Pune Metro · Blue, Purple & Pink + PMPML'}
            </span>
            <span className="font-extrabold text-[var(--teal)] shrink-0">
              {nearestDistanceKm !== null ? formatDistance(nearestDistanceKm, { lang }) : 'All Pune'}
            </span>
          </div>
        </section>

        {/* 2. Balanced 2-Up Guide Camera & 3-Second Report Cards */}
        <div className="grid grid-cols-2 gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/guide')}
            className="gt-card-compact p-3.5 border-t-[4px] border-t-[var(--pink)] flex flex-col justify-between text-left min-h-[120px] hover:bg-[var(--pink-soft)]/45 active:scale-[0.98] transition-all"
          >
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center">
                <ScanLine className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-bold text-[var(--pink)] whitespace-nowrap">
                AI Vision
              </span>
            </div>
            <div className="mt-2.5">
              <div className="text-[15.5px] font-extrabold text-[var(--ink)] leading-tight">
                {t.guideActionBtn}
              </div>
              <div className="text-[11.5px] font-semibold text-[var(--muted)] mt-1 leading-snug line-clamp-2">
                {t.guideCardSub}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/report')}
            className="gt-card-compact p-3.5 border-t-[4px] border-t-[var(--orange)] flex flex-col justify-between text-left min-h-[120px] hover:bg-[var(--orange-soft)]/50 active:scale-[0.98] transition-all"
          >
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--orange-soft)] text-[var(--orange)] flex items-center justify-center">
                <Megaphone className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-bold text-[var(--orange-ink)] whitespace-nowrap">
                3s Tap
              </span>
            </div>
            <div className="mt-2.5">
              <div className="text-[15.5px] font-extrabold text-[var(--ink)] leading-tight">
                {t.reportTitle}
              </div>
              <div className="text-[11.5px] font-semibold text-[var(--muted)] mt-1 leading-snug line-clamp-2">
                {t.reportCardSub}
              </div>
            </div>
          </button>
        </div>

        {/* 3. Bottom My Trip Slot (Light Purple) — Active Trip -> Last Planned Trip -> Clean First-Trip Prompt */}
        {hasActivePlan && activeDoorToDoorPlan ? (
          <section
            aria-label={isTripNavigating ? t.resumeTripTitle : t.planReadyTitle}
            className="gt-card-compact p-3.5 border-t-[4px] border-t-[var(--violet)] bg-[var(--white)] flex flex-col gap-2.5 shrink-0"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isTripNavigating && (
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[var(--violet)] animate-pulse motion-reduce:animate-none shrink-0"
                />
              )}
              <span className="text-[11px] font-extrabold uppercase tracking-wider truncate text-[var(--violet)]">
                {t.myTripTitle} · {isTripNavigating ? t.resumeTripTitle : t.planReadyTitle}
              </span>
            </div>

            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-[12px] bg-[var(--violet-soft)] text-[var(--violet)] flex items-center justify-center shrink-0">
                <Navigation className="w-5 h-5" />
              </span>

              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-extrabold text-[var(--ink)] truncate">
                  {activeDoorToDoorPlan.destination.name}
                </div>
                <div className="text-[11.5px] font-semibold text-[var(--muted)] truncate mt-0.5">
                  {t.fromLabel}: {activeDoorToDoorPlan.origin?.label || currentLocationLabel}
                  {resumeSubtitle ? ` · ${resumeSubtitle}` : ''}
                </div>
              </div>

              {!isTripNavigating && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveDoorToDoorPlan(null);
                    setLatestTripResult(null);
                  }}
                  aria-label={t.resumeDismissLabel}
                  className="w-8 h-8 rounded-full bg-[var(--cream)] border border-[var(--line)] text-[var(--muted)] flex items-center justify-center shrink-0 active:scale-95 transition-transform"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => navigate('/trips')}
                className="min-h-[38px] px-3 rounded-[11px] bg-[var(--cream)] border border-[var(--line)] text-[12px] font-bold text-[var(--ink)] inline-flex items-center justify-center gap-1 hover:bg-[var(--violet-soft)]/50 active:scale-[0.98] transition-all"
              >
                <span>{t.allTripsLinkLabel}</span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)]" />
              </button>

              <button
                type="button"
                onClick={handleResumeActiveTrip}
                className="min-h-[38px] px-3 rounded-[11px] bg-[var(--violet-soft)] border border-[var(--violet-border-soft)] text-[12px] font-extrabold text-[var(--violet)] inline-flex items-center justify-center gap-1 shadow-[var(--shadow-hard-small)] hover:bg-[var(--violet-hover)] active:scale-[0.98] transition-all"
              >
                <span>{isTripNavigating ? t.resumeTripButton : t.planReadyButton}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        ) : lastPlannedTrip ? (
          <section
            aria-label={t.lastPlannedTripLabel}
            className="gt-card-compact p-3.5 border-t-[4px] border-t-[var(--violet)] bg-[var(--white)] flex flex-col gap-2.5 shrink-0"
          >
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--violet)] truncate">
              {t.myTripTitle} · {t.lastPlannedTripLabel}
            </span>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--violet-soft)] text-[var(--violet)] flex items-center justify-center shrink-0">
                <TrainFront className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-extrabold text-[var(--ink)] truncate">
                  {lastPlannedTrip.destinationName}
                </div>
                <div className="text-[11.5px] font-semibold text-[var(--muted)] truncate mt-0.5 gt-num">
                  {[
                    lastPlannedTrip.originName ? `${t.fromLabel}: ${lastPlannedTrip.originName}` : null,
                    lastPlannedTrip.estimatedMinutes
                      ? `~${lastPlannedTrip.estimatedMinutes} ${t.metroMinutesUnit}`
                      : null,
                    lastPlannedTrip.estimatedFareInr
                      ? `₹${lastPlannedTrip.estimatedFareInr}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => navigate('/trips')}
                className="min-h-[38px] px-3 rounded-[11px] bg-[var(--cream)] border border-[var(--line)] text-[12px] font-bold text-[var(--ink)] inline-flex items-center justify-center gap-1 hover:bg-[var(--violet-soft)]/50 active:scale-[0.98] transition-all"
              >
                <span>{t.allTripsLinkLabel}</span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)]" />
              </button>

              <button
                type="button"
                onClick={() => void handleGoLastPlannedTrip()}
                disabled={goingSavedTrip}
                className="min-h-[38px] px-3 rounded-[11px] bg-[var(--violet-soft)] border border-[var(--violet-border-soft)] text-[12px] font-extrabold text-[var(--violet)] inline-flex items-center justify-center gap-1 shadow-[var(--shadow-hard-small)] hover:bg-[var(--violet-hover)] active:scale-[0.98] transition-all"
              >
                <span>{goingSavedTrip ? '…' : t.planAgainBtn}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        ) : (
          <section
            aria-label={t.myTripTitle}
            className="gt-card-compact p-3.5 border-t-[4px] border-t-[var(--violet)] bg-[var(--white)] flex flex-col gap-2.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => navigate('/plan')}
              className="flex items-center gap-3 min-w-0 w-full text-left"
            >
              <span className="w-10 h-10 rounded-[12px] bg-[var(--violet-soft)] text-[var(--violet)] flex items-center justify-center shrink-0">
                <Bookmark className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-extrabold text-[var(--ink)] leading-tight truncate">
                  {t.planFirstTripTitle}
                </div>
                <div className="text-[11.5px] font-semibold text-[var(--muted)] mt-0.5 truncate">
                  {t.planFirstTripSub}
                </div>
              </div>
            </button>

            <div className={`grid gap-2 ${savedTripsList.length > 0 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {savedTripsList.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/trips')}
                  className="min-h-[38px] px-3 rounded-[11px] bg-[var(--cream)] border border-[var(--line)] text-[12px] font-bold text-[var(--ink)] inline-flex items-center justify-center gap-1 hover:bg-[var(--violet-soft)]/50 active:scale-[0.98] transition-all"
                >
                  <span>{t.allTripsLinkLabel}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)]" />
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/plan')}
                className="min-h-[38px] px-3 rounded-[11px] bg-[var(--violet-soft)] border border-[var(--violet-border-soft)] text-[12px] font-extrabold text-[var(--violet)] inline-flex items-center justify-center gap-1 shadow-[var(--shadow-hard-small)] hover:bg-[var(--violet-hover)] active:scale-[0.98] transition-all"
              >
                <span>{t.startPlanningBtn}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        )}
      </div>

      {/* GPS & Complete Pune Places Autocomplete Location Picker Sheet */}
      {locationSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pick starting location in Pune"
          className="fixed inset-0 z-50 bg-[var(--ink)]/45 backdrop-blur-[2px] flex items-end justify-center p-3"
        >
          <div className="gt-card bg-[var(--cream)] w-full max-w-[400px] p-4 max-h-[82dvh] overflow-y-auto gt-sheet-rise">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-extrabold text-[var(--ink)] m-0">
                {t.d2dStartingNearLabel}
              </h3>
              <button
                type="button"
                onClick={() => setLocationSheetOpen(false)}
                aria-label="Close"
                className="gt-icon-btn !w-10 !h-10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setManualOriginText('');
                setManualOriginCoords(null);
                requestLocation();
                setLocationSheetOpen(false);
              }}
              className="gt-btn gt-btn-pink w-full mb-3 text-xs"
            >
              <Navigation className="w-4 h-4" />
              <span>{t.d2dUseLiveGpsBtn}</span>
            </button>

            <div className="flex gap-2 mb-2.5">
              <input
                type="text"
                value={originDraft}
                onChange={(e) => setOriginDraft(e.target.value)}
                placeholder={t.d2dStartingInputPlaceholder}
                className="gt-input flex-1 text-xs"
              />
              <button
                type="button"
                onClick={async () => {
                  const trimmed = originDraft.trim();
                  setManualOriginText(trimmed);
                  if (!trimmed) {
                    setManualOriginCoords(null);
                    setLocationSheetOpen(false);
                    return;
                  }
                  try {
                    const res = await safeFetchJson<{ location?: { lat?: number; lng?: number; label?: string } }>(
                      '/api/geocode',
                      {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ query: trimmed }),
                      }
                    );
                    if (
                      res.ok &&
                      res.data.location &&
                      typeof res.data.location.lat === 'number' &&
                      typeof res.data.location.lng === 'number'
                    ) {
                      setManualOriginCoords({
                        lat: res.data.location.lat,
                        lng: res.data.location.lng,
                      });
                    } else {
                      setManualOriginCoords(null);
                    }
                  } catch {
                    setManualOriginCoords(null);
                  }
                  setLocationSheetOpen(false);
                }}
                className="gt-btn gt-btn-pink !min-h-[44px] px-4 text-xs"
              >
                Apply
              </button>
            </div>

            {originSuggestions.length > 0 && (
              <div className="rounded-[14px] bg-[var(--white)] border border-[var(--line)] divide-y divide-[var(--line)] mb-3 overflow-hidden">
                {originSuggestions.slice(0, 6).map((s) => (
                  <button
                    key={s.placeId}
                    type="button"
                    onClick={() => void handleSelectOriginSuggestion(s)}
                    className="w-full min-h-[44px] px-3 py-2 text-left hover:bg-[var(--pink-soft)] flex items-start gap-2"
                  >
                    <MapPin className="w-4 h-4 text-[var(--pink)] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)] truncate">
                        {s.mainText}
                      </div>
                      {s.secondaryText && (
                        <div className="text-[11px] font-normal text-[var(--muted)] truncate">
                          {s.secondaryText}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="text-xs font-bold text-[var(--muted)] mb-2">
              Pune Metro Stations (Blue · Purple · Pink)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {featuredStations.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setManualOriginText(st.name.en);
                    setManualOriginCoords({ lat: st.lat, lng: st.lng });
                    setOriginDraft(st.name.en);
                    setLocationSheetOpen(false);
                  }}
                  className="min-h-[36px] px-3 py-1 rounded-full bg-[var(--white)] border border-[var(--line)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--pink)]"
                >
                  {st.name[lang] || st.name.en}
                </button>
              ))}
            </div>

            <p className="text-xs font-normal text-[var(--muted)] mt-3 mb-0 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{t.footerDisclaimer}</span>
            </p>
          </div>
        </div>
      )}
      {goingSavedTrip && (
        <div className="fixed inset-0 z-50 bg-[var(--cream)]/92 backdrop-blur-sm flex items-center justify-center p-5">
          <div className="w-full max-w-[360px]">
            <RoutePlanningLoader
              lang={lang}
              destination={lastPlannedTrip?.destinationName || undefined}
              serverProgressPct={savedTripPct}
              serverStage={savedTripStage}
              completed={savedTripCompleted}
              onFinishAnimation={() => savedTripFinishRef.current?.()}
            />
          </div>
        </div>
      )}
    </div>
  );
};
