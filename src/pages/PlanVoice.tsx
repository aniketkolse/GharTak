import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Mic, Keyboard, Sparkles, MapPin, Navigation, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TakuMascot } from '../components/TakuMascot';
import { RoutePlanningLoader } from '../components/RoutePlanningLoader';
import { fetchPlanWithProgress, type PlanProgressStep } from '../lib/planStream';
import {
  fetchPlaceDetails,
  fetchPlacesAutocomplete,
  getInstantLocalPlaceSuggestions,
  type PlaceSuggestion,
} from '../lib/transitApi';
import type { DoorToDoorPlan } from '../types/doorToDoor';

export const PlanVoice: React.FC = () => {
  const {
    lang,
    setLang,
    t,
    navigate,
    goBack,
    userLocation,
    geoStatus,
    requestLocation,
    nearestStation,
    nearestStreet,
    manualOriginText,
    setManualOriginText,
    manualOriginCoords,
    setManualOriginCoords,
    liveReports,
    prefillPlanQuery,
    setPrefillPlanQuery,
    setLatestTripResult,
    setActiveDoorToDoorPlan,
    openMetroAiSession,
    metroAiLiveActive,
    showToast,
  } = useApp();

  const [transcript, setTranscript] = useState<string>(prefillPlanQuery || '');
  const [destinationCoords, setDestinationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [typingMode, setTypingMode] = useState<boolean>(true);
  const [planning, setPlanning] = useState<boolean>(false);
  const [planProgressPct, setPlanProgressPct] = useState<number>(8);
  const [planStage, setPlanStage] = useState<PlanProgressStep>('intent');
  const [planCompleted, setPlanCompleted] = useState<boolean>(false);
  const finishResolverRef = useRef<(() => void) | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingOrigin, setEditingOrigin] = useState<boolean>(false);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);
  const [originSuggestions, setOriginSuggestions] = useState<PlaceSuggestion[]>([]);

  useEffect(() => {
    if (prefillPlanQuery) {
      setTranscript(prefillPlanQuery);
    }
  }, [prefillPlanQuery]);

  // Instant 0ms Pune Gazetteer + debounced Google Places API (New) Autocomplete for Destination
  useEffect(() => {
    const q = transcript.trim();
    if (q.length < 2) {
      setDestSuggestions([]);
      return;
    }
    let active = true;
    const instant = getInstantLocalPlaceSuggestions(q);
    if (instant.length > 0) {
      setDestSuggestions(instant);
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchPlacesAutocomplete(q, userLocation, (partial) => {
          if (active) setDestSuggestions(partial);
        });
        if (active) setDestSuggestions(res.suggestions || []);
      } catch {
        if (active && instant.length === 0) setDestSuggestions([]);
      }
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [transcript, userLocation]);

  // Instant 0ms Pune Gazetteer + debounced Google Places API (New) Autocomplete for Manual Origin
  useEffect(() => {
    if (!editingOrigin) {
      setOriginSuggestions([]);
      return;
    }
    const q = manualOriginText.trim();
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
  }, [editingOrigin, manualOriginText, userLocation]);

  const handleSelectDest = async (s: PlaceSuggestion) => {
    const cleanText = s.mainText || s.fullText;
    setTranscript(cleanText);
    setDestSuggestions([]);
    try {
      if (typeof s.lat === 'number' && typeof s.lng === 'number') {
        setDestinationCoords({ lat: s.lat, lng: s.lng });
      } else {
        const details = await fetchPlaceDetails(s.placeId, s.fullText);
        setDestinationCoords({ lat: details.lat, lng: details.lng });
      }
    } catch {
      setDestinationCoords(null);
    }
  };

  const handleSelectOrigin = async (s: PlaceSuggestion) => {
    const cleanText = s.mainText || s.fullText;
    setManualOriginText(cleanText);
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
    setEditingOrigin(false);
  };

  const handleMakePlan = async (overrideQuery?: string) => {
    const query = (overrideQuery ?? transcript).trim();
    if (query.length < 2) {
      setErrorMsg(t.whereToGoPlaceholder);
      setTypingMode(true);
      return;
    }
    setPlanning(true);
    setPlanProgressPct(8);
    setPlanStage('intent');
    setPlanCompleted(false);
    setErrorMsg(null);
    setPrefillPlanQuery(query);

    const effectiveOriginCoords =
      manualOriginCoords || (userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null);

    try {
      const { ok, data } = await fetchPlanWithProgress({
        body: {
          query,
          lang,
          userCoords: effectiveOriginCoords,
          originText: manualOriginText || undefined,
          destinationCoords: destinationCoords || undefined,
          activeAlerts: liveReports,
        },
        onProgress: (pct, step) => {
          setPlanProgressPct(pct);
          setPlanStage(step);
        },
      });
      if (!ok || !data.plan) {
        throw new Error(data.error || 'Could not compute route right now.');
      }
      if (data.structuredPlan?.status === 'needs_origin') {
        setEditingOrigin(true);
        setErrorMsg(data.structuredPlan.errorMessage || data.replyText || t.d2dNeedsOriginTitle);
        return;
      }
      if (
        data.structuredPlan?.status === 'destination_not_found' ||
        data.structuredPlan?.status === 'needs_clarification'
      ) {
        setErrorMsg(
          data.structuredPlan.errorMessage || data.replyText || t.d2dNotFoundTitle
        );
        return;
      }
      setActiveDoorToDoorPlan(data.structuredPlan ?? null);
      const winningTopMode =
        data.structuredPlan?.goalOptions?.find((o: { isWinner?: boolean }) => o.isWinner)?.mode ||
        data.structuredPlan?.recommendedTopMode ||
        (data.structuredPlan?.skipMetro ? 'auto_walk' : 'metro');
      setLatestTripResult({
        query,
        replyText: data.replyText || '',
        plan: data.plan as never,
        structuredPlan: data.structuredPlan ?? null,
        preferredTopMode: winningTopMode,
        updatedAtMs: Date.now(),
      });
      setPlanProgressPct(100);
      setPlanStage('ready');
      setPlanCompleted(true);
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          finishResolverRef.current = null;
          resolve();
        };
        finishResolverRef.current = finish;
        window.setTimeout(finish, 2400);
      });
      navigate('/plan/result');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to plan trip right now.';
      setErrorMsg(msg);
      showToast(msg);
    } finally {
      finishResolverRef.current = null;
      setPlanning(false);
      setPlanCompleted(false);
    }
  };

  const originDisplay =
    manualOriginText ||
    nearestStreet ||
    (userLocation && nearestStation
      ? `${nearestStation.name[lang] || nearestStation.name.en} (GPS)`
      : geoStatus === 'locating'
        ? t.gpsLocatingLabel
        : t.gpsDeniedLabel);

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Calm Elevated Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-3.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => goBack('/')}
          aria-label={t.backBtnLabel}
          className="gt-icon-btn"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="min-w-0 text-center">
          <h1 className="text-[15px] font-extrabold text-[var(--ink)] tracking-tight truncate">
            {t.planTitle}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setLang(lang === 'mr' ? 'hi' : lang === 'hi' ? 'en' : 'mr')}
            aria-label={lang === 'mr' ? 'भाषा बदला' : lang === 'hi' ? 'भाषा बदलें' : 'Switch language'}
            className="min-h-[40px] px-3 rounded-[12px] bg-[var(--track)] text-[var(--ink)] border border-[var(--line)] text-xs font-extrabold"
          >
            {lang === 'mr' ? 'म' : lang === 'hi' ? 'हिं' : 'En'}
          </button>
          <button
            type="button"
            onClick={() => setTypingMode((v) => !v)}
            className="min-h-[40px] px-3 rounded-[12px] bg-[var(--pink-soft)] text-[var(--pink)] border border-[var(--pink)]/25 text-xs font-extrabold inline-flex items-center gap-1"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>{typingMode ? 'Voice' : 'Type'}</span>
          </button>
        </div>
      </header>

      {/* Scrollable Workspace */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 pt-4 pb-3 flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-stretch lg:gap-6 lg:px-8 lg:py-8 lg:max-w-[1180px] lg:mx-auto lg:w-full">
        {planning ? (
          <RoutePlanningLoader
            lang={lang}
            destination={transcript.trim() || undefined}
            serverProgressPct={planProgressPct}
            serverStage={planStage}
            completed={planCompleted}
            onFinishAnimation={() => finishResolverRef.current?.()}
          />
        ) : (
        <>
        {/* Route Origin + Destination Card */}
        <section className="gt-card p-4 lg:p-6 flex flex-col gap-3 lg:gap-4">
          {/* Origin Row */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
            <button
              type="button"
              onClick={() => setEditingOrigin((v) => !v)}
              className="flex items-center gap-2.5 text-left min-w-0 flex-1 min-h-[38px]"
            >
              <span className="w-7 h-7 rounded-full bg-[var(--green-soft)] text-[var(--green)] flex items-center justify-center shrink-0">
                <MapPin className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  {t.fromLabel}
                </div>
                <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                  {originDisplay}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setManualOriginText('');
                setManualOriginCoords(null);
                setEditingOrigin(false);
                requestLocation();
              }}
              className="min-h-[36px] px-3 rounded-full bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green)]/25 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
            >
              <Navigation className="w-3 h-3" />
              <span>GPS</span>
            </button>
          </div>

          {editingOrigin && (
            <div className="flex flex-col gap-1.5 pb-1">
              <input
                type="text"
                value={manualOriginText}
                onChange={(e) => {
                  setManualOriginText(e.target.value);
                  setManualOriginCoords(null);
                }}
                placeholder={t.d2dStartingInputPlaceholder}
                className="gt-input text-xs"
              />
              {originSuggestions.length > 0 && (
                <div className="rounded-[12px] bg-[var(--cream)] border border-[var(--line)] divide-y divide-[var(--line)] max-h-[130px] overflow-y-auto">
                  {originSuggestions.slice(0, 4).map((s) => (
                    <button
                      key={s.placeId}
                      type="button"
                      onClick={() => void handleSelectOrigin(s)}
                      className="w-full min-h-[40px] px-3 py-2 text-left text-xs font-bold text-[var(--ink)] hover:bg-[var(--pink-soft)] truncate"
                    >
                      {s.mainText} · <span className="text-[var(--muted)]">{s.secondaryText}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Destination Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleMakePlan();
            }}
            className="flex flex-col gap-1.5"
          >
            <label className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--pink)]">
              {t.whereToGoLabel}
            </label>
            <input
              type="text"
              value={transcript}
              onChange={(e) => {
                setTranscript(e.target.value);
                setDestinationCoords(null);
              }}
              placeholder={t.whereToGoPlaceholder}
              autoFocus={typingMode}
              className="gt-input !min-h-[48px] text-sm"
            />
          </form>

          {destSuggestions.length > 0 && (
            <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] divide-y divide-[var(--line)] max-h-[160px] overflow-y-auto">
              {destSuggestions.slice(0, 4).map((s) => (
                <button
                  key={s.placeId}
                  type="button"
                  onClick={() => void handleSelectDest(s)}
                  className="w-full min-h-[44px] px-3 py-2 text-left hover:bg-[var(--pink-soft)] flex items-start gap-2.5"
                >
                  <MapPin className="w-4 h-4 text-[var(--pink)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                      {s.mainText}
                    </div>
                    {s.secondaryText && (
                      <div className="text-[11px] font-semibold text-[var(--muted)] truncate">
                        {s.secondaryText}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Central Unified Metro AI Voice Launcher */}
        <section className="gt-card p-5 lg:p-8 flex flex-col items-center justify-center text-center gap-3 lg:gap-4 my-auto lg:my-0">
          <div className="relative flex items-center justify-center w-36 h-36 lg:w-48 lg:h-48">
            <span
              className={`absolute inset-0 rounded-full bg-[var(--pink-soft)] ${
                metroAiLiveActive ? 'gt-pulse-ring' : ''
              }`}
              aria-hidden="true"
            />
            <span
              className="absolute inset-4 rounded-full bg-[var(--pink)]/12"
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={() => openMetroAiSession({ autoMic: true, mode: 'plan' })}
              aria-label={t.tapMicToSpeak}
              className="relative z-10 w-24 h-24 rounded-full bg-[var(--pink-soft)] text-[var(--pink-active)] border-2 border-[var(--pink-border-soft)] shadow-[var(--shadow-hard)] flex items-center justify-center hover:bg-[var(--pink-cheek)] active:scale-95 transition-all"
            >
              <Mic className="w-8 h-8" />
            </button>

            <div className="absolute -top-1 -right-1 z-20 pointer-events-none">
              <TakuMascot variant="listening" size="xs" />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--ink)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--pink)] shrink-0" />
            <span>{metroAiLiveActive ? t.listeningLive : t.tapMicToSpeak}</span>
          </div>
          <p className="text-[11px] font-semibold text-[var(--muted)] max-w-[260px] leading-snug">
            {t.metroAiSubtitle}
          </p>
        </section>
        </>
        )}
      </div>

      {/* Sticky Bottom Error + Primary CTA */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-4 py-3 lg:px-8 lg:py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 lg:gap-4">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-[12px] bg-[var(--red-soft)] text-[var(--red)] px-3 py-2 text-xs font-extrabold border border-[var(--red)]/30 lg:flex-1"
          >
            {errorMsg}
          </div>
        )}
        <button
          type="button"
          onClick={() => void handleMakePlan()}
          disabled={planning}
          className="gt-btn gt-btn-pink w-full lg:ml-auto lg:w-[280px] text-sm font-extrabold"
        >
          <span>{planning ? t.planPlanning : t.planSubmitBtn}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </footer>
    </div>
  );
};
