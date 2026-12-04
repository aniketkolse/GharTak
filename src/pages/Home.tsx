import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Languages,
  Mic,
  ScanLine,
  Megaphone,
  CheckCircle2,
  AlertTriangle,
  X,
  Navigation,
  ChevronRight,
  CarFront,
  BusFront,
  TrainFront,
  Check,
  Award,
  Search,
  ArrowRight,
  Map as MapIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { safeFetchJson } from '../lib/api';
import { fetchPlaceDetails, fetchPlacesAutocomplete, type PlaceSuggestion } from '../lib/transitApi';
import { Lang } from '../data/i18n';
import type { DoorToDoorPlan } from '../types/doorToDoor';

const LANG_OPTIONS: Array<{ code: Lang; short: string; label: string; native: string }> = [
  { code: 'mr', short: 'मरा', label: 'Marathi', native: 'मराठी' },
  { code: 'hi', short: 'हिं', label: 'Hindi', native: 'हिंदी' },
  { code: 'en', short: 'En', label: 'English', native: 'English' },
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
    confirmReport,
    resolveReport,
    savedDailyTrip,
    helperPoints,
    officialReplies,
    liveTrains,
    livePmpmlBuses,
    showToast,
    setPrefillPlanQuery,
    setLatestTripResult,
    setActiveDoorToDoorPlan,
    setSelectedStationId,
    openMetroAiSession,
  } = useApp();

  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const [langSheetOpen, setLangSheetOpen] = useState(false);
  const [goingSavedTrip, setGoingSavedTrip] = useState(false);
  const [originDraft, setOriginDraft] = useState(manualOriginText);
  const [originSuggestions, setOriginSuggestions] = useState<PlaceSuggestion[]>([]);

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

  const getGreeting = () => {
    const hr = new Date().getHours();
    if (lang === 'mr') return hr < 12 ? 'शुभ सकाळ' : hr < 17 ? 'नमस्कार' : 'शुभ संध्या';
    if (lang === 'hi') return hr < 12 ? 'शुभ प्रभात' : hr < 17 ? 'नमस्ते' : 'शुभ संध्या';
    return hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  };

  const activeAlerts = liveReports.slice(0, 2);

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

  const formatTimeAgo = (createdAtMs: number) => {
    const mins = Math.max(0, Math.round((Date.now() - createdAtMs) / 60000));
    if (mins <= 1) return t.justNow;
    return `${mins} ${t.minsAgo}`;
  };

  const currentLocationLabel =
    manualOriginText ||
    nearestStreet ||
    (userLocation && nearestStation
      ? nearestStation.name[lang] || nearestStation.name.en
      : geoStatus === 'locating'
        ? t.gpsLocatingLabel
        : t.gpsDeniedLabel);

  const activeLangShort = LANG_OPTIONS.find((p) => p.code === lang)?.short ?? 'मरा';
  const stationFrequency = nearestStation?.frequencyEstimate || 'About every 5–8 min';

  return (
    <div className="h-full min-h-0 flex flex-col bg-[var(--cream)] overflow-hidden">
      {/* Deep Navy Transit Command Header */}
      <header className="gt-navy-header px-4 pt-3.5 pb-4 shrink-0 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -right-8 -top-10 w-36 h-36 rounded-full bg-[var(--pink)] opacity-18 pointer-events-none"
        />

        <div className="relative z-10 flex items-center justify-between gap-2 mb-2.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[var(--navy-surface)] border border-[var(--navy-line)] text-[11px] font-bold text-[var(--white)]">
            <span className="w-2 h-2 rounded-full bg-[var(--pink-mid)]" />
            <span>Pune Metro · Pink Line 3</span>
          </div>

          <button
            type="button"
            onClick={() => setLangSheetOpen(true)}
            aria-label="Switch language"
            className="min-h-[40px] px-3 rounded-[12px] bg-[var(--navy-surface)] border border-[var(--navy-line)] text-xs font-extrabold text-[var(--white)] inline-flex items-center gap-1.5 active:scale-95 transition-transform shrink-0"
          >
            <Languages className="w-4 h-4 text-[var(--pink-cheek)]" />
            <span>{activeLangShort}</span>
          </button>
        </div>

        <div className="relative z-10 flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[21px] font-extrabold text-[var(--white)] leading-tight truncate m-0">
              {getGreeting()}
            </h1>
            <button
              type="button"
              onClick={() => {
                setOriginDraft(manualOriginText);
                setLocationSheetOpen(true);
              }}
              className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pink-cheek)] hover:underline truncate max-w-full min-h-[28px]"
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate gt-num">
                {currentLocationLabel}
                {nearestDistanceKm !== null && !manualOriginText && nearestStation
                  ? ` · ${nearestDistanceKm.toFixed(1)} km`
                  : ''}
              </span>
            </button>
          </div>

          <div className="shrink-0 text-right gt-num">
            <div className="text-[11px] font-bold text-[var(--navy-muted)]">
              {liveTrains.length > 0 ? `${liveTrains.length} trains` : 'Line 3 live'}
            </div>
            <div className="text-[11px] font-bold text-[var(--yellow)]">
              {livePmpmlBuses.length > 0 ? `${livePmpmlBuses.length} PMPML live` : 'PMPML · Auto'}
            </div>
          </div>
        </div>
      </header>

      {/* Scrollable Workspace with Crisp Color-Coded Transit Cards */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 pt-3.5 pb-4 flex flex-col gap-3.5">
        {/* 1. Primary Cobalt-Accented Plan Card + Direct Metro AI Mic */}
        <section
          aria-label={t.planTitle}
          className="gt-card p-4 border-t-[4px] border-t-[var(--blue)] flex flex-col gap-3 shrink-0"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                <Navigation className="w-3.5 h-3.5" />
                <span>{t.planTitle}</span>
              </div>
              <h2 className="text-lg font-extrabold text-[var(--ink)] leading-snug mt-0.5 m-0">
                {t.whereToGoLabel}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => openMetroAiSession({ autoMic: true, mode: 'plan' })}
              aria-label={t.tapMicToSpeak}
              className="w-11 h-11 rounded-full bg-[var(--blue)] text-[var(--white)] shadow-[var(--shadow-hard-small)] flex items-center justify-center hover:bg-[var(--blue-deep)] active:scale-95 transition-all shrink-0"
            >
              <Mic className="w-5 h-5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/plan')}
            className="w-full min-h-[48px] px-3.5 rounded-[14px] bg-[var(--blue-soft)]/70 border border-[var(--blue)]/25 flex items-center justify-between gap-2 text-left hover:border-[var(--blue)] transition-colors"
          >
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--slate)] truncate">
              <Search className="w-4 h-4 text-[var(--blue)] shrink-0" />
              <span className="truncate">{t.whereToGoPlaceholder}</span>
            </span>
            <ArrowRight className="w-4 h-4 text-[var(--blue)] shrink-0" />
          </button>

          <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)] gt-num">
            <span className="truncate font-semibold">
              {nearestStation
                ? `${nearestStation.name[lang] || nearestStation.name.en} · ${stationFrequency}`
                : 'Maan ↔ District Court · PMPML · RTA Auto'}
            </span>
            <span className="font-extrabold text-[var(--teal)] shrink-0">
              {livePmpmlBuses.length > 0 ? `${livePmpmlBuses.length} live buses` : 'Live feed'}
            </span>
          </div>
        </section>

        {/* 2. Crisp Color-Coded Action Cards: Guide Camera (Pink) + Live Exit Report (Amber) */}
        <div className="grid grid-cols-2 gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/guide')}
            className="gt-card-compact p-3.5 border-t-[4px] border-t-[var(--pink)] flex flex-col justify-between text-left min-h-[118px] hover:bg-[var(--pink-soft)]/45 active:scale-[0.98] transition-all"
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center">
                <ScanLine className="w-5 h-5" />
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] text-[10px] font-extrabold">
                AI Vision
              </span>
            </div>
            <div className="mt-2.5">
              <div className="text-sm font-extrabold text-[var(--ink)] leading-tight">
                {t.guideActionBtn}
              </div>
              <div className="text-xs font-semibold text-[var(--muted)] mt-0.5 truncate">
                {t.guideTitle}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/report')}
            className="gt-card-compact p-3.5 border-t-[4px] border-t-[var(--orange)] flex flex-col justify-between text-left min-h-[118px] hover:bg-[var(--orange-soft)]/50 active:scale-[0.98] transition-all"
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--orange-soft)] text-[var(--orange)] flex items-center justify-center">
                <Megaphone className="w-5 h-5" />
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[var(--orange-soft)] text-[var(--orange-ink)] text-[10px] font-extrabold">
                3s Tap
              </span>
            </div>
            <div className="mt-2.5">
              <div className="text-sm font-extrabold text-[var(--ink)] leading-tight">
                {t.reportCardSub}
              </div>
              <div className="text-xs font-semibold text-[var(--muted)] mt-0.5 truncate">
                {t.reportTitle}
              </div>
            </div>
          </button>
        </div>

        {/* 3. Live Pune Map Strip (Teal/Green Accent) */}
        <button
          type="button"
          onClick={() => navigate('/map')}
          className="gt-card-compact px-3.5 py-3 border-l-[4px] border-l-[var(--teal)] flex items-center justify-between gap-3 text-left shrink-0 hover:bg-[var(--teal-soft)]/45 active:scale-[0.99] transition-all"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-[12px] bg-[var(--teal-soft)] text-[var(--teal)] flex items-center justify-center shrink-0">
              <MapIcon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[var(--ink)] leading-tight truncate">
                {t.navLiveMap} · Pune Metro &amp; PMPML
              </div>
              <div className="text-xs font-semibold text-[var(--muted)] mt-0.5 truncate gt-num">
                {liveTrains.length} moving trains · {livePmpmlBuses.length} city buses
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--teal)] shrink-0" />
        </button>

        {/* 4. Saved Daily Trip (when present) */}
        {savedDailyTrip && (
          <section
            aria-label={t.myTripTitle}
            className="gt-card-compact px-3.5 py-3 border-l-[4px] border-l-[var(--violet)] flex items-center justify-between gap-2.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => {
                setPrefillPlanQuery(savedDailyTrip.query);
                navigate('/plan');
              }}
              className="flex items-center gap-3 min-w-0 flex-1 text-left"
            >
              <div className="w-10 h-10 rounded-[12px] bg-[var(--violet-soft)] flex items-center justify-center shrink-0">
                <TrainFront className="w-5 h-5 text-[var(--violet)]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--violet)]">
                  {t.myTripTitle}
                </div>
                <div className="text-sm font-extrabold text-[var(--ink)] truncate">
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
        )}

        {/* 5. Today Near You · Live Alerts */}
        <section
          aria-label={t.todayTitle}
          aria-live="polite"
          className="gt-card-compact p-4 flex flex-col gap-3 shrink-0"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[var(--ink)] m-0">
              {t.todayNearYouLive}
            </h2>
            <button
              type="button"
              onClick={() => navigate('/map')}
              className="min-h-[36px] text-xs font-extrabold text-[var(--pink)] hover:underline inline-flex items-center gap-0.5"
            >
              <span>{t.seeAllMap}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {reportsLoading ? (
            <div className="flex flex-col gap-2">
              <div className="h-12 rounded-[12px] bg-[var(--track)] animate-pulse" />
              <div className="h-12 rounded-[12px] bg-[var(--track)] animate-pulse" />
            </div>
          ) : activeAlerts.length === 0 ? (
            <div className="flex items-start gap-2.5 pt-1 border-t border-[var(--line)]">
              <CheckCircle2 className="w-4 h-4 text-[var(--green)] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--ink)]">{t.todayEmptyTitle}</div>
                <p className="text-xs font-normal text-[var(--muted)] mt-0.5 m-0 leading-relaxed">
                  {t.todayEmptyTip}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--line)]">
              {activeAlerts.map((rep) => {
                const isBusGood =
                  rep.problemType === 'BUS_LATE' && rep.summary.toLowerCase().includes('seen');
                return (
                  <div
                    key={rep.id}
                    className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStationId(rep.stationId);
                        navigate('/map');
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <span
                        className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                          isBusGood
                            ? 'bg-[var(--green-soft)] text-[var(--green)]'
                            : 'bg-[var(--red-soft)] text-[var(--red)]'
                        }`}
                      >
                        {rep.problemType === 'BUS_LATE' ? (
                          <BusFront className="w-4 h-4" />
                        ) : (
                          <CarFront className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--ink)] leading-snug truncate">
                          {t.problemLabels[rep.problemType] || rep.problemType} · {rep.stationName}, {rep.exit}
                        </div>
                        <div className="text-xs font-medium text-[var(--muted)] truncate gt-num">
                          {rep.confirmations} {t.ridersUnit} · {formatTimeAgo(rep.createdAtMs)}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void confirmReport(rep)}
                        className="min-h-[40px] px-3 rounded-[10px] bg-[var(--pink-soft)] text-[var(--pink)] text-xs font-bold"
                      >
                        +{t.confirmAlertBtn}
                      </button>
                      {rep.problemType === 'NO_AUTOS' && (
                        <button
                          type="button"
                          onClick={() => {
                            void resolveReport(rep);
                            showToast(t.autosAvailableToast);
                          }}
                          aria-label={t.autosHereNowBtn}
                          className="min-h-[40px] min-w-[40px] px-2.5 rounded-[10px] bg-[var(--green-soft)] text-[var(--green)] text-xs font-bold"
                        >
                          ✓
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 6. Community Helpers & Official Replies Strip */}
        <button
          type="button"
          onClick={() => navigate('/helpers')}
          className="gt-card-compact px-3.5 py-3 flex items-center justify-between gap-2 text-left shrink-0 hover:border-[var(--pink)] active:scale-[0.99] transition-all"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-[10px] bg-[var(--yellow-soft)] text-[var(--orange-ink)] flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </span>
            <span className="text-xs font-semibold text-[var(--ink)] truncate gt-num">
              {t.navHelpers} · {helperPoints} {t.pointsUnit} · {officialReplies.length}{' '}
              {t.yourReportHeardTitle.toLowerCase()}
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0" />
        </button>
      </div>

      {/* Language Switcher Modal */}
      {langSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pick language"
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
                    selected
                      ? 'gt-card-selected'
                      : 'gt-card-compact'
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
              Open corridor overview
            </button>
          </div>
        </div>
      )}

      {/* Honest GPS & Places Autocomplete Location Picker Sheet */}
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
                onClick={() => {
                  setManualOriginText(originDraft.trim());
                  setManualOriginCoords(null);
                  setLocationSheetOpen(false);
                }}
                className="min-h-[44px] px-4 rounded-[14px] bg-[var(--pink)] text-[var(--white)] font-bold text-xs"
              >
                Apply
              </button>
            </div>

            {originSuggestions.length > 0 && (
              <div className="rounded-[14px] bg-[var(--white)] border border-[var(--line)] divide-y divide-[var(--line)] mb-3 overflow-hidden">
                {originSuggestions.slice(0, 4).map((s) => (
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
              Line 3 Open Stations
            </div>
            <div className="flex flex-wrap gap-1.5">
              {stations
                .filter((s) => s.status === 'OPEN')
                .slice(0, 10)
                .map((st) => (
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
    </div>
  );
};
