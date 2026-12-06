import React, { useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  Languages,
  Mic,
  ScanLine,
  Megaphone,
  AlertTriangle,
  X,
  Navigation,
  ChevronRight,
  TrainFront,
  Check,
  Search,
  ArrowRight,
  Bookmark,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { safeFetchJson } from '../lib/api';
import { fetchPlaceDetails, fetchPlacesAutocomplete, type PlaceSuggestion } from '../lib/transitApi';
import { formatDistance } from '../lib/distance';
import { Lang } from '../data/i18n';
import { RoutePlanningLoader } from '../components/RoutePlanningLoader';
import type { DoorToDoorPlan } from '../types/doorToDoor';

const LANG_OPTIONS: Array<{ code: Lang; short: string; label: string; native: string }> = [
  { code: 'mr', short: 'मराठी', label: 'Marathi', native: 'मराठी' },
  { code: 'hi', short: 'हिंदी', label: 'Hindi', native: 'हिंदी' },
  { code: 'en', short: 'ENG', label: 'English', native: 'English' },
];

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
    setLang,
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
    reportsLoading,
    reportsError,
    savedDailyTrip,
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
  const [langSheetOpen, setLangSheetOpen] = useState(false);
  const [goingSavedTrip, setGoingSavedTrip] = useState(false);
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
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchPlacesAutocomplete(q, userLocation);
        setOriginSuggestions(res.suggestions || []);
      } catch {
        setOriginSuggestions([]);
      }
    }, 240);
    return () => window.clearTimeout(timer);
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

  const handleGoSavedTrip = async () => {
    if (!savedDailyTrip || goingSavedTrip) return;
    setGoingSavedTrip(true);
    try {
      const originCoords =
        manualOriginCoords || (userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null);
      const { ok, data } = await safeFetchJson<{
        plan?: unknown;
        replyText?: string;
        structuredPlan?: DoorToDoorPlan | null;
      }>('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: savedDailyTrip.query,
          lang,
          userCoords: originCoords,
          originText: manualOriginText || savedDailyTrip.originName,
          activeAlerts: liveReports,
        }),
      });
      if (ok && data.plan) {
        setActiveDoorToDoorPlan(data.structuredPlan ?? null);
        setLatestTripResult({
          query: savedDailyTrip.query,
          replyText: data.replyText || '',
          plan: data.plan as never,
          structuredPlan: data.structuredPlan ?? null,
          updatedAtMs: Date.now(),
        });
        navigate('/plan/result');
        return;
      }
    } catch {
      // Fallback below
    } finally {
      setGoingSavedTrip(false);
    }
    setPrefillPlanQuery(savedDailyTrip.query);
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

  const activeLangShort = LANG_OPTIONS.find((p) => p.code === lang)?.short ?? 'मराठी';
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

  const liveStationName = nearestStation
    ? nearestStation.name[lang] || nearestStation.name.en
    : '';

  const nearbyReports = useMemo(() => {
    if (!nearestStation) return [];
    return liveReports.filter((r) => r.stationId === nearestStation.id);
  }, [liveReports, nearestStation]);

  const liveTopLabels = nearbyReports
    .slice(0, 2)
    .map((r) => t.problemLabels[r.problemType])
    .join(' · ');

  let liveStripText = '';
  let liveStripTone: 'ok' | 'alert' | 'muted' = 'muted';
  if (reportsLoading && liveReports.length === 0) {
    liveStripText = t.liveCheckingUpdates;
  } else if (reportsError && liveReports.length === 0) {
    liveStripText = t.liveUpdatesUnavailable;
  } else if (nearestStation) {
    if (nearbyReports.length > 0) {
      liveStripText = t.liveUpdatesNearbyTemplate
        .replace('{count}', String(nearbyReports.length))
        .replace('{station}', liveStationName);
      if (liveTopLabels) liveStripText += ` · ${liveTopLabels}`;
      liveStripTone = 'alert';
    } else {
      liveStripText = t.liveNoReportsNearTemplate.replace('{station}', liveStationName);
      liveStripTone = 'ok';
    }
  } else if (liveReports.length > 0) {
    liveStripText = t.liveReportsCityTemplate.replace('{count}', String(liveReports.length));
    liveStripTone = 'alert';
  } else {
    liveStripText = t.liveNoReportsCity;
    liveStripTone = 'ok';
  }

  const liveStripCanOpenMap =
    nearbyReports.length > 0 || (!nearestStation && liveReports.length > 0);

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

  const handleOpenLiveUpdates = () => {
    if (nearestStation) {
      setSelectedStationId(nearestStation.id);
      setTargetStationId(nearestStation.id);
    }
    navigate('/map');
  };

  const handleResumeActiveTrip = () => {
    if (!hasActivePlan) return;
    const alightingId = activeDoorToDoorPlan?.metroLeg?.alightingStation?.id;
    if (alightingId) {
      setSelectedStationId(alightingId);
      setTargetStationId(alightingId);
    }
    navigate(isTripNavigating ? '/map' : '/plan/result');
  };

  const liveStripInner = (
    <>
      <span
        aria-hidden="true"
        className={`w-2 h-2 rounded-full shrink-0 ${
          liveStripTone === 'alert'
            ? 'bg-[var(--orange)]'
            : liveStripTone === 'ok'
              ? 'bg-[var(--green)]'
              : 'bg-[var(--navy-muted)]'
        }`}
      />
      <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-[var(--white)]/90">
        {liveStripText}
      </span>
    </>
  );

  return (
    <div className="h-full min-h-0 flex flex-col bg-[var(--cream)] overflow-hidden">
      {/* Minimal Dark Tri-Line Banner: Clean Purple · Pink · Blue (Aqua) Circles */}
      <header className="gt-navy-header px-5 pt-5 pb-5 shrink-0 relative overflow-hidden">
        {/* Three Minimal Soft Circular Accents (Purple, Blue Aqua, Pink) — zero busy lines */}
        <div
          aria-hidden="true"
          className="absolute -right-8 -top-10 w-32 h-32 rounded-full bg-[var(--violet)] opacity-20 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute right-10 -bottom-10 w-24 h-24 rounded-full bg-[var(--pink)] opacity-18 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -right-2 -bottom-8 w-20 h-20 rounded-full bg-[var(--aqua-line)] opacity-22 pointer-events-none"
        />

        <div className="relative z-10 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[24px] font-extrabold text-[var(--white)] leading-tight truncate m-0 tracking-tight">
              {getGreeting()}
            </h1>

            <button
              type="button"
              onClick={() => {
                setOriginDraft(manualOriginText);
                setLocationSheetOpen(true);
              }}
              className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-[var(--navy-muted)] hover:text-[var(--white)] transition-colors min-h-[36px] max-w-full text-left"
            >
              <span className="w-6 h-6 rounded-full bg-[var(--navy-surface)] border border-[var(--navy-line)] flex items-center justify-center shrink-0">
                <MapPin className="w-3.5 h-3.5 text-[var(--yellow)]" />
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
            onClick={() => setLangSheetOpen(true)}
            aria-label={t.onboardLangTitle}
            className="min-h-[44px] px-3.5 rounded-[14px] bg-[var(--navy-surface)]/95 border border-[var(--navy-line)] text-xs font-extrabold text-[var(--white)] inline-flex items-center gap-2 active:scale-95 transition-transform shrink-0 shadow-[var(--shadow-hard-small)]"
          >
            <Languages className="w-4 h-4 text-[var(--yellow)] shrink-0" />
            <span className="whitespace-nowrap">{activeLangShort}</span>
          </button>
        </div>

        {/* Live rider reports near the nearest station */}
        {liveStripCanOpenMap ? (
          <button
            type="button"
            onClick={handleOpenLiveUpdates}
            aria-label={liveStripText}
            className="relative z-10 mt-3 w-full min-h-[40px] px-3 rounded-[12px] bg-[var(--navy-surface)]/90 border border-[var(--navy-line)] inline-flex items-center gap-2 text-left active:scale-[0.99] transition-transform"
          >
            {liveStripInner}
            <ChevronRight className="w-3.5 h-3.5 text-[var(--navy-muted)] shrink-0" />
          </button>
        ) : (
          <div
            role="status"
            aria-label={liveStripText}
            className="relative z-10 mt-3 w-full min-h-[40px] px-3 rounded-[12px] bg-[var(--navy-surface)]/90 border border-[var(--navy-line)] inline-flex items-center gap-2"
          >
            {liveStripInner}
          </div>
        )}

        {/* Precision Tri-Corridor Accent Strip (Purple · Pink · Blue Aqua) */}
        <div
          aria-hidden="true"
          className="absolute bottom-0 inset-x-0 h-[3px] grid grid-cols-3 pointer-events-none"
        >
          <span className="bg-[var(--violet)]" />
          <span className="bg-[var(--pink)]" />
          <span className="bg-[var(--aqua-line)]" />
        </div>
      </header>

      {/* Spacious Consumer Cards: Plan, Guide, Report & My Trip Only */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 pt-5 pb-6 flex flex-col gap-4">
        {/* 0. Resume active trip / view the latest plan */}
        {activeDoorToDoorPlan && activeDoorToDoorPlan.status === 'ok' && (
          <section
            aria-label={isTripNavigating ? t.resumeTripTitle : t.planReadyTitle}
            className={`gt-card-compact p-4 flex items-center gap-3 shrink-0 border ${
              isTripNavigating
                ? 'border-[var(--pink)]/30 bg-[var(--pink-soft)]/45'
                : 'border-[var(--violet)]/30 bg-[var(--violet-soft)]/45'
            }`}
          >
            <span
              className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
                isTripNavigating
                  ? 'bg-[var(--pink)] text-[var(--white)]'
                  : 'bg-[var(--violet)] text-[var(--white)]'
              }`}
            >
              <Navigation className="w-5 h-5" />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {isTripNavigating && (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-[var(--pink)] animate-pulse motion-reduce:animate-none"
                  />
                )}
                <span
                  className={`text-[11px] font-extrabold uppercase tracking-wider ${
                    isTripNavigating ? 'text-[var(--pink)]' : 'text-[var(--violet)]'
                  }`}
                >
                  {isTripNavigating ? t.resumeTripTitle : t.planReadyTitle}
                </span>
              </div>
              <div className="text-sm font-extrabold text-[var(--ink)] truncate mt-0.5">
                {activeDoorToDoorPlan.destination.name}
              </div>
              {resumeSubtitle && (
                <div className="text-[11px] font-semibold text-[var(--muted)] truncate mt-0.5">
                  {resumeSubtitle}
                </div>
              )}
            </div>

            {isTripNavigating ? (
              <button
                type="button"
                onClick={handleResumeActiveTrip}
                className="min-h-[40px] px-3 rounded-[12px] bg-[var(--pink)] text-[var(--white)] text-xs font-extrabold inline-flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
              >
                <span>{t.resumeTripButton}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleResumeActiveTrip}
                  className="min-h-[40px] px-3 rounded-[12px] bg-[var(--violet)] text-[var(--white)] text-xs font-extrabold inline-flex items-center gap-1 active:scale-95 transition-transform"
                >
                  <span>{t.planReadyButton}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveDoorToDoorPlan(null);
                    setLatestTripResult(null);
                  }}
                  aria-label={t.resumeDismissLabel}
                  className="w-9 h-9 rounded-full bg-[var(--white)] border border-[var(--line)] text-[var(--muted)] flex items-center justify-center shrink-0 active:scale-95 transition-transform"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>
        )}

        {/* 1. Primary Plan Card + Metro AI Mic */}
        <section
          aria-label={t.planTitle}
          className="gt-card p-5 border-t-[4px] border-t-[var(--blue)] flex flex-col gap-3.5 shrink-0"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                <Navigation className="w-3.5 h-3.5" />
                <span>{t.planTitle}</span>
              </div>
              <h2 className="text-xl font-extrabold text-[var(--ink)] leading-snug mt-0.5 m-0">
                {t.whereToGoLabel}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => openMetroAiSession({ autoMic: true, mode: 'plan' })}
              aria-label={t.tapMicToSpeak}
              className="w-12 h-12 rounded-full bg-[var(--blue)] text-[var(--white)] shadow-[var(--shadow-hard-small)] flex items-center justify-center hover:bg-[var(--blue-deep)] active:scale-95 transition-all shrink-0"
            >
              <Mic className="w-5 h-5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/plan')}
            className="w-full min-h-[52px] px-4 rounded-[16px] bg-[var(--blue-soft)]/75 border border-[var(--blue)]/25 flex items-center justify-between gap-2 text-left hover:border-[var(--blue)] transition-colors"
          >
            <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-[var(--slate)] truncate">
              <Search className="w-4 h-4 text-[var(--blue)] shrink-0" />
              <span className="truncate">{t.whereToGoPlaceholder}</span>
            </span>
            <ArrowRight className="w-4 h-4 text-[var(--blue)] shrink-0" />
          </button>

          <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)] gt-num">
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

        {/* 2. Spacious Guide Camera & 3-Second Report Cards */}
        <div className="grid grid-cols-2 gap-3.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/guide')}
            className="gt-card-compact p-4 border-t-[4px] border-t-[var(--pink)] flex flex-col justify-between text-left min-h-[138px] hover:bg-[var(--pink-soft)]/45 active:scale-[0.98] transition-all"
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-11 h-11 rounded-[13px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center">
                <ScanLine className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-bold text-[var(--pink)] whitespace-nowrap">
                AI Vision
              </span>
            </div>
            <div className="mt-3">
              <div className="text-base font-extrabold text-[var(--ink)] leading-tight">
                {t.guideActionBtn}
              </div>
              <div className="text-xs font-semibold text-[var(--muted)] mt-1 leading-snug">
                {t.guideCardSub}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/report')}
            className="gt-card-compact p-4 border-t-[4px] border-t-[var(--orange)] flex flex-col justify-between text-left min-h-[138px] hover:bg-[var(--orange-soft)]/50 active:scale-[0.98] transition-all"
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-11 h-11 rounded-[13px] bg-[var(--orange-soft)] text-[var(--orange)] flex items-center justify-center">
                <Megaphone className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-bold text-[var(--orange-ink)] whitespace-nowrap">
                3s Tap
              </span>
            </div>
            <div className="mt-3">
              <div className="text-base font-extrabold text-[var(--ink)] leading-tight">
                {t.reportTitle}
              </div>
              <div className="text-xs font-semibold text-[var(--muted)] mt-1 leading-snug">
                {t.reportCardSub}
              </div>
            </div>
          </button>
        </div>

        {/* 3. My Trip Card (Only bottom card on Home) */}
        {savedDailyTrip ? (
          <section
            aria-label={t.myTripTitle}
            className="gt-card-compact p-4 border border-[var(--line)] flex items-center justify-between gap-3 shrink-0"
          >
            <button
              type="button"
              onClick={() => navigate('/trips')}
              className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
            >
              <div className="w-11 h-11 rounded-[13px] bg-[var(--violet-soft)] flex items-center justify-center shrink-0">
                <TrainFront className="w-5 h-5 text-[var(--violet)]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--violet)]">
                  {t.myTripTitle}
                </div>
                <div className="text-sm font-extrabold text-[var(--ink)] truncate mt-0.5">
                  {savedDailyTrip.originName} → {savedDailyTrip.destinationName}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void handleGoSavedTrip()}
              disabled={goingSavedTrip}
              className="min-h-[44px] px-4 rounded-[12px] bg-[var(--violet)] text-[var(--white)] text-xs font-extrabold shrink-0 active:scale-95 transition-transform"
            >
              {goingSavedTrip ? '…' : 'Go'}
            </button>
          </section>
        ) : (
          <button
            type="button"
            onClick={() => navigate('/trips')}
            className="gt-card-compact p-4 border border-[var(--line)] flex items-center justify-between gap-3.5 text-left min-h-[80px] shrink-0 hover:bg-[var(--violet-soft)]/35 active:scale-[0.99] transition-all"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-[13px] bg-[var(--violet-soft)] text-[var(--violet)] flex items-center justify-center shrink-0">
                <Bookmark className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-base font-extrabold text-[var(--ink)] leading-tight truncate">
                  {t.myTripTitle}
                </div>
                <div className="text-xs font-semibold text-[var(--muted)] mt-1 truncate">
                  {savedTripsList.length > 0
                    ? `${savedTripsList.length} saved commute${savedTripsList.length === 1 ? '' : 's'} · 1-tap routing`
                    : 'Save your daily Pune commute for 1-tap routing'}
                </div>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[var(--violet)] shrink-0" />
          </button>
        )}
      </div>

      {/* Language Switcher Modal */}
      {langSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.onboardLangTitle}
          className="fixed inset-0 z-50 bg-[var(--ink)]/45 backdrop-blur-[2px] flex items-end justify-center p-3"
        >
          <div className="gt-card bg-[var(--cream)] w-full max-w-[400px] p-4 flex flex-col gap-2.5 gt-sheet-rise">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[var(--ink)] m-0">{t.onboardLangTitle}</h3>
              <button
                type="button"
                onClick={() => setLangSheetOpen(false)}
                aria-label="Close language picker"
                className="gt-icon-btn !w-10 !h-10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {LANG_OPTIONS.map((opt) => {
              const selected = lang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    setLang(opt.code);
                    setLangSheetOpen(false);
                  }}
                  className={`min-h-[56px] px-4 rounded-[16px] flex items-center justify-between text-left ${
                    selected ? 'gt-card-selected' : 'gt-card-compact'
                  }`}
                >
                  <div>
                    <div className="text-base font-bold text-[var(--ink)] leading-tight">
                      {opt.native}
                    </div>
                    <div className="text-xs font-medium text-[var(--muted)]">{opt.label}</div>
                  </div>
                  {selected && (
                    <span className="w-6 h-6 rounded-full bg-[var(--pink)] text-[var(--white)] flex items-center justify-center">
                      <Check className="w-3.5 h-3.5" strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setLangSheetOpen(false);
                navigate('/onboarding/language');
              }}
              className="min-h-[40px] text-xs font-bold text-[var(--pink)] hover:underline text-center"
            >
              Open Pune Metro overview
            </button>
          </div>
        </div>
      )}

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
              className="gt-btn gt-btn-green w-full mb-3 text-xs"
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
                className="min-h-[44px] px-4 rounded-[14px] bg-[var(--pink)] text-[var(--white)] font-bold text-xs"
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
              destination={savedDailyTrip?.destinationName || undefined}
            />
          </div>
        </div>
      )}
    </div>
  );
};
