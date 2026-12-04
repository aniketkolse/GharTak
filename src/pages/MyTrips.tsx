import React, { useState } from 'react';
import {
  ArrowRight,
  Plus,
  Trash2,
  CheckCircle2,
  TrainFront,
  X,
  Route,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { safeFetchJson } from '../lib/api';
import type { DoorToDoorPlan } from '../types/doorToDoor';

export const MyTrips: React.FC = () => {
  const {
    lang,
    t,
    user,
    savedTripsList,
    addSavedTripToList,
    removeSavedTripFromList,
    savedRoutes,
    saveRoute,
    removeSavedRoute,
    navigate,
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
  const [query, setQuery] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);

  const mergedTrips = React.useMemo<Array<(typeof savedTripsList)[number]>>(() => {
    const localQueries = new Set(savedTripsList.map((tr) => tr.query.toLowerCase()));
    const cloudOnly: Array<(typeof savedTripsList)[number]> = savedRoutes
      .filter((sr) => !localQueries.has(sr.query.toLowerCase()))
      .map((sr) => ({
        id: sr.id,
        label: sr.label,
        query: sr.query,
        originStationId: sr.originStationId || '',
        originName: manualOriginText || nearestStreet || 'Saved Route',
        destinationStationId: sr.destinationStationId || '',
        destinationName: sr.label || sr.query,
        recommendedExit: 'Exit 1',
        savedAtMs: sr.createdAtMs,
      }));
    return [...cloudOnly, ...savedTripsList];
  }, [manualOriginText, nearestStreet, savedRoutes, savedTripsList]);

  const handleGoTrip = async (trip: (typeof savedTripsList)[number]) => {
    setRunningId(trip.id || trip.query);
    try {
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
          userCoords: userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null,
          originText: manualOriginText || nearestStreet || trip.originName,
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

  const handleCreateTrip = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    const cleanLabel = label.trim() || query.trim();
    const cleanQuery = query.trim();
    const originLabel = manualOriginText || nearestStreet || nearestStation?.name[lang] || 'Live GPS';
    addSavedTripToList({
      id: `trip-${Date.now()}`,
      label: cleanLabel,
      query: cleanQuery,
      originStationId: nearestStation?.id || '',
      originName: originLabel,
      destinationStationId: '',
      destinationName: cleanQuery,
      recommendedExit: 'Auto exit',
      savedAtMs: Date.now(),
    });
    if (user && user.emailVerified) {
      void saveRoute({
        label: cleanLabel,
        query: cleanQuery,
        originStationId: nearestStation?.id || '',
        destinationStationId: '',
      }).catch(() => {});
    }
    setLabel('');
    setQuery('');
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

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Elevated Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[20px] font-extrabold text-[var(--ink)] leading-tight truncate">
            {t.navMyTrips}
          </h1>
          <p className="text-xs font-semibold text-[var(--muted)] truncate">
            {t.savedRoutesHeading} · 1-tap start
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="min-h-[42px] px-4 rounded-[14px] bg-[var(--pink)] text-[var(--white)] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[var(--shadow-hard-pink)] shrink-0 active:scale-95 transition-transform"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'mr' ? 'जोडा' : lang === 'hi' ? 'जोड़ें' : 'Add'}</span>
        </button>
      </header>

      {/* Scrollable Trips List */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3 flex flex-col gap-2.5">
        {mergedTrips.length === 0 ? (
          <div className="gt-card p-6 flex flex-col items-center justify-center text-center gap-3 my-auto">
            <div className="w-12 h-12 rounded-[16px] bg-[var(--pink-soft)] flex items-center justify-center">
              <Route className="w-6 h-6 text-[var(--pink)]" />
            </div>
            <div className="text-base font-extrabold text-[var(--ink)]">No saved trips yet</div>
            <p className="text-xs font-semibold text-[var(--muted)] max-w-[260px]">
              Save your daily office or college route for one-tap door-to-door guidance.
            </p>
            <button
              type="button"
              onClick={() => navigate('/plan')}
              className="gt-btn gt-btn-pink px-6 text-xs"
            >
              {t.planSubmitBtn}
            </button>
          </div>
        ) : (
          mergedTrips.slice(0, 4).map((trip) => {
            const isRunning = runningId === (trip.id || trip.query);
            return (
              <div
                key={trip.id || trip.query}
                className="gt-card px-3.5 py-3 flex items-center justify-between gap-2.5 shrink-0"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--pink-soft)] flex items-center justify-center shrink-0">
                    <TrainFront className="w-5 h-5 text-[var(--pink)]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
                      {trip.label || t.myTripTitle}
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
                    className="min-h-[40px] px-3.5 rounded-[12px] bg-[var(--pink)] text-[var(--white)] text-xs font-extrabold inline-flex items-center gap-1 shadow-[var(--shadow-hard-pink)] active:scale-95 transition-transform"
                  >
                    <span>{isRunning ? '…' : 'Go'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Quick Station Check */}
      <footer className="shrink-0 px-4 py-2.5 bg-[var(--white)] border-t border-[var(--line)]">
        <div className="text-xs font-extrabold text-[var(--ink)] mb-2">
          {t.autosHereQuestion}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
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

      {/* Add Trip Modal */}
      {adding && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add saved trip"
          className="fixed inset-0 z-50 bg-[var(--ink)]/65 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateTrip}
            className="gt-card bg-[var(--white)] w-full max-w-[360px] p-5 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[var(--ink)]">Save Daily Trip</h2>
              <button
                type="button"
                onClick={() => setAdding(false)}
                aria-label="Close modal"
                className="gt-icon-btn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={lang === 'mr' ? 'नाव (उदा. ऑफिस)' : lang === 'hi' ? 'नाम (उदा. ऑफिस)' : 'Label (e.g. Office)'}
              className="gt-input text-xs"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.whereToGoPlaceholder}
              required
              className="gt-input text-xs"
            />
            <button type="submit" className="gt-btn gt-btn-pink w-full text-xs">
              {t.saveRouteBtn}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
