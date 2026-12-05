import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Mic,
  LocateFixed,
  CarFront,
  Hand,
  Check,
  X,
  Navigation,
  ScanLine,
  Megaphone,
  Layers,
  MapPin,
  Moon,
  Play,
} from 'lucide-react';
import { useApp, type LiveTrainVehicleItem } from '../context/AppContext';
import { TransitMap, type MapAlertPin } from '../features/map/TransitMap';
import { safeFetchJson } from '../lib/api';
import {
  fetchPlaceDetails,
  fetchPlacesAutocomplete,
  type MapLinePayload,
  type PlaceSuggestion,
} from '../lib/transitApi';
import { formatDistance } from '../lib/distance';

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
    endActiveTrip,
    setPrefillPlanQuery,
    liveTrains,
    liveTrainsServiceActive,
    previewTrainsMode,
    setPreviewTrainsMode,
    livePmpmlBuses,
    livePmpmlSource,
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
    dispatchAppActions,
    navigate,
    showToast,
  } = useApp();

  const [lines, setLines] = useState<MapLinePayload[]>([]);
  const [searchText, setSearchText] = useState('');
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedTrain, setSelectedTrain] = useState<LiveTrainVehicleItem | null>(null);
  const [stationSheetOpen, setStationSheetOpen] = useState(false);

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

  // Debounced Google Places + Pune Towns Autocomplete
  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const biasCoords = manualOriginCoords || userLocation;
        const res = await fetchPlacesAutocomplete(
          q,
          biasCoords ? { lat: biasCoords.lat, lng: biasCoords.lng } : null
        );
        if (active && Array.isArray(res.suggestions)) {
          setSuggestions(res.suggestions);
        }
      } catch {
        if (active) setSuggestions([]);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchText, userLocation?.lat, userLocation?.lng]);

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
        setFocusedStreetPoint({ lat, lng, label });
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
        setFocusedStreetPoint({
          lat: res.data.location.lat,
          lng: res.data.location.lng,
          label,
        });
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

  const showDetailCard = Boolean(selectedLiveBus || selectedTrain || (stationSheetOpen && activeStation));

  return (
    <div className="h-full min-h-0 flex flex-col justify-between overflow-hidden bg-[var(--cream)]">
      {/* Top Search Bar Only (Unified All-Pune Live Map View) */}
      <div className="px-3.5 py-2.5 flex flex-col gap-2 shrink-0 relative z-30 bg-[var(--white)] border-b border-[var(--line)]">
        <div className="relative">
          <form
            onSubmit={(e) => void handleSearchSubmit(e)}
            className="flex items-center gap-2 px-3 min-h-[46px] rounded-[16px] bg-[var(--cream)] border border-[var(--line)] focus-within:border-[var(--pink)]"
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

        {/* Active Door-to-Door or Focused Street Strip */}
        {activeDoorToDoorPlan && activeDoorToDoorPlan.status === 'ok' ? (
          <div className="rounded-[12px] bg-[var(--blue-soft)] border border-[var(--blue)]/30 px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[var(--blue)] truncate">
              {t.d2dMapActiveRouteLabel}: {activeDoorToDoorPlan.destination.name}
            </span>
            <button
              type="button"
              onClick={() => endActiveTrip()}
              className="min-h-[30px] text-[11px] font-extrabold px-2.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] border border-[var(--red)]/25 inline-flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" />
              <span>{lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip'}</span>
            </button>
          </div>
        ) : focusedStreetPoint ? (
          <div className="rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--line)] px-3 py-1.5 flex items-center justify-between gap-2">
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

        {!liveTrainsServiceActive && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[14px] bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] overflow-hidden shadow-[var(--shadow-hard-small)]"
          >
            <div className="grid grid-cols-3 h-1 w-full" aria-hidden="true">
              <span className="bg-[var(--violet)]" />
              <span className="bg-[var(--aqua-line)]" />
              <span className="bg-[var(--pink)]" />
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-[var(--cream)] border border-[var(--line)] flex items-center justify-center shrink-0">
                  <Moon className="w-3.5 h-3.5 text-[var(--violet)]" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold leading-tight truncate text-[var(--ink)]">
                    {lang === 'mr'
                      ? previewTrainsMode
                        ? 'मेट्रो प्रिव्ह्यू सुरू (पीक-अवर डेमो)'
                        : 'पुणे मेट्रो सेवा बंद (रात्री १०:३० – सकाळी ६:००)'
                      : lang === 'hi'
                        ? previewTrainsMode
                          ? 'मेट्रो प्रीव्यू चालू (पीक-आवर डेमो)'
                          : 'पुणे मेट्रो सेवा बंद (रात 10:30 – सुबह 6:00)'
                        : previewTrainsMode
                          ? 'Previewing peak-hour Pune Metro trains'
                          : 'Metro service closed (10:30 PM – 6:00 AM IST)'}
                  </p>
                  <p className="text-[10px] font-semibold text-[var(--muted)] truncate">
                    {lang === 'mr'
                      ? 'लाइव्ह ट्रेन पाहण्यासाठी प्रिव्ह्यू सुरू करा'
                      : lang === 'hi'
                        ? 'चलती ट्रेन देखने के लिए प्रीव्यू चालू करें'
                        : 'Real trains resume at 6:00 AM · Toggle demo preview'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTrainsMode(!previewTrainsMode)}
                aria-pressed={previewTrainsMode}
                className={`min-h-[32px] px-3 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1.5 shrink-0 transition-all ${
                  previewTrainsMode
                    ? 'bg-[var(--yellow)] text-[var(--ink)] border border-[var(--orange)]/30'
                    : 'bg-[var(--pink)] text-[var(--white)]'
                }`}
              >
                <Play className="w-3 h-3" aria-hidden="true" />
                <span>
                  {lang === 'mr'
                    ? previewTrainsMode
                      ? 'प्रिव्ह्यू बंद'
                      : 'ट्रेन प्रिव्ह्यू'
                    : lang === 'hi'
                      ? previewTrainsMode
                        ? 'प्रीव्यू बंद'
                        : 'ट्रेन प्रीव्यू'
                      : previewTrainsMode
                        ? 'Stop Preview'
                        : 'Preview Trains'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Maximized Full-Bleed Google Maps Canvas */}
      <div className="flex-1 min-h-0 relative px-2 pt-2">
        <TransitMap
          lines={fallbackLines}
          lang={lang}
          selectedStationId={selectedStationId}
          onSelectStation={(stId) => {
            setFocusedStreetPoint(null);
            void selectBusForRouteTrace(null);
            setSelectedTrain(null);
            setSelectedStationId(stId);
            setStationSheetOpen(true);
          }}
          doorToDoorPlan={activeDoorToDoorPlan}
          userLocation={
            manualOriginCoords
              ? { lat: manualOriginCoords.lat, lng: manualOriginCoords.lng }
              : userLocation
                ? { lat: userLocation.lat, lng: userLocation.lng }
                : null
          }
          alertPins={alertPins}
          liveTrains={liveTrains}
          liveBuses={livePmpmlBuses}
          selectedLiveBus={selectedLiveBus}
          onSelectBus={(bus) => {
            setSelectedTrain(null);
            setStationSheetOpen(false);
            void selectBusForRouteTrace(bus);
          }}
          selectedLiveTrain={selectedTrain}
          onSelectTrain={(tr) => {
            void selectBusForRouteTrace(null);
            setStationSheetOpen(false);
            setSelectedTrain(tr);
          }}
          selectedBusRoute={selectedBusRoute}
          focusedStreetPoint={focusedStreetPoint}
          mapTypeId={mapTypeId}
          mapsQuotaExceeded={mapsQuotaExceeded}
          showOnlyLiveBuses={false}
          onViewportChange={(bounds, center) => {
            void refreshLiveBuses({ bounds, lat: center.lat, lng: center.lng, limit: 160 });
          }}
          heightClass="h-full"
        />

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
              requestLocation();
            }}
            aria-label={t.locateMeBtn}
            className="gt-icon-btn text-[var(--pink)]"
          >
            <LocateFixed className={`w-5 h-5 ${geoStatus === 'locating' ? 'animate-pulse' : ''}`} />
          </button>
        </div>
      </div>

      {/* Contextual Dismissible Inspector (only opens when tapping a bus, train, or station) + Compact Plan/Guide/Report Dock */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-3.5 pt-2 pb-2.5 flex flex-col gap-2">
        {showDetailCard && (
          <div className="rounded-[16px] bg-[var(--cream)] border border-[var(--line)] p-3 flex flex-col gap-2">
            {selectedLiveBus ? (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold gt-num border ${
                        selectedLiveBus.isAc
                          ? 'bg-[var(--white)] text-[var(--ink)] border-[var(--green)]'
                          : 'bg-[var(--green)] text-[var(--white)] border-[var(--green)]'
                      }`}
                    >
                      PMPML {selectedLiveBus.routeNumber}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                        selectedLiveBus.isAc
                          ? 'bg-[var(--aqua-line-soft)] text-[var(--aqua-line)]'
                          : 'bg-[var(--green-soft)] text-[var(--green)]'
                      }`}
                    >
                      {selectedLiveBus.isAc ? 'AC e-Bus · White' : 'Normal Bus · Green'}
                    </span>
                    <span className="text-xs font-bold text-[var(--muted)] gt-mono">
                      {selectedLiveBus.vehicleNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] text-[11px] font-extrabold">
                      {selectedLiveBus.source === 'reclaim_live' || livePmpmlSource === 'reclaim_live'
                        ? 'Live GPS'
                        : 'GTFS Schedule'}
                    </span>
                  </div>
                  <div className="text-xs font-extrabold text-[var(--ink)] mt-1 truncate">
                    Next: {selectedLiveBus.nextStopName || 'En route'} → {selectedLiveBus.destinationName}
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--muted)] truncate gt-num">
                    {selectedBusRoute
                      ? `${selectedBusRoute.stops.length} stops · ${selectedBusRoute.frequencyText || 'Active route'}`
                      : `${Math.round(selectedLiveBus.speedKmh)} km/h · ${selectedLiveBus.routeName}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void selectBusForRouteTrace(null)}
                  aria-label="Close bus details"
                  className="gt-icon-btn !w-9 !h-9"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : selectedTrain ? (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[var(--white)] text-xs font-extrabold ${
                        selectedTrain.lineId === 'purple'
                          ? 'bg-[var(--violet)]'
                          : selectedTrain.lineId === 'aqua'
                            ? 'bg-[var(--aqua-line)]'
                            : 'bg-[var(--pink)]'
                      }`}
                    >
                      {selectedTrain.lineLabel ||
                        (selectedTrain.lineId === 'purple'
                          ? t.mapPurpleLine
                          : selectedTrain.lineId === 'aqua'
                            ? t.mapAquaLine
                            : t.mapPinkLine)}
                    </span>
                    <span className="text-xs font-extrabold text-[var(--ink)] truncate">
                      {selectedTrain.directionLabel}
                    </span>
                  </div>
                  <div className="text-xs font-extrabold text-[var(--ink)] mt-1 gt-num">
                    Next: {selectedTrain.nextStationName} (
                    {formatDistance(
                      typeof selectedTrain.distanceToNextKm === 'number'
                        ? selectedTrain.distanceToNextKm
                        : selectedTrain.etaMinutes * 0.55,
                      { lang }
                    )}
                    )
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--muted)] gt-num">
                    Traveled: {formatDistance(selectedTrain.distanceTraveledKm ?? 4.2, { lang })} · Remaining:{' '}
                    {formatDistance(selectedTrain.remainingRouteKm ?? 8.4, { lang })} (of{' '}
                    {formatDistance(selectedTrain.totalRouteKm ?? 16.0, { lang })} corridor)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTrain(null)}
                  aria-label="Close train details"
                  className="gt-icon-btn !w-9 !h-9"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : activeStation ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-extrabold text-[var(--ink)] truncate">
                        {activeStation.name[lang] || activeStation.name.en}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          activeStation.status === 'OPEN'
                            ? 'bg-[var(--green-soft)] text-[var(--green)]'
                            : 'bg-[var(--red-soft)] text-[var(--red)]'
                        }`}
                      >
                        {activeStation.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--muted)] truncate gt-num mt-0.5">
                      {activeStation.lineId === 'aqua'
                        ? t.mapAquaLine
                        : activeStation.lineId === 'purple'
                          ? t.mapPurpleLine
                          : t.mapPinkLine}{' '}
                      · {activeStation.frequencyEstimate}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStationSheetOpen(false)}
                    aria-label="Close station details"
                    className="gt-icon-btn !w-9 !h-9"
                  >
                    <X className="w-4 h-4" />
                  </button>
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
                        className="min-h-[36px] px-2.5 rounded-[10px] bg-[var(--red)] text-[var(--white)] text-xs font-extrabold inline-flex items-center gap-1"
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
                        className="min-h-[36px] px-2.5 rounded-[10px] bg-[var(--green)] text-[var(--white)] text-xs font-extrabold inline-flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* Always-Clean 3-Button Action Bar: Plan, Guide, Report */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              if (activeStation) setPrefillPlanQuery(activeStation.name.en);
              navigate('/plan');
            }}
            className="min-h-[46px] rounded-[14px] bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue)]/25 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98] transition-transform"
          >
            <Navigation className="w-4 h-4 shrink-0" />
            <span>{t.navPlan}</span>
          </button>

          <button
            type="button"
            onClick={() => dispatchAppActions([{ type: 'OPEN_CAMERA', cameraMode: 'sign' }])}
            className="min-h-[46px] rounded-[14px] bg-[var(--pink-soft)] text-[var(--pink)] border border-[var(--pink)]/25 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98] transition-transform"
          >
            <ScanLine className="w-4 h-4 shrink-0" />
            <span>{t.navGuide}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              dispatchAppActions([
                { type: 'PREFILL_REPORT', stationId: activeStation?.id || stations[0]?.id || 'hinjawadi-ph1' },
              ])
            }
            className="min-h-[46px] rounded-[14px] bg-[var(--orange-soft)] text-[var(--orange-ink)] border border-[var(--orange)]/30 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98] transition-transform"
          >
            <Megaphone className="w-4 h-4 shrink-0" />
            <span>{t.navReport}</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
