import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Mic,
  LocateFixed,
  CarFront,
  BusFront,
  ArrowUpDown,
  Hand,
  Check,
  X,
  TrainFront,
  Navigation,
  ScanLine,
  Megaphone,
  Layers,
  MapPin,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TransitMap, type MapAlertPin } from '../features/map/TransitMap';
import { safeFetchJson } from '../lib/api';
import {
  fetchPlaceDetails,
  fetchPlacesAutocomplete,
  type MapLinePayload,
  type PlaceSuggestion,
} from '../lib/transitApi';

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
    geoStatus,
    requestLocation,
    activeDoorToDoorPlan,
    setActiveDoorToDoorPlan,
    setPrefillPlanQuery,
    liveTrains,
    liveTrainsSource,
    liveTrainsServiceActive,
    livePmpmlBuses,
    livePmpmlSource,
    selectedLiveBus,
    selectedBusRoute,
    refreshLiveBuses,
    selectBusForRouteTrace,
    mapsQuotaExceeded,
    mapFilter,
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

  // Debounced Google Places Autocomplete for Pune locations
  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchPlacesAutocomplete(
          q,
          userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null
        );
        if (active && Array.isArray(res.suggestions)) {
          setSuggestions(res.suggestions);
        }
      } catch {
        if (active) setSuggestions([]);
      }
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchText, userLocation?.lat, userLocation?.lng]);

  const fallbackLines: MapLinePayload[] = useMemo(() => {
    if (lines.length > 0) return lines;
    if (!stations.length) return [];
    return [
      {
        id: 'pink',
        name: { en: 'Pink Line (Line 3)', mr: 'गुलाबी मार्गिका', hi: 'पिंक लाइन' },
        colorVar: '--pink',
        operator: 'Pune IT City Metro Rail',
        stations: stations.map((s, idx) => ({
          id: s.id,
          code: s.code,
          sequence: idx + 1,
          lineId: 'pink',
          name: s.name,
          status: s.status,
          redirectStationId: s.redirectStationId || null,
          lat: s.lat,
          lng: s.lng,
          facilitiesVerified: true,
        })),
      },
    ];
  }, [lines, stations]);

  const filteredAlerts = useMemo(() => {
    return liveReports.filter((r) => {
      if (mapFilter === 'autos') {
        return r.problemType === 'NO_AUTOS' || r.problemType === 'OVERCHARGING';
      }
      if (mapFilter === 'bus') return r.problemType === 'BUS_LATE';
      if (mapFilter === 'lifts') return r.problemType === 'LIFT_BROKEN';
      return true;
    });
  }, [liveReports, mapFilter]);

  const alertPins: MapAlertPin[] = useMemo(() => {
    const stationById: Record<string, (typeof stations)[number]> = {};
    for (const s of stations) stationById[s.id] = s;
    return filteredAlerts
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
  }, [filteredAlerts, stations]);

  const activeStation =
    stations.find((s) => s.id === selectedStationId) ||
    stations.find((s) => s.id === filteredAlerts[0]?.stationId) ||
    stations[0];

  const nextTrainForStation = useMemo(() => {
    if (!activeStation || !liveTrains.length) return null;
    const direct = liveTrains
      .filter((tr) => tr.nextStationId === activeStation.id)
      .sort((a, b) => a.etaMinutes - b.etaMinutes)[0];
    return direct || liveTrains[0];
  }, [activeStation, liveTrains]);

  const stationAlerts = filteredAlerts.filter((r) => r.stationId === activeStation?.id);
  const topAlert = stationAlerts[0] || filteredAlerts[0] || null;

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
      return;
    }

    setSearchingPlace(true);
    try {
      const res = await safeFetchJson<{
        found?: boolean;
        lat?: number;
        lng?: number;
        label?: string;
        nearestStationId?: string;
        nearestStationName?: string;
      }>('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      if (
        res.ok &&
        res.data.found &&
        typeof res.data.lat === 'number' &&
        typeof res.data.lng === 'number'
      ) {
        const label = res.data.label || q;
        setFocusedStreetPoint({ lat: res.data.lat, lng: res.data.lng, label });
        if (res.data.nearestStationId) {
          setSelectedStationId(res.data.nearestStationId);
        }
        showToast(
          res.data.nearestStationName
            ? `${label} · Near ${res.data.nearestStationName}`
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

  return (
    <div className="h-full min-h-0 flex flex-col justify-between overflow-hidden bg-[var(--cream)]">
      {/* Top Search & Filter Controls */}
      <div className="px-3.5 pt-2.5 pb-2 flex flex-col gap-2 shrink-0 relative z-30 bg-[var(--white)] border-b border-[var(--line)]">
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
                    ? 'स्टेशन, रस्ता किंवा ठिकाण…'
                    : lang === 'hi'
                      ? 'स्टेशन, सड़क या जगह…'
                      : 'Station, street, or Pune place…'
              }
              aria-label="Search station, street, or destination"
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
            <div className="absolute left-0 right-0 top-13 z-40 rounded-[16px] bg-[var(--white)] border border-[var(--line)] shadow-[var(--shadow-md)] overflow-hidden max-h-[210px] overflow-y-auto">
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

        {/* Filter & Live Feeds Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto gt-no-scrollbar">
          <button
            type="button"
            onClick={() => setMapFilter('all')}
            className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold border whitespace-nowrap gt-num ${
              mapFilter === 'all'
                ? 'bg-[var(--ink)] text-[var(--white)] border-[var(--ink)]'
                : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            All · {liveReports.length}
          </button>

          <button
            type="button"
            onClick={() => setMapFilter('live-buses')}
            className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold border whitespace-nowrap inline-flex items-center gap-1.5 gt-num ${
              mapFilter === 'live-buses'
                ? 'bg-[var(--green)] text-[var(--white)] border-[var(--green)]'
                : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            <BusFront className={`w-3.5 h-3.5 ${mapFilter === 'live-buses' ? '' : 'text-[var(--green)]'}`} />
            <span>
              {t.liveBusesLabel} ({livePmpmlBuses.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMapFilter('autos')}
            className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold border whitespace-nowrap inline-flex items-center gap-1.5 ${
              mapFilter === 'autos'
                ? 'bg-[var(--red)] text-[var(--white)] border-[var(--red)]'
                : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            <CarFront className={`w-3.5 h-3.5 ${mapFilter === 'autos' ? '' : 'text-[var(--red)]'}`} />
            <span>Autos</span>
          </button>

          <button
            type="button"
            onClick={() => setMapFilter('bus')}
            className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold border whitespace-nowrap inline-flex items-center gap-1.5 ${
              mapFilter === 'bus'
                ? 'bg-[var(--blue)] text-[var(--white)] border-[var(--blue)]'
                : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            <BusFront className={`w-3.5 h-3.5 ${mapFilter === 'bus' ? '' : 'text-[var(--blue)]'}`} />
            <span>Bus Alerts</span>
          </button>

          <button
            type="button"
            onClick={() => setMapFilter('lifts')}
            className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold border whitespace-nowrap inline-flex items-center gap-1.5 ${
              mapFilter === 'lifts'
                ? 'bg-[var(--orange)] text-[var(--white)] border-[var(--orange)]'
                : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            <ArrowUpDown className={`w-3.5 h-3.5 ${mapFilter === 'lifts' ? '' : 'text-[var(--orange)]'}`} />
            <span>Lifts</span>
          </button>

          <span className="min-h-[38px] px-3 rounded-full text-[11px] font-extrabold border border-[var(--pink-soft)] bg-[var(--pink-soft)] text-[var(--pink)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <TrainFront className="w-3.5 h-3.5" />
            <span>
              {liveTrainsSource === 'gtfs-rt' ? t.liveTrainsGtfs : t.liveTrainsTimetable}
            </span>
          </span>
        </div>

        {/* Active Door-to-Door or Focused Street Strip */}
        {activeDoorToDoorPlan && activeDoorToDoorPlan.status === 'ok' ? (
          <div className="rounded-[12px] bg-[var(--blue-soft)] border border-[var(--blue)]/30 px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[var(--blue)] truncate">
              {t.d2dMapActiveRouteLabel}: {activeDoorToDoorPlan.destination.name}
            </span>
            <button
              type="button"
              onClick={() => setActiveDoorToDoorPlan(null)}
              className="min-h-[30px] text-[11px] font-extrabold px-2.5 rounded-full bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] inline-flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" />
              <span>{t.d2dMapClearRouteBtn}</span>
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
      </div>

      {/* Google Maps Canvas */}
      <div className="flex-1 min-h-[180px] relative">
        <TransitMap
          lines={fallbackLines}
          lang={lang}
          selectedStationId={selectedStationId}
          onSelectStation={(stId) => {
            setFocusedStreetPoint(null);
            setSelectedStationId(stId);
          }}
          doorToDoorPlan={activeDoorToDoorPlan}
          userLocation={userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null}
          alertPins={alertPins}
          liveTrains={liveTrains}
          liveBuses={livePmpmlBuses}
          selectedLiveBus={selectedLiveBus}
          onSelectBus={(bus) => void selectBusForRouteTrace(bus)}
          selectedBusRoute={selectedBusRoute}
          focusedStreetPoint={focusedStreetPoint}
          mapTypeId={mapTypeId}
          mapsQuotaExceeded={mapsQuotaExceeded}
          showOnlyLiveBuses={mapFilter === 'live-buses'}
          onViewportChange={(bounds, center) => {
            void refreshLiveBuses({ bounds, lat: center.lat, lng: center.lng, limit: 260 });
          }}
          heightClass="h-full"
        />

        {/* Map Controls Overlay */}
        <div className="absolute right-3.5 bottom-3.5 z-20 flex flex-col gap-2">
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

      {/* Bottom Sheet: Selected Live Bus OR Station & Crowd Details */}
      <section className="gt-sheet px-4 pt-2.5 pb-3 flex flex-col gap-2 shrink-0 max-h-[44%] overflow-y-auto gt-no-scrollbar">
        <div className="w-[40px] h-[4px] rounded-full bg-[var(--line)] mx-auto shrink-0" />

        {selectedLiveBus ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--green)] text-[var(--white)] text-xs font-extrabold gt-num">
                    PMPML {selectedLiveBus.routeNumber}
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
                <div className="text-sm font-extrabold text-[var(--ink)] mt-1 truncate">
                  Next: {selectedLiveBus.nextStopName || 'En route'} → {selectedLiveBus.destinationName}
                </div>
                <div className="text-xs font-semibold text-[var(--muted)] truncate gt-num">
                  {selectedBusRoute
                    ? `${selectedBusRoute.stops.length} stops · ${selectedBusRoute.frequencyText || 'Active route'}`
                    : `${Math.round(selectedLiveBus.speedKmh)} km/h · ${selectedLiveBus.routeName}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void selectBusForRouteTrace(null)}
                className="min-h-[38px] px-3 rounded-full bg-[var(--cream)] border border-[var(--line)] text-xs font-extrabold text-[var(--ink)] shrink-0"
              >
                Hide route
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeStation && (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[15px] font-extrabold text-[var(--ink)] truncate">
                    {activeStation.name[lang] || activeStation.name.en}
                    {topAlert ? ` · ${topAlert.exit}` : ''}
                  </div>
                  <div className="text-xs font-semibold text-[var(--muted)] truncate gt-num">
                    {mapFilter === 'lifts'
                      ? activeStation.lifts[0] || activeStation.seniorNote
                      : mapFilter === 'live-buses'
                        ? `${livePmpmlBuses.length} moving buses in map view · ${
                            livePmpmlSource === 'reclaim_live' ? 'Live GPS' : 'GTFS realtime'
                          }`
                        : mapFilter === 'bus' && activeStation.feederBuses[0]
                          ? `PMPML ${activeStation.feederBuses.map((b) => b.route).join(', ')} → ${activeStation.feederBuses[0].to}`
                          : nextTrainForStation && liveTrainsServiceActive
                            ? `Train ~${nextTrainForStation.etaMinutes} min (${nextTrainForStation.directionLabel})`
                            : activeStation.feederBuses[0]
                              ? `PMPML ${activeStation.feederBuses.map((b) => b.route).join(', ')} · ${activeStation.status}`
                              : `${activeStation.status} · ${activeStation.frequencyEstimate}`}
                  </div>
                </div>

                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold shrink-0 ${
                    topAlert
                      ? 'bg-[var(--red-soft)] text-[var(--red)]'
                      : 'bg-[var(--green-soft)] text-[var(--green)]'
                  }`}
                >
                  {topAlert ? 'Problem' : activeStation.status}
                </span>
              </div>
            )}

            {topAlert ? (
              <>
                <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] p-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-[10px] bg-[var(--red)] text-[var(--white)] flex items-center justify-center shrink-0">
                      <CarFront className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold text-[var(--ink)] truncate gt-num">
                        {topAlert.summary} · {topAlert.confirmations} agree
                      </div>
                      <div className="text-[11px] font-bold text-[var(--muted)] gt-num">
                        Gone in {getMinutesLeft(topAlert.expiresAtMs)} min
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--red)] rounded-full"
                      style={{ width: `${getRemainingPct(topAlert.expiresAtMs)}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void confirmReport(topAlert)}
                    className="min-h-[44px] rounded-[14px] bg-[var(--red)] text-[var(--white)] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-[var(--shadow-sm)] gt-num"
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span>Me too ({topAlert.confirmations})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void resolveReport(topAlert);
                      showToast(t.autosAvailableToast);
                    }}
                    className="min-h-[44px] rounded-[14px] bg-[var(--green)] text-[var(--white)] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-[var(--shadow-sm)]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.autosHereNowBtn}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="rounded-[14px] bg-[var(--green-soft)] border border-[var(--green)]/25 px-3 py-2 flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[var(--green)] truncate">
                  {t.todayEmptyTitle}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    dispatchAppActions([
                      { type: 'PREFILL_REPORT', stationId: activeStation?.id || 'hinjawadi-ph1' },
                    ])
                  }
                  className="min-h-[36px] px-3 rounded-[10px] bg-[var(--orange)] text-[var(--white)] text-xs font-extrabold shrink-0"
                >
                  {t.navReport}
                </button>
              </div>
            )}

            {activeStation && (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPrefillPlanQuery(activeStation.name.en);
                    navigate('/plan');
                  }}
                  className="min-h-[40px] rounded-[12px] bg-[var(--blue-soft)] text-[var(--blue)] border border-[var(--blue)]/20 text-xs font-extrabold inline-flex items-center justify-center gap-1"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{t.navPlan}</span>
                </button>
                <button
                  type="button"
                  onClick={() => dispatchAppActions([{ type: 'OPEN_CAMERA', cameraMode: 'sign' }])}
                  className="min-h-[40px] rounded-[12px] bg-[var(--pink-soft)] text-[var(--pink)] border border-[var(--pink)]/20 text-xs font-extrabold inline-flex items-center justify-center gap-1"
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  <span>{t.navGuide}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    dispatchAppActions([
                      { type: 'PREFILL_REPORT', stationId: activeStation.id },
                    ])
                  }
                  className="min-h-[40px] rounded-[12px] bg-[var(--orange-soft)] text-[var(--orange-ink)] border border-[var(--orange)]/25 text-xs font-extrabold inline-flex items-center justify-center gap-1"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span>{t.navReport}</span>
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
