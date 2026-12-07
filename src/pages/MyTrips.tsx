import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Plus,
  Trash2,
  CheckCircle2,
  TrainFront,
  X,
  Route,
  MapPin,
  Navigation,
  Loader2,
  ArrowLeft,
  Bookmark,
} from 'lucide-react';
import { useApp, type LastPlannedTrip, type SavedDailyTrip } from '../context/AppContext';
import { ListCardSkeleton } from '../components/Skeletons';
import { safeFetchJson } from '../lib/api';
import {
  fetchPlaceDetails,
  fetchPlacesAutocomplete,
  getInstantLocalPlaceSuggestions,
  type PlaceSuggestion,
} from '../lib/transitApi';
import type { DoorToDoorPlan } from '../types/doorToDoor';

export const MyTrips: React.FC = () => {
  const {
    lang,
    t,
    user,
    savedTripsList,
    recentTripsList,
    removeRecentTrip,
    addSavedTripToList,
    removeSavedTripFromList,
    savedRoutes,
    saveRoute,
    removeSavedRoute,
    stationsLoading,
    navigate,
    goBack,
    canGoBack,
    userLocation,
    nearestStation,
    nearestStreet,
    manualOriginText,
    liveReports,
    resolveReport,
    setLatestTripResult,
    setActiveDoorToDoorPlan,
    setPrefillPlanQuery,
    showToast,
  } = useApp();

  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [useLiveGpsOrigin, setUseLiveGpsOrigin] = useState(true);
  const [originQuery, setOriginQuery] = useState('');
  const [originCoords, setOriginCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [originSuggestions, setOriginSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loadingOriginSug, setLoadingOriginSug] = useState(false);

  const [destQuery, setDestQuery] = useState('');
  const [destCoords, setDestCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loadingDestSug, setLoadingDestSug] = useState(false);

  const [runningId, setRunningId] = useState<string | null>(null);

  // Instant 0ms Pune Gazetteer + debounced Google Places API (New) for custom Start Location
  useEffect(() => {
    if (!adding || useLiveGpsOrigin) {
      setOriginSuggestions([]);
      return;
    }
    const q = originQuery.trim();
    if (q.length < 2) {
      setOriginSuggestions([]);
      return;
    }
    let active = true;
    const instant = getInstantLocalPlaceSuggestions(q).slice(0, 5);
    if (instant.length > 0) {
      setOriginSuggestions(instant);
    }
    const timer = window.setTimeout(async () => {
      setLoadingOriginSug(true);
      try {
        const res = await fetchPlacesAutocomplete(q, userLocation, (partial) => {
          if (active) setOriginSuggestions(partial.slice(0, 6));
        });
        if (active) setOriginSuggestions((res.suggestions || []).slice(0, 6));
      } catch {
        if (active && instant.length === 0) setOriginSuggestions([]);
      } finally {
        if (active) setLoadingOriginSug(false);
      }
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [adding, useLiveGpsOrigin, originQuery, userLocation]);

  // Instant 0ms Pune Gazetteer + debounced Google Places API (New) for End Location / Destination
  useEffect(() => {
    if (!adding) {
      setDestSuggestions([]);
      return;
    }
    const q = destQuery.trim();
    if (q.length < 2) {
      setDestSuggestions([]);
      return;
    }
    let active = true;
    const instant = getInstantLocalPlaceSuggestions(q).slice(0, 5);
    if (instant.length > 0) {
      setDestSuggestions(instant);
    }
    const timer = window.setTimeout(async () => {
      setLoadingDestSug(true);
      try {
        const res = await fetchPlacesAutocomplete(q, userLocation, (partial) => {
          if (active) setDestSuggestions(partial.slice(0, 6));
        });
        if (active) setDestSuggestions((res.suggestions || []).slice(0, 6));
      } catch {
        if (active && instant.length === 0) setDestSuggestions([]);
      } finally {
        if (active) setLoadingDestSug(false);
      }
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [adding, destQuery, userLocation]);

  const mergedTrips = React.useMemo<Array<(typeof savedTripsList)[number]>>(() => {
    const localKeys = new Set(
      savedTripsList.map(
        (tr) => `${(tr.originName || '').toLowerCase()}::${tr.query.toLowerCase()}`
      )
    );
    const cloudOnly: Array<(typeof savedTripsList)[number]> = savedRoutes
      .filter(
        (sr) =>
          !localKeys.has(
            `${(manualOriginText || nearestStreet || 'Saved Route').toLowerCase()}::${sr.query.toLowerCase()}`
          )
      )
      .map((sr) => ({
        id: sr.id,
        label: sr.label,
        query: sr.query,
        originStationId: sr.originStationId || '',
        originName: manualOriginText || nearestStreet || 'Live GPS',
        useLiveGpsOrigin: true,
        destinationStationId: sr.destinationStationId || '',
        destinationName: sr.label || sr.query,
        recommendedExit: 'Auto exit',
        savedAtMs: sr.createdAtMs,
      }));
    return [...cloudOnly, ...savedTripsList];
  }, [manualOriginText, nearestStreet, savedRoutes, savedTripsList]);

  // Recent planned trips shown at the top of My Trips (from Home "All Trips"),
  // unless that exact trip is already in the saved list.
  const recentTrips = React.useMemo<Array<{ trip: LastPlannedTrip; savedTrip: SavedDailyTrip }>>(
    () =>
      recentTripsList
        .filter((rt) => {
          const destKey = rt.destinationName.trim().toLowerCase();
          const originKey = rt.originName.trim().toLowerCase();
          const queryKey = rt.query.trim().toLowerCase();
          const alreadySaved = mergedTrips.some((tr) => {
            const trQuery = (tr.query || '').trim().toLowerCase();
            const trDest = (tr.destinationName || tr.query || '').trim().toLowerCase();
            const trOrigin = (tr.originName || '').trim().toLowerCase();
            return trQuery === queryKey || (trDest === destKey && trOrigin === originKey);
          });
          return !alreadySaved;
        })
        .map((rt) => ({
          trip: rt,
          savedTrip: {
            id: `recent-${rt.plannedAtMs}`,
            label: rt.destinationName,
            query: rt.query,
            originStationId: '',
            originName: rt.originName,
            useLiveGpsOrigin: true,
            destinationStationId: rt.destinationStationId || '',
            destinationName: rt.destinationName,
            recommendedExit:
              lang === 'mr' ? 'अचूक गेट' : lang === 'hi' ? 'सटीक गेट' : 'Auto exit',
            savedAtMs: rt.plannedAtMs,
          },
        })),
    [recentTripsList, mergedTrips, lang]
  );

  const handleSelectOriginSuggestion = async (s: PlaceSuggestion) => {
    setOriginQuery(s.mainText || s.fullText);
    setOriginSuggestions([]);
    try {
      const details = await fetchPlaceDetails(s.placeId, s.fullText);
      if (details) {
        setOriginCoords({ lat: details.lat, lng: details.lng });
        setOriginQuery(details.name || s.mainText);
      }
    } catch {
      // keep text
    }
  };

  const handleSelectDestSuggestion = async (s: PlaceSuggestion) => {
    setDestQuery(s.mainText || s.fullText);
    setDestSuggestions([]);
    try {
      const details = await fetchPlaceDetails(s.placeId, s.fullText);
      if (details) {
        setDestCoords({ lat: details.lat, lng: details.lng });
        setDestQuery(details.name || s.mainText);
      }
    } catch {
      // keep text
    }
  };

  const handleGoTrip = async (trip: (typeof savedTripsList)[number]) => {
    setRunningId(trip.id || trip.query);
    try {
      const useGps = trip.useLiveGpsOrigin !== false && !trip.originCoords;
      const effectiveCoords = useGps
        ? userLocation
          ? { lat: userLocation.lat, lng: userLocation.lng }
          : null
        : trip.originCoords ?? (userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null);
      const effectiveOriginText = useGps
        ? manualOriginText || nearestStreet || trip.originName
        : trip.originName;

      const { ok, data } = await safeFetchJson<{
        plan?: unknown;
        replyText?: string;
        structuredPlan?: DoorToDoorPlan | null;
      }>('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trip.query,
          lang,
          userCoords: effectiveCoords,
          originText: effectiveOriginText,
          activeAlerts: liveReports,
        }),
      });
      if (ok && data.plan) {
        setActiveDoorToDoorPlan(data.structuredPlan ?? null);
        setLatestTripResult({
          query: trip.query,
          replyText: data.replyText || '',
          plan: data.plan as never,
          structuredPlan: data.structuredPlan ?? null,
          updatedAtMs: Date.now(),
        });
        navigate('/plan/result');
        return;
      }
    } catch {
      // fallback
    } finally {
      setRunningId(null);
    }
    setPrefillPlanQuery(trip.query);
    navigate('/plan');
  };

  const handleSaveRecentTrip = (recent: LastPlannedTrip, savedTrip: SavedDailyTrip) => {
    addSavedTripToList({
      ...savedTrip,
      id: `trip-${Date.now()}`,
      savedAtMs: Date.now(),
    });
    if (user && user.emailVerified) {
      void saveRoute({
        label: savedTrip.label || savedTrip.destinationName,
        query: savedTrip.query,
        originStationId: savedTrip.originStationId || undefined,
        destinationStationId: savedTrip.destinationStationId || undefined,
      }).catch(() => {});
    }
    removeRecentTrip(recent);
    showToast(t.savedDailyTripLabel);
  };

  const handleCreateTrip = (e: React.FormEvent) => {
    e.preventDefault();
    if (destQuery.trim().length < 2) return;
    if (!useLiveGpsOrigin && originQuery.trim().length < 2) {
      showToast(
        lang === 'mr'
          ? 'सुरुवातीचे ठिकाण निवडा किंवा लाइव्ह GPS वापरा'
          : lang === 'hi'
            ? 'शुरुआती स्थान चुनें या लाइव GPS उपयोग करें'
            : 'Choose a start location or tap Use Live GPS'
      );
      return;
    }

    const cleanDest = destQuery.trim();
    const cleanLabel = label.trim() || cleanDest;
    const cleanOrigin = useLiveGpsOrigin
      ? manualOriginText || nearestStreet || nearestStation?.name[lang] || 'Live GPS'
      : originQuery.trim();

    addSavedTripToList({
      id: `trip-${Date.now()}`,
      label: cleanLabel,
      query: cleanDest,
      originStationId: nearestStation?.id || '',
      originName: cleanOrigin,
      originCoords: useLiveGpsOrigin ? undefined : (originCoords ?? undefined),
      useLiveGpsOrigin,
      destinationStationId: '',
      destinationName: cleanDest,
      destinationCoords: destCoords ?? undefined,
      recommendedExit:
        lang === 'mr' ? 'अचूक गेट' : lang === 'hi' ? 'सटीक गेट' : 'Auto exit',
      savedAtMs: Date.now(),
    });
    if (user && user.emailVerified) {
      void saveRoute({
        label: cleanLabel,
        query: cleanDest,
        originStationId: nearestStation?.id || '',
        destinationStationId: '',
      }).catch(() => {});
    }
    setLabel('');
    setOriginQuery('');
    setOriginCoords(null);
    setDestQuery('');
    setDestCoords(null);
    setUseLiveGpsOrigin(true);
    setAdding(false);
    showToast(t.savedDailyTripLabel);
  };

  const handleAutosYes = () => {
    const activeNoAuto =
      liveReports.find(
        (r) =>
          r.problemType === 'NO_AUTOS' &&
          (!nearestStation || r.stationId === nearestStation.id)
      ) || liveReports.find((r) => r.problemType === 'NO_AUTOS');
    if (activeNoAuto) {
      void resolveReport(activeNoAuto);
    }
    showToast(t.autosAvailableToast);
  };

  const liveGpsLabel =
    manualOriginText ||
    nearestStreet ||
    nearestStation?.name[lang] ||
    (lang === 'mr' ? 'तुमचे लाइव्ह GPS' : lang === 'hi' ? 'आपका लाइव GPS' : 'Current Live GPS');

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Elevated Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 lg:px-8 lg:py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack('/')}
              aria-label={t.backBtnLabel}
              className="gt-icon-btn shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] lg:text-[24px] font-extrabold text-[var(--ink)] leading-tight truncate">
              {t.navMyTrips}
            </h1>
            <p className="text-xs font-semibold text-[var(--muted)] truncate">
              {lang === 'mr'
                ? 'सुरुवात ते गंतव्य · एका टॅपवर मार्ग'
                : lang === 'hi'
                  ? 'शुरुआत से मंजिल · 1-टैप रूट'
                  : 'Start to End · 1-tap door-to-door route'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="min-h-[44px] px-4 rounded-[14px] bg-[var(--pink-soft)] text-[var(--pink-active)] border border-[var(--pink-border-soft)] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[var(--shadow-hard-small)] shrink-0 active:scale-95 transition-transform"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'mr' ? 'नवीन ट्रिप' : lang === 'hi' ? 'नई ट्रिप' : 'Add Trip'}</span>
        </button>
      </header>

      {/* Scrollable Trips List */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3 flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:content-start lg:gap-3 lg:px-8 lg:py-6 lg:max-w-[1180px] lg:mx-auto lg:w-full">
        {recentTrips.map(({ trip: recent, savedTrip }) => (
          <div
            key={`${recent.plannedAtMs}-${recent.query}`}
            className="gt-card px-3.5 py-3 flex flex-col gap-2.5 shrink-0 lg:col-span-2 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--violet-soft)] flex items-center justify-center shrink-0">
                <Route className="w-5 h-5 text-[var(--violet)]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--violet)] truncate">
                    {t.lastPlannedTripLabel}
                  </span>
                </div>
                <div className="text-sm font-extrabold text-[var(--ink)] truncate">
                  {savedTrip.originName} → {savedTrip.destinationName}
                </div>
                {(recent.estimatedMinutes || recent.estimatedFareInr) ? (
                  <div className="text-xs font-bold text-[var(--green)] truncate gt-num">
                    {[
                      recent.estimatedMinutes
                        ? `~${recent.estimatedMinutes} ${t.metroMinutesUnit}`
                        : null,
                      recent.estimatedFareInr ? `₹${recent.estimatedFareInr}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 self-end lg:self-auto">
              <button
                type="button"
                onClick={() => removeRecentTrip(recent)}
                aria-label={
                  lang === 'mr'
                    ? 'अलीकडील प्रवास हटवा'
                    : lang === 'hi'
                      ? 'हाल की यात्रा हटाएं'
                      : 'Delete recent trip'
                }
                className="w-10 h-10 rounded-[12px] bg-[var(--track)] text-[var(--muted)] flex items-center justify-center hover:text-[var(--red)]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleSaveRecentTrip(recent, savedTrip)}
                className="min-h-[42px] px-3 rounded-[12px] bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] text-xs font-extrabold inline-flex items-center gap-1 shadow-[var(--shadow-hard-small)] active:scale-95 transition-transform"
              >
                <Bookmark className="w-3.5 h-3.5 text-[var(--violet)]" />
                <span>{lang === 'mr' ? 'सेव्ह करा' : lang === 'hi' ? 'सेव करें' : 'Save'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleGoTrip(savedTrip)}
                disabled={runningId === savedTrip.id}
                className="min-h-[42px] px-3.5 rounded-[12px] bg-[var(--violet-soft)] text-[var(--violet)] border border-[var(--violet-border-soft)] text-xs font-extrabold inline-flex items-center gap-1 shadow-[var(--shadow-hard-small)] active:scale-95 transition-transform"
              >
                {runningId === savedTrip.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <>
                    <span>{lang === 'mr' ? 'सुरू' : lang === 'hi' ? 'चलें' : 'Go'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        ))}
        {stationsLoading && mergedTrips.length === 0 && recentTrips.length === 0 ? (
          <ListCardSkeleton count={3} />
        ) : mergedTrips.length === 0 && recentTrips.length === 0 ? (
          <div className="gt-card p-6 lg:p-10 flex flex-col items-center justify-center text-center gap-3 my-auto lg:col-span-2 lg:max-w-[620px] lg:mx-auto lg:w-full">
            <div className="w-12 h-12 rounded-[16px] bg-[var(--pink-soft)] flex items-center justify-center">
              <Route className="w-6 h-6 text-[var(--pink)]" />
            </div>
            <div className="text-base font-extrabold text-[var(--ink)]">
              {lang === 'mr'
                ? 'अद्याप कोणतीही ट्रिप सेव्ह नाही'
                : lang === 'hi'
                  ? 'अभी कोई सेव ट्रिप नहीं है'
                  : 'No saved trips yet'}
            </div>
            <p className="text-xs font-semibold text-[var(--muted)] max-w-[270px]">
              {lang === 'mr'
                ? 'तुमचा रोजचा ऑफिस किंवा कॉलेज मार्ग (सुरुवात आणि शेवट) सेव्ह करा आणि एका टॅपवर मेट्रो + बस मार्ग मिळवा.'
                : lang === 'hi'
                  ? 'अपना रोज़ का ऑफिस या कॉलेज रूट (शुरुआत और मंजिल) सेव करें और 1-टैप में पूरा रास्ता पाएं।'
                  : 'Save your daily Start and End locations across Pune for instant one-tap Metro, Bus & Auto routing.'}
            </p>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="gt-btn gt-btn-pink px-6 text-xs"
            >
              <Plus className="w-4 h-4" />
              <span>
                {lang === 'mr' ? 'पहिली ट्रिप जोडा' : lang === 'hi' ? 'पहली ट्रिप जोड़ें' : 'Add Saved Trip'}
              </span>
            </button>
          </div>
        ) : (
          mergedTrips.map((trip) => {
            const isRunning = runningId === (trip.id || trip.query);
            return (
              <div
                key={trip.id || `${trip.originName}-${trip.query}`}
                className="gt-card px-3.5 py-3 flex items-center justify-between gap-2.5 shrink-0"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--pink-soft)] flex items-center justify-center shrink-0">
                    <TrainFront className="w-5 h-5 text-[var(--pink)]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)] truncate">
                        {trip.label || t.myTripTitle}
                      </span>
                      {trip.useLiveGpsOrigin && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] text-[9px] font-extrabold shrink-0">
                          GPS
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-extrabold text-[var(--ink)] truncate">
                      {trip.originName} → {trip.destinationName || trip.query}
                    </div>
                    <div className="text-xs font-bold text-[var(--green)] truncate gt-num">
                      {trip.recommendedExit}
                      {trip.busHint ? ` · ${trip.busHint}` : ''}
                      {trip.autoFareInr ? ` · Auto ~₹${trip.autoFareInr}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (trip.id) {
                        removeSavedTripFromList(trip.id);
                        if (
                          user &&
                          user.emailVerified &&
                          savedRoutes.some((sr) => sr.id === trip.id)
                        ) {
                          void removeSavedRoute(trip.id).catch(() => {});
                        }
                      }
                    }}
                    aria-label="Remove saved trip"
                    className="w-10 h-10 rounded-[12px] bg-[var(--track)] text-[var(--muted)] flex items-center justify-center hover:text-[var(--red)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGoTrip(trip)}
                    disabled={isRunning}
                    className="min-h-[42px] px-3.5 rounded-[12px] bg-[var(--pink-soft)] text-[var(--pink-active)] border border-[var(--pink-border-soft)] text-xs font-extrabold inline-flex items-center gap-1 shadow-[var(--shadow-hard-small)] active:scale-95 transition-transform"
                  >
                    {isRunning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        <span>{lang === 'mr' ? 'सुरू' : lang === 'hi' ? 'चलें' : 'Go'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Quick Station Check */}
      <footer className="shrink-0 px-4 py-2.5 lg:px-8 lg:py-3.5 bg-[var(--white)] border-t border-[var(--line)]">
        <div className="text-xs font-extrabold text-[var(--ink)] mb-2">
          {t.autosHereQuestion}
        </div>
        <div className="grid grid-cols-2 gap-2.5 lg:max-w-[520px]">
          <button
            type="button"
            onClick={handleAutosYes}
            className="gt-btn gt-btn-green !min-h-[44px] text-xs font-extrabold"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{t.yesLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/report')}
            className="min-h-[44px] rounded-[14px] bg-[var(--orange-soft)] text-[var(--orange-ink)] border border-[var(--orange)]/30 text-xs font-extrabold truncate px-3 active:scale-95 transition-transform"
          >
            {t.noLabel} · {t.reportTitle}
          </button>
        </div>
      </footer>

      {/* Add Trip Modal with Start + End Autocomplete */}
      {adding && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add saved trip"
          className="fixed inset-0 z-50 bg-[var(--ink)]/65 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateTrip}
            className="gt-card bg-[var(--white)] w-full max-w-[390px] lg:max-w-[540px] max-h-[86dvh] overflow-y-auto p-5 lg:p-6 flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[var(--ink)]">
                  {lang === 'mr'
                    ? 'रोजची ट्रिप सेव्ह करा'
                    : lang === 'hi'
                      ? 'रोज़ की ट्रिप सेव करें'
                      : 'Save Daily Trip'}
                </h2>
                <p className="text-[11px] font-semibold text-[var(--muted)]">
                  {lang === 'mr'
                    ? 'सुरुवात आणि शेवटचे ठिकाण निवडा'
                    : lang === 'hi'
                      ? 'शुरुआत और मंजिल का स्थान चुनें'
                      : 'Pick custom Start & End points anywhere in Pune'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdding(false)}
                aria-label="Close modal"
                className="gt-icon-btn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Trip Label */}
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                {lang === 'mr' ? 'ट्रिपचे नाव' : lang === 'hi' ? 'ट्रिप का नाम' : 'Trip Name'}
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={
                  lang === 'mr'
                    ? 'उदा. ऑफिस, कॉलेज, घर'
                    : lang === 'hi'
                      ? 'उदा. ऑफिस, कॉलेज, घर'
                      : 'e.g. Office, College, Home'
                }
                className="gt-input text-xs"
              />
            </div>

            {/* Start Location */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)] inline-flex items-center gap-1">
                  <Navigation className="w-3 h-3 text-[var(--blue)]" />
                  <span>
                    {lang === 'mr'
                      ? 'सुरुवातीचे ठिकाण'
                      : lang === 'hi'
                        ? 'शुरुआती स्थान'
                        : 'Start Location'}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setUseLiveGpsOrigin((v) => !v);
                    setOriginSuggestions([]);
                  }}
                  className={`min-h-[28px] px-2.5 rounded-full text-[10px] font-extrabold border transition-colors ${
                    useLiveGpsOrigin
                      ? 'bg-[var(--blue)] text-[var(--white)] border-[var(--blue)]'
                      : 'bg-[var(--cream)] text-[var(--ink)] border-[var(--line)]'
                  }`}
                >
                  {lang === 'mr'
                    ? useLiveGpsOrigin
                      ? 'लाइव्ह GPS चालू'
                      : 'लाइव्ह GPS वापरा'
                    : lang === 'hi'
                      ? useLiveGpsOrigin
                        ? 'लाइव GPS चालू'
                        : 'लाइव GPS उपयोग करें'
                      : useLiveGpsOrigin
                        ? 'Using Live GPS'
                        : 'Use Live GPS'}
                </button>
              </div>

              {useLiveGpsOrigin ? (
                <div className="rounded-[12px] bg-[var(--blue-soft)] border border-[var(--blue)]/30 px-3 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                      {liveGpsLabel}
                    </div>
                    <div className="text-[10px] font-semibold text-[var(--blue)]">
                      {lang === 'mr'
                        ? 'प्रत्येक वेळी सध्याच्या GPS नुसार मार्ग तयार होईल'
                        : lang === 'hi'
                          ? 'हर बार आपकी लाइव लोकेशन से रूट बनेगा'
                          : 'Automatically starts from your live GPS when tapped'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUseLiveGpsOrigin(false)}
                    className="text-[11px] font-extrabold text-[var(--blue)] underline shrink-0"
                  >
                    {lang === 'mr' ? 'बदला' : lang === 'hi' ? 'बदलें' : 'Change'}
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <input
                    type="text"
                    value={originQuery}
                    onChange={(e) => {
                      setOriginQuery(e.target.value);
                      setOriginCoords(null);
                    }}
                    placeholder={
                      lang === 'mr'
                        ? 'पुण्यातील सुरुवातीचे ठिकाण शोधा (उदा. कर्वे नगर)'
                        : lang === 'hi'
                          ? 'पुणे में शुरुआती जगह खोजें (उदा. कर्वे नगर)'
                          : 'Search any start place in Pune (e.g. Karve Nagar)'
                    }
                    className="gt-input text-xs w-full"
                  />
                  {loadingOriginSug && (
                    <div className="text-[10px] font-semibold text-[var(--muted)] mt-1">
                      {lang === 'mr' ? 'शोधत आहे…' : lang === 'hi' ? 'खोज रहे हैं…' : 'Searching Pune places…'}
                    </div>
                  )}
                  {originSuggestions.length > 0 && (
                    <div className="mt-1 rounded-[12px] border border-[var(--line)] bg-[var(--white)] shadow-[var(--shadow-sm)] divide-y divide-[var(--line)] overflow-hidden">
                      {originSuggestions.map((s) => (
                        <button
                          key={s.placeId}
                          type="button"
                          onClick={() => void handleSelectOriginSuggestion(s)}
                          className="w-full px-3 py-2 text-left hover:bg-[var(--cream)] flex items-start gap-2"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[var(--blue)] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                              {s.mainText}
                            </div>
                            <div className="text-[10px] text-[var(--muted)] truncate">
                              {s.secondaryText || s.fullText}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* End Location */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)] inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[var(--pink)]" />
                <span>
                  {lang === 'mr'
                    ? 'शेवटचे ठिकाण (गंतव्य)'
                    : lang === 'hi'
                      ? 'मंजिल (कहाँ जाना है)'
                      : 'End Location (Destination)'}
                </span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={destQuery}
                  onChange={(e) => {
                    setDestQuery(e.target.value);
                    setDestCoords(null);
                  }}
                  placeholder={t.whereToGoPlaceholder}
                  required
                  className="gt-input text-xs w-full"
                />
                {loadingDestSug && (
                  <div className="text-[10px] font-semibold text-[var(--muted)] mt-1">
                    {lang === 'mr' ? 'शोधत आहे…' : lang === 'hi' ? 'खोज रहे हैं…' : 'Searching Pune places…'}
                  </div>
                )}
                {destSuggestions.length > 0 && (
                  <div className="mt-1 rounded-[12px] border border-[var(--line)] bg-[var(--white)] shadow-[var(--shadow-sm)] divide-y divide-[var(--line)] overflow-hidden">
                    {destSuggestions.map((s) => (
                      <button
                        key={s.placeId}
                        type="button"
                        onClick={() => void handleSelectDestSuggestion(s)}
                        className="w-full px-3 py-2 text-left hover:bg-[var(--cream)] flex items-start gap-2"
                      >
                        <MapPin className="w-3.5 h-3.5 text-[var(--pink)] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                            {s.mainText}
                          </div>
                          <div className="text-[10px] text-[var(--muted)] truncate">
                            {s.secondaryText || s.fullText}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <button type="submit" className="gt-btn gt-btn-pink w-full text-xs mt-1">
              {t.saveRouteBtn}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
