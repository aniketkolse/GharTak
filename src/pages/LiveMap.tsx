import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Mic,
  LocateFixed,
  CarFront,
  Hand,
  Check,
  X,
  Layers,
  MapPin,
  ArrowLeft,
  Bus,
  TrainFront,
  Clock,
  Navigation,
  ScanLine,
} from 'lucide-react';
import { useApp, type LiveTrainVehicleItem } from '../context/AppContext';
import { TransitMap, type MapAlertPin } from '../features/map/TransitMap';
import { safeFetchJson } from '../lib/api';
import {
  fetchPlaceDetails,
  fetchPlacesAutocomplete,
  fetchPmpmlStopsInBounds,
  getInstantLocalPlaceSuggestions,
  type MapLinePayload,
  type PlaceSuggestion,
  type PmpmlMapStop,
} from '../lib/transitApi';
import { formatDistance } from '../lib/distance';
import { ActiveTripDrawer } from '../components/ActiveTripDrawer';

export const LiveMap: React.FC = () => {
  const {
    lang,
    t,
    stations,
    selectedStationId,
    setSelectedStationId,
    liveReports,
    confirmReport,
    resolveReport,
    userLocation,
    manualOriginCoords,
    geoStatus,
    requestLocation,
    activeDoorToDoorPlan,
    latestTripResult,
    isTripNavigating,
    endActiveTrip,
    setPrefillPlanQuery,
    liveTrains,
    livePmpmlBuses,
    livePmpmlSource,
    busClockOffsetMs,
    selectedLiveBus,
    selectedBusRoute,
    refreshLiveBuses,
    selectBusForRouteTrace,
    mapsQuotaExceeded,
    setMapFilter,
    focusedStreetPoint,
    setFocusedStreetPoint,
    mapTypeId,
    setMapTypeId,
    openMetroAiSession,
    navigate,
    goBack,
    canGoBack,
    showToast,
  } = useApp();

  const [lines, setLines] = useState<MapLinePayload[]>([]);
  const [searchText, setSearchText] = useState('');
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedTrain, setSelectedTrain] = useState<LiveTrainVehicleItem | null>(null);
  const [stationSheetOpen, setStationSheetOpen] = useState(false);
  const [placeSheetOpen, setPlaceSheetOpen] = useState(false);
  const [stationFocusNonce, setStationFocusNonce] = useState(0);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [zoomedBusStops, setZoomedBusStops] = useState<PmpmlMapStop[]>([]);
  const [selectedBusStop, setSelectedBusStop] = useState<PmpmlMapStop | null>(null);
  const lastStopsViewportKeyRef = React.useRef<string>('');
  const stopsReqSeqRef = React.useRef<number>(0);

  // Live-sync selected train and bus by ID so bottom card updates smoothly without ever blinking or closing
  const liveSelectedTrain = useMemo(() => {
    if (!selectedTrain) return null;
    return liveTrains.find((tr) => tr.id === selectedTrain.id) ?? selectedTrain;
  }, [liveTrains, selectedTrain]);

  const liveSelectedBus = useMemo(() => {
    if (!selectedLiveBus) return null;
    return livePmpmlBuses.find((b) => b.id === selectedLiveBus.id) ?? selectedLiveBus;
  }, [livePmpmlBuses, selectedLiveBus]);

  const [freshnessNowMs, setFreshnessNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!liveSelectedBus || liveSelectedBus.source !== 'reclaim_live') return;
    setFreshnessNowMs(Date.now());
    const id = window.setInterval(() => {
      setFreshnessNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [liveSelectedBus?.id, liveSelectedBus?.source, liveSelectedBus?.fixEpochSec]);

  const busFreshnessBadge = useMemo(() => {
    if (!liveSelectedBus) return null;
    if (liveSelectedBus.source !== 'reclaim_live') {
      return {
        label: t.busScheduleEstimate,
        tone: 'schedule' as const,
      };
    }
    const serverApproxSec = (freshnessNowMs + busClockOffsetMs) / 1000;
    const ageSec =
      typeof liveSelectedBus.fixEpochSec === 'number' && Number.isFinite(liveSelectedBus.fixEpochSec)
        ? Math.max(0, Math.round(serverApproxSec - liveSelectedBus.fixEpochSec))
        : null;
    if (ageSec === null || ageSec <= 5) {
      return {
        label: t.busLiveSynced,
        tone: 'synced' as const,
      };
    }
    if (ageSec <= 25) {
      return {
        label: t.busLiveSecondsAgo.replace('{s}', String(ageSec)),
        tone: 'fresh' as const,
      };
    }
    return {
      label: t.busDelayedSecondsAgo.replace('{s}', String(ageSec)),
      tone: 'delayed' as const,
    };
  }, [liveSelectedBus, freshnessNowMs, busClockOffsetMs, t]);

  // Enforce unified All-Pune mode on mount (no sub-filters)
  useEffect(() => {
    setMapFilter('all');
  }, [setMapFilter]);

  useEffect(() => {
    let active = true;
    safeFetchJson<{ lines?: MapLinePayload[] }>('/api/metro/map')
      .then((res) => {
        if (active && res.ok && Array.isArray(res.data.lines)) {
          setLines(res.data.lines);
        }
      })
      .catch(() => {
        // Fallback synthesized from stations context
      });
    return () => {
      active = false;
    };
  }, []);

  // Instant 0ms Pune Gazetteer + debounced Google Places API (New) Autocomplete
  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const instant = getInstantLocalPlaceSuggestions(q);
    if (instant.length > 0) {
      setSuggestions(instant);
    }
    const timer = window.setTimeout(async () => {
      try {
        const biasCoords = manualOriginCoords || userLocation;
        const res = await fetchPlacesAutocomplete(
          q,
          biasCoords ? { lat: biasCoords.lat, lng: biasCoords.lng } : null,
          (partial) => {
            if (active) setSuggestions(partial);
          }
        );
        if (active && Array.isArray(res.suggestions)) {
          setSuggestions(res.suggestions);
        }
      } catch {
        if (active && instant.length === 0) setSuggestions([]);
      }
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchText, manualOriginCoords?.lat, manualOriginCoords?.lng, userLocation?.lat, userLocation?.lng]);

  const fallbackLines: MapLinePayload[] = useMemo(() => {
    if (lines.length > 0) return lines;
    if (!stations.length) return [];
    const grouped: Record<'pink' | 'purple' | 'aqua', typeof stations> = {
      pink: [],
      purple: [],
      aqua: [],
    };
    for (const st of stations) {
      const lId = st.lineId === 'purple' ? 'purple' : st.lineId === 'aqua' ? 'aqua' : 'pink';
      grouped[lId].push(st);
    }
    const defs: Array<{
      id: 'pink' | 'purple' | 'aqua';
      name: { en: string; mr: string; hi: string };
      colorVar: string;
      operator: string;
    }> = [
      {
        id: 'purple',
        name: { en: t.mapPurpleLine, mr: t.mapPurpleLine, hi: t.mapPurpleLine },
        colorVar: '--violet',
        operator: 'Maha Metro',
      },
      {
        id: 'aqua',
        name: { en: t.mapAquaLine, mr: t.mapAquaLine, hi: t.mapAquaLine },
        colorVar: '--aqua-line',
        operator: 'Maha Metro',
      },
      {
        id: 'pink',
        name: { en: t.mapPinkLine, mr: t.mapPinkLine, hi: t.mapPinkLine },
        colorVar: '--pink',
        operator: 'Pune IT City Metro Rail',
      },
    ];
    return defs
      .filter((d) => grouped[d.id].length > 0)
      .map((d) => ({
        id: d.id,
        name: d.name,
        colorVar: d.colorVar,
        operator: d.operator,
        stations: grouped[d.id].map((s, idx) => ({
          id: s.id,
          code: s.code,
          sequence: idx + 1,
          lineId: d.id,
          name: s.name,
          status: s.status,
          redirectStationId: s.redirectStationId || null,
          lat: s.lat,
          lng: s.lng,
          facilitiesVerified: true,
        })),
      }));
  }, [lines, stations, t.mapAquaLine, t.mapPinkLine, t.mapPurpleLine]);

  const alertPins: MapAlertPin[] = useMemo(() => {
    const stationById: Record<string, (typeof stations)[number]> = {};
    for (const s of stations) stationById[s.id] = s;
    return liveReports
      .map((r): MapAlertPin | null => {
        const st = stationById[r.stationId];
        if (!st) return null;
        return {
          id: r.id,
          stationId: r.stationId,
          lat: st.lat,
          lng: st.lng,
          problemType: r.problemType,
          confirmations: r.confirmations,
          summary: r.summary,
        };
      })
      .filter((p): p is MapAlertPin => p !== null);
  }, [liveReports, stations]);

  const activeStation = stations.find((s) => s.id === selectedStationId) || null;
  const stationAlerts = activeStation ? liveReports.filter((r) => r.stationId === activeStation.id) : [];
  const topAlert = stationAlerts[0] || null;

  const handleSelectSuggestion = async (item: PlaceSuggestion) => {
    setShowSuggestions(false);
    setSearchText(item.mainText);
    setSearchingPlace(true);
    try {
      let lat = item.lat;
      let lng = item.lng;
      let label = item.mainText || item.fullText;
      if (typeof lat !== 'number' || typeof lng !== 'number') {
        const det = await fetchPlaceDetails(item.placeId, item.fullText);
        lat = det.lat;
        lng = det.lng;
        label = det.name || label;
      }
      if (typeof lat === 'number' && typeof lng === 'number') {
        void selectBusForRouteTrace(null);
        setSelectedTrain(null);
        setSelectedBusStop(null);
        setStationSheetOpen(false);
        setFocusedStreetPoint({ lat, lng, label });
        setPlaceSheetOpen(true);
      }
    } catch {
      setPrefillPlanQuery(item.fullText);
      navigate('/plan');
    } finally {
      setSearchingPlace(false);
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q || searchingPlace) return;
    setShowSuggestions(false);

    const matched = stations.find(
      (s) =>
        s.name.en.toLowerCase().includes(q.toLowerCase()) ||
        s.name.mr.includes(q) ||
        s.name.hi.includes(q)
    );
    if (matched) {
      setFocusedStreetPoint(null);
      setSelectedStationId(matched.id);
      setStationFocusNonce((n) => n + 1);
      setStationSheetOpen(true);
      return;
    }

    setSearchingPlace(true);
    try {
      const res = await safeFetchJson<{
        location?: { lat?: number; lng?: number; label?: string };
        nearestStation?: { id?: string; name?: string; distanceKm?: number };
      }>('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      if (
        res.ok &&
        res.data.location &&
        typeof res.data.location.lat === 'number' &&
        typeof res.data.location.lng === 'number'
      ) {
        const label = res.data.location.label || q;
        void selectBusForRouteTrace(null);
        setSelectedTrain(null);
        setSelectedBusStop(null);
        setStationSheetOpen(false);
        setFocusedStreetPoint({
          lat: res.data.location.lat,
          lng: res.data.location.lng,
          label,
        });
        setPlaceSheetOpen(true);
        if (res.data.nearestStation?.id) {
          setSelectedStationId(res.data.nearestStation.id);
        }
        showToast(
          res.data.nearestStation?.name
            ? `${label} · Near ${res.data.nearestStation.name} (${
                typeof res.data.nearestStation.distanceKm === 'number'
                  ? formatDistance(res.data.nearestStation.distanceKm, { lang })
                  : ''
              })`
            : label
        );
        return;
      }
    } catch {
      // Fall through to planner fallback
    } finally {
      setSearchingPlace(false);
    }

    setPrefillPlanQuery(q);
    navigate('/plan');
  };

  const getRemainingPct = (expiresAtMs: number) => {
    const remaining = Math.max(0, expiresAtMs - Date.now());
    return Math.min(100, Math.max(10, Math.round((remaining / (30 * 60 * 1000)) * 100)));
  };

  const getMinutesLeft = (expiresAtMs: number) => {
    return Math.max(1, Math.round((expiresAtMs - Date.now()) / 60000));
  };

  const showDetailCard = Boolean(
    liveSelectedBus ||
      liveSelectedTrain ||
      (stationSheetOpen && activeStation) ||
      (placeSheetOpen && focusedStreetPoint)
  );

  return (
    <div className="h-full min-h-0 flex flex-col justify-between overflow-hidden bg-[var(--cream)] relative">
      {/* Top Search Bar Only (Unified All-Pune Live Map View) */}
      <div
        className={`${
          isTripNavigating ? 'px-3 py-1.5' : 'px-3.5 py-2'
        } flex flex-col gap-1.5 shrink-0 relative z-30 bg-[var(--white)] border-b border-[var(--line)] lg:px-8 lg:py-3`}
      >
        <div className="relative flex items-center gap-2 lg:max-w-[760px] lg:mx-auto lg:w-full">
          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack('/')}
              aria-label={t.backBtnLabel}
              className={`gt-icon-btn shrink-0 ${isTripNavigating ? '!w-[38px] !h-[38px]' : '!w-[44px] !h-[44px]'}`}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <form
            onSubmit={(e) => void handleSearchSubmit(e)}
            className={`flex-1 min-w-0 flex items-center gap-2 px-3 ${
              isTripNavigating ? 'min-h-[38px]' : 'min-h-[44px]'
            } rounded-[16px] bg-[var(--cream)] border border-[var(--line)] focus-within:border-[var(--pink)]`}
          >
            <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
            <input
              type="search"
              value={searchText}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setSearchText(e.target.value);
                setShowSuggestions(true);
              }}
              placeholder={
                searchingPlace
                  ? t.planPlanning
                  : lang === 'mr'
                    ? 'पुण्यातील कोणतेही शहर, भाग, दुकान किंवा स्टेशन शोधा…'
                    : lang === 'hi'
                      ? 'पुणे का कोई भी शहर, इलाका, दुकान या स्टेशन खोजें…'
                      : 'Search any Pune area, town, shop, or station…'
              }
              aria-label="Search any location in Pune"
              className="w-full bg-transparent text-xs font-bold text-[var(--ink)] outline-none"
            />
            <button
              type="button"
              onClick={() => navigate('/guide')}
              aria-label={t.guideTitle}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[var(--white)] border border-[var(--line)] text-[var(--ink)] hover:bg-[var(--track)] shrink-0 transition-colors"
            >
              <ScanLine className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => openMetroAiSession({ autoMic: true, mode: 'plan' })}
              aria-label={t.metroAiBtn}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--pink)] bg-[var(--pink-soft)] shrink-0"
            >
              <Mic className="w-4 h-4" />
            </button>
          </form>

          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-13 z-40 rounded-[16px] bg-[var(--white)] border border-[var(--line)] shadow-[var(--shadow-md)] overflow-hidden max-h-[240px] overflow-y-auto">
              {suggestions.map((item) => (
                <button
                  key={item.placeId}
                  type="button"
                  onClick={() => void handleSelectSuggestion(item)}
                  className="w-full min-h-[44px] px-3 py-2 text-left flex items-start gap-2.5 hover:bg-[var(--pink-soft)] border-b border-[var(--track)] last:border-0"
                >
                  <MapPin className="w-4 h-4 text-[var(--pink)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                      {item.mainText}
                    </div>
                    {item.secondaryText && (
                      <div className="text-[11px] font-semibold text-[var(--muted)] truncate">
                        {item.secondaryText}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Active Door-to-Door or Focused Street Strip (hidden during live navigation drawer) */}
        {!isTripNavigating && activeDoorToDoorPlan && activeDoorToDoorPlan.status === 'ok' ? (
          <div className="rounded-[12px] bg-[var(--blue-soft)] border border-[var(--blue)]/30 px-3 py-1.5 flex items-center justify-between gap-2 lg:max-w-[760px] lg:mx-auto lg:w-full">
            <span className="text-xs font-extrabold text-[var(--blue)] truncate">
              {t.d2dMapActiveRouteLabel}: {activeDoorToDoorPlan.destination.name}
            </span>
            <button
              type="button"
              onClick={() => endActiveTrip()}
              className="gt-btn-end-trip min-h-[32px] text-[11px] px-3.5 rounded-[10px] inline-flex items-center justify-center shrink-0"
            >
              {lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip'}
            </button>
          </div>
        ) : !isTripNavigating && focusedStreetPoint ? (
          <div className="rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--line)] px-3 py-1.5 flex items-center justify-between gap-2 lg:max-w-[760px] lg:mx-auto lg:w-full">
            <span className="text-xs font-extrabold text-[var(--ink)] truncate">
              {focusedStreetPoint.label}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPrefillPlanQuery(focusedStreetPoint.label);
                  navigate('/plan');
                }}
                className="min-h-[30px] text-[11px] font-extrabold px-2.5 rounded-full bg-[var(--pink)] text-[var(--white)]"
              >
                {t.navPlan}
              </button>
              <button
                type="button"
                onClick={() => setFocusedStreetPoint(null)}
                aria-label="Clear pinned street"
                className="min-h-[30px] min-w-[30px] rounded-full bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] inline-flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Maximized Full-Bleed Google Maps Canvas */}
      <div className={`flex-1 min-h-0 relative lg:px-0 lg:pt-0 ${isTripNavigating ? 'px-0 pt-0' : 'px-1 pt-1'}`}>
        <TransitMap
          lines={fallbackLines}
          lang={lang}
          selectedStationId={selectedStationId}
          stationFocusNonce={stationFocusNonce}
          recenterNonce={recenterNonce}
          onSelectStation={(stId) => {
            setPlaceSheetOpen(false);
            setFocusedStreetPoint(null);
            void selectBusForRouteTrace(null);
            setSelectedTrain(null);
            setSelectedBusStop(null);
            setSelectedStationId(stId);
            setStationFocusNonce((n) => n + 1);
            setStationSheetOpen(true);
          }}
          doorToDoorPlan={activeDoorToDoorPlan}
          selectedTopMode={latestTripResult?.preferredTopMode}
          preferredFirstMile={latestTripResult?.preferredFirstMile}
          preferredLastMile={latestTripResult?.preferredLastMile}
          selectedDirectBusIndex={latestTripResult?.selectedDirectBusIndex ?? 0}
          selectedJourneyIndex={latestTripResult?.selectedJourneyIndex ?? 0}
          userLocation={
            userLocation
              ? { lat: userLocation.lat, lng: userLocation.lng }
              : manualOriginCoords
                ? { lat: manualOriginCoords.lat, lng: manualOriginCoords.lng }
                : null
          }
          userHeading={userLocation?.heading ?? null}
          isNavigating={isTripNavigating}
          alertPins={alertPins}
          liveTrains={liveTrains}
          liveBuses={livePmpmlBuses}
          selectedLiveBus={liveSelectedBus}
          onSelectBus={(bus) => {
            setSelectedTrain(null);
            setStationSheetOpen(false);
            setPlaceSheetOpen(false);
            setSelectedBusStop(null);
            if (bus && selectedLiveBus?.id === bus.id) {
              void selectBusForRouteTrace(null);
              return;
            }
            void selectBusForRouteTrace(bus);
          }}
          selectedLiveTrain={liveSelectedTrain}
          onSelectTrain={(tr) => {
            void selectBusForRouteTrace(null);
            setStationSheetOpen(false);
            setPlaceSheetOpen(false);
            setSelectedBusStop(null);
            if (tr && selectedTrain?.id === tr.id) {
              setSelectedTrain(null);
              return;
            }
            setSelectedTrain(tr);
          }}
          selectedBusRoute={selectedBusRoute}
          pmpmlMapStops={zoomedBusStops}
          selectedBusStop={selectedBusStop}
          onSelectBusStop={(stop) => {
            if (stop) {
              setSelectedTrain(null);
              setStationSheetOpen(false);
              setPlaceSheetOpen(false);
            }
            setSelectedBusStop(stop);
          }}
          onMapBackgroundClick={() => {
            if (selectedLiveBus) void selectBusForRouteTrace(null);
            if (selectedTrain) setSelectedTrain(null);
            if (selectedBusStop) setSelectedBusStop(null);
          }}
          focusedStreetPoint={focusedStreetPoint}
          onSelectFocusedPlace={() => {
            void selectBusForRouteTrace(null);
            setSelectedTrain(null);
            setSelectedBusStop(null);
            setStationSheetOpen(false);
            setPlaceSheetOpen(true);
          }}
          mapTypeId={mapTypeId}
          mapsQuotaExceeded={mapsQuotaExceeded}
          showOnlyLiveBuses={false}
          onViewportChange={(bounds, center, zoom) => {
            void refreshLiveBuses({ bounds, lat: center.lat, lng: center.lng, limit: 160 });
            if (zoom >= 15) {
              const bboxKey = [
                bounds.south.toFixed(4),
                bounds.west.toFixed(4),
                bounds.north.toFixed(4),
                bounds.east.toFixed(4),
              ].join(',');
              if (bboxKey !== lastStopsViewportKeyRef.current) {
                lastStopsViewportKeyRef.current = bboxKey;
                const seq = ++stopsReqSeqRef.current;
                void fetchPmpmlStopsInBounds(bounds, 110)
                  .then((res) => {
                    if (seq === stopsReqSeqRef.current) {
                      setZoomedBusStops(res.stops);
                    }
                  })
                  .catch(() => {
                    // Retain last loaded stops on transient network blip
                  });
              }
            } else if (lastStopsViewportKeyRef.current !== '') {
              lastStopsViewportKeyRef.current = '';
              stopsReqSeqRef.current += 1;
              setZoomedBusStops([]);
              setSelectedBusStop(null);
            }
          }}
          heightClass="h-full"
        />

        {/* Official PMPML Bus Stop Name Pill (Exact Official PMPML Stop Name Only) */}
        {selectedBusStop && (
          <div className="absolute left-3 right-16 bottom-4 z-20 flex justify-center pointer-events-none lg:left-1/2 lg:right-auto lg:top-4 lg:bottom-auto lg:-translate-x-1/2">
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto max-w-full inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1.5 rounded-full bg-[var(--white)] border border-[var(--line)] shadow-[var(--shadow-md)]"
            >
              <span className="w-6 h-6 rounded-[6px] bg-[var(--bus-stop-slate)] border-[1.5px] border-[var(--white)] shadow-sm flex items-center justify-center shrink-0">
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" aria-hidden="true">
                  <path
                    fill="var(--white)"
                    d="M6 3.5C6 2.67 8.4 2 12 2s6 .67 6 1.5V16c0 .88-.56 1.63-1.35 1.9V19.5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V18H10.35v1.5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V17.9A2 2 0 0 1 6 16V3.5Z"
                  />
                  <rect x="8" y="4.5" width="8" height="4.5" rx="1" fill="var(--bus-stop-slate)" />
                  <circle cx="8.7" cy="14" r="1.2" fill="var(--bus-stop-slate)" />
                  <circle cx="15.3" cy="14" r="1.2" fill="var(--bus-stop-slate)" />
                </svg>
              </span>
              <span className="text-xs font-extrabold text-[var(--ink)] truncate">
                {selectedBusStop.name}
              </span>
              <button
                type="button"
                onClick={() => setSelectedBusStop(null)}
                aria-label="Close bus stop name"
                className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--muted)] hover:bg-[var(--track)] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Map Layer & Locate Controls */}
        <div className="absolute right-4 bottom-4 z-20 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setMapTypeId(mapTypeId === 'roadmap' ? 'satellite' : 'roadmap')}
            aria-label="Toggle Satellite or Roadmap view"
            title="Switch Map / Satellite"
            className="gt-icon-btn text-[var(--ink)]"
          >
            <Layers className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFocusedStreetPoint(null);
              setRecenterNonce((n) => n + 1);
              requestLocation();
            }}
            aria-label={t.locateMeBtn}
            className="gt-icon-btn text-[var(--pink)]"
          >
            <LocateFixed className={`w-5 h-5 ${geoStatus === 'locating' ? 'animate-pulse' : ''}`} />
          </button>
        </div>
      </div>

      {/* Active Trip Live Navigation Expandable Drawer OR Steady Flicker-Free Bottom Detail Card */}
      {isTripNavigating && activeDoorToDoorPlan && activeDoorToDoorPlan.status === 'ok' ? (
        <ActiveTripDrawer />
      ) : showDetailCard ? (
        <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--pink)]/20 px-3.5 pt-2.5 pb-3 flex flex-col gap-2 shadow-[var(--shadow-sm)] lg:absolute lg:bottom-4 lg:left-4 lg:z-30 lg:w-[430px] lg:max-h-[calc(100%-2rem)] lg:overflow-y-auto lg:rounded-[20px] lg:border lg:px-4 lg:py-3.5 lg:shadow-[var(--shadow-hard)]">
          <div className="rounded-[16px] bg-[var(--cream)] border border-[var(--line)] p-3 flex flex-col gap-2">
            {liveSelectedBus ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="w-9 h-9 rounded-[11px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0 mt-0.5">
                      <Bus className="w-4.5 h-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-[13px] font-extrabold text-[var(--ink)] gt-num">
                          PMPML {liveSelectedBus.routeNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide ${
                            liveSelectedBus.isAc
                              ? 'bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue)]/25'
                              : 'bg-[var(--white)] text-[var(--ink)] border border-[var(--line)]'
                          }`}
                        >
                          {liveSelectedBus.isAc ? 'AC Bus' : 'Normal'}
                        </span>
                        {liveSelectedBus.serviceCategory &&
                          liveSelectedBus.serviceCategory !== 'REGULAR' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-[var(--pink-soft)] text-[var(--pink)]">
                              {liveSelectedBus.serviceCategory === 'RING'
                                ? 'Ring'
                                : liveSelectedBus.serviceCategory === 'METRO_SHUTTLE'
                                  ? 'Metro Shuttle'
                                  : 'Ratrani'}
                            </span>
                          )}
                        {busFreshnessBadge && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide gt-num ${
                              busFreshnessBadge.tone === 'delayed'
                                ? 'bg-[var(--orange-soft)] text-[var(--orange-ink)] border border-[var(--orange-border-soft)]'
                                : busFreshnessBadge.tone === 'schedule'
                                  ? 'bg-[var(--track)] text-[var(--muted)] border border-[var(--line)]'
                                  : 'bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border-soft)]'
                            }`}
                          >
                            {busFreshnessBadge.tone !== 'schedule' && (
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  busFreshnessBadge.tone === 'delayed'
                                    ? 'bg-[var(--orange)]'
                                    : 'bg-[var(--green)]'
                                }`}
                              />
                            )}
                            {busFreshnessBadge.label}
                          </span>
                        )}
                      </div>
                      <div className="text-[11.5px] font-semibold text-[var(--ink)] truncate mt-0.5">
                        {liveSelectedBus.nextStopName
                          ? `Next: ${liveSelectedBus.nextStopName}`
                          : 'En route'}
                        {typeof liveSelectedBus.etaNextStopSec === 'number' &&
                        liveSelectedBus.etaNextStopSec > 0
                          ? ` (~${Math.max(1, Math.round(liveSelectedBus.etaNextStopSec / 60))} min)`
                          : ''}
                      </div>
                      <div className="text-[11px] font-medium text-[var(--muted)] truncate gt-num mt-0.5">
                        {liveSelectedBus.routeName || `→ ${liveSelectedBus.destinationName}`}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void selectBusForRouteTrace(null)}
                    aria-label="Close bus details"
                    className="gt-icon-btn !w-8 !h-8 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {(liveSelectedBus.firstBus ||
                  liveSelectedBus.frequencyText ||
                  selectedBusRoute?.stops.length ||
                  liveSelectedBus.stopCount ||
                  liveSelectedBus.speedKmh > 0) && (
                  <div className="flex items-center flex-wrap gap-x-3 gap-y-1 pt-1.5 border-t border-[var(--line)] text-[10.5px] font-semibold text-[var(--muted)] gt-num">
                    {liveSelectedBus.firstBus && liveSelectedBus.lastBus && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[var(--pink)]" />
                        {liveSelectedBus.firstBus} – {liveSelectedBus.lastBus}
                      </span>
                    )}
                    {liveSelectedBus.frequencyText && (
                      <span>Freq: {liveSelectedBus.frequencyText}</span>
                    )}
                    {(selectedBusRoute?.stops.length || liveSelectedBus.stopCount) && (
                      <span>
                        {selectedBusRoute?.stops.length || liveSelectedBus.stopCount} stops
                      </span>
                    )}
                    {liveSelectedBus.speedKmh > 0 && (
                      <span>{Math.round(liveSelectedBus.speedKmh)} km/h</span>
                    )}
                  </div>
                )}
              </div>
            ) : liveSelectedTrain ? (
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <span className="w-9 h-9 rounded-[11px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0 mt-0.5">
                    <TrainFront className="w-4.5 h-4.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className="text-[13px] font-extrabold text-[var(--ink)] truncate">
                        {liveSelectedTrain.lineLabel ||
                          (liveSelectedTrain.lineId === 'purple'
                            ? t.mapPurpleLine
                            : liveSelectedTrain.lineId === 'aqua'
                              ? t.mapAquaLine
                              : t.mapPinkLine)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] text-[10px] font-extrabold">
                        {liveSelectedTrain.directionLabel}
                      </span>
                    </div>
                    <div className="text-[11.5px] font-semibold text-[var(--ink)] truncate gt-num mt-0.5">
                      Next: {liveSelectedTrain.nextStationName} (
                      {formatDistance(
                        typeof liveSelectedTrain.distanceToNextKm === 'number'
                          ? liveSelectedTrain.distanceToNextKm
                          : liveSelectedTrain.etaMinutes * 0.55,
                        { lang }
                      )}
                      )
                    </div>
                    <div className="text-[10.5px] font-medium text-[var(--muted)] truncate gt-num mt-0.5">
                      {liveSelectedTrain.status === 'STOPPED_AT' ? 'At station' : `${Math.round(liveSelectedTrain.speedKmh)} km/h`}
                      {typeof liveSelectedTrain.remainingRouteKm === 'number'
                        ? ` · ${formatDistance(liveSelectedTrain.remainingRouteKm, { lang })} remaining`
                        : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTrain(null)}
                  aria-label="Close train details"
                  className="gt-icon-btn !w-8 !h-8 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : stationSheetOpen && activeStation ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-extrabold text-[var(--ink)] truncate">
                        {activeStation.name[lang] || activeStation.name.en}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                          activeStation.status === 'OPEN'
                            ? 'bg-[var(--pink-soft)] text-[var(--pink)]'
                            : 'bg-[var(--red-soft)] text-[var(--red)]'
                        }`}
                      >
                        {activeStation.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-[var(--muted)] truncate gt-num mt-0.5">
                      {activeStation.lineId === 'aqua'
                        ? t.mapAquaLine
                        : activeStation.lineId === 'purple'
                          ? t.mapPurpleLine
                          : t.mapPinkLine}{' '}
                      · {activeStation.frequencyEstimate}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setPrefillPlanQuery(activeStation.name.en);
                        navigate('/plan');
                      }}
                      className="min-h-[34px] px-3 rounded-[10px] bg-[var(--pink-soft)] text-[var(--pink-active)] border border-[var(--pink-border-soft)] text-[11px] font-extrabold inline-flex items-center gap-1 shadow-[var(--shadow-hard-small)]"
                    >
                      <Navigation className="w-3 h-3" />
                      <span>{t.navPlan}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStationSheetOpen(false)}
                      aria-label="Close station details"
                      className="gt-icon-btn !w-8 !h-8"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {topAlert && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--line)]">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <CarFront className="w-4 h-4 text-[var(--red)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[var(--ink)] truncate gt-num">
                          {topAlert.summary} · {topAlert.confirmations} agree ({getMinutesLeft(topAlert.expiresAtMs)}m)
                        </div>
                        <div className="mt-1 h-1 rounded-full bg-[var(--track)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--red)] rounded-full"
                            style={{ width: `${getRemainingPct(topAlert.expiresAtMs)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void confirmReport(topAlert)}
                        aria-label="Confirm report"
                        className="min-h-[36px] px-2.5 rounded-[10px] bg-[var(--red-soft)] text-[var(--red)] border border-[var(--red-border-soft)] text-xs font-extrabold inline-flex items-center gap-1"
                      >
                        <Hand className="w-3 h-3" />
                        <span>{topAlert.confirmations}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void resolveReport(topAlert);
                          showToast(t.autosAvailableToast);
                        }}
                        aria-label={t.autosHereNowBtn}
                        className="min-h-[36px] px-2.5 rounded-[10px] bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border-soft)] text-xs font-extrabold inline-flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : placeSheetOpen && focusedStreetPoint ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="w-9 h-9 rounded-[11px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0">
                    <MapPin className="w-4.5 h-4.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-extrabold text-[var(--ink)] truncate">
                      {focusedStreetPoint.label}
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--muted)] truncate">
                      Selected Pune location
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPrefillPlanQuery(focusedStreetPoint.label);
                      navigate('/plan');
                    }}
                    className="min-h-[34px] px-3 rounded-[10px] bg-[var(--pink-soft)] text-[var(--pink-active)] border border-[var(--pink-border-soft)] text-[11px] font-extrabold inline-flex items-center gap-1 shadow-[var(--shadow-hard-small)]"
                  >
                    <Navigation className="w-3 h-3" />
                    <span>{t.navPlan}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlaceSheetOpen(false)}
                    aria-label="Close location details"
                    className="gt-icon-btn !w-8 !h-8"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </footer>
      ) : null}
    </div>
  );
};
