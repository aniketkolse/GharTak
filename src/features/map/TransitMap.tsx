import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, MapPin, TrainFront } from 'lucide-react';
import type { LiveTrainVehicleItem, MapTypeOption } from '../../context/AppContext';
import type { Lang } from '../../data/i18n';
import type {
  LivePmpmlBus,
  MapLinePayload,
  MapViewportBounds,
  PmpmlRouteDetail,
} from '../../lib/transitApi';
import { readTokenColor } from '../../lib/tokens';
import type { DoorToDoorPlan, LatLng } from '../../types/doorToDoor';

export interface MapAlertPin {
  id: string;
  stationId: string;
  lat: number;
  lng: number;
  problemType: string;
  confirmations: number;
  summary: string;
}

interface Props {
  lines: MapLinePayload[];
  lang: Lang;
  selectedStationId?: string | null;
  onSelectStation?: (stationId: string, lineId: string) => void;
  doorToDoorPlan?: DoorToDoorPlan | null;
  userLocation?: LatLng | null;
  alertPins?: MapAlertPin[];
  liveTrains?: LiveTrainVehicleItem[];
  liveBuses?: LivePmpmlBus[];
  selectedLiveBus?: LivePmpmlBus | null;
  onSelectBus?: (bus: LivePmpmlBus | null) => void;
  selectedBusRoute?: PmpmlRouteDetail | null;
  focusedStreetPoint?: { lat: number; lng: number; label: string } | null;
  mapTypeId?: MapTypeOption;
  mapsQuotaExceeded?: boolean;
  showOnlyLiveBuses?: boolean;
  onViewportChange?: (bounds: MapViewportBounds, center: LatLng, zoom: number) => void;
  heightClass?: string;
}

type AdvancedMarkerInstance = google.maps.marker.AdvancedMarkerElement;

type InfoTarget = {
  kind: 'station' | 'train' | 'bus' | 'alert' | 'place';
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  position: LatLng;
};

const PUNE_CENTER: LatLng = { lat: 18.556, lng: 73.82 };

function tokenToCssVar(colorVar: string): string {
  return colorVar.startsWith('--') ? colorVar : `--${colorVar}`;
}

function trainLineBgClass(lineId: LiveTrainVehicleItem['lineId']): string {
  if (lineId === 'purple') return 'bg-[var(--violet)]';
  if (lineId === 'aqua') return 'bg-[var(--aqua-line)]';
  return 'bg-[var(--pink)]';
}

function trainLineBorderClass(lineId: LiveTrainVehicleItem['lineId']): string {
  if (lineId === 'purple') return 'border-[var(--violet)]';
  if (lineId === 'aqua') return 'border-[var(--aqua-line)]';
  return 'border-[var(--pink)]';
}

function shortestBearingDelta(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

// Shared 60fps requestAnimationFrame ticker for all live Metro & PMPML markers
type TickerCallback = (nowMs: number) => void;
const activeTickerCallbacks = new Set<TickerCallback>();
let sharedRafId: number | null = null;

function runSharedTick(nowMs: number) {
  if (activeTickerCallbacks.size === 0) {
    sharedRafId = null;
    return;
  }
  activeTickerCallbacks.forEach((cb) => cb(nowMs));
  sharedRafId = window.requestAnimationFrame(runSharedTick);
}

function subscribeVehicleTicker(cb: TickerCallback): () => void {
  activeTickerCallbacks.add(cb);
  if (sharedRafId === null && typeof window !== 'undefined') {
    sharedRafId = window.requestAnimationFrame(runSharedTick);
  }
  return () => {
    activeTickerCallbacks.delete(cb);
    if (activeTickerCallbacks.size === 0 && sharedRafId !== null) {
      window.cancelAnimationFrame(sharedRafId);
      sharedRafId = null;
    }
  };
}

interface MarkerWithAnchorProps {
  position: LatLng;
  zIndex?: number;
  title?: string;
  onClickWithMarker?: (marker: AdvancedMarkerInstance) => void;
  children: React.ReactNode;
}

const MarkerWithAnchor: React.FC<MarkerWithAnchorProps> = ({
  position,
  zIndex,
  title,
  onClickWithMarker,
  children,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  return (
    <AdvancedMarker
      ref={markerRef}
      position={position}
      zIndex={zIndex}
      title={title}
      onClick={() => {
        if (marker && onClickWithMarker) onClickWithMarker(marker);
      }}
    >
      {children}
    </AdvancedMarker>
  );
};

interface CustomOverlayMarkerProps {
  position: LatLng;
  zIndex?: number;
  title?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

const CustomOverlayMarker: React.FC<CustomOverlayMarkerProps> = ({
  position,
  zIndex = 10,
  title,
  onClick,
  children,
}) => {
  const map = useMap();
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const positionRef = useRef<LatLng>(position);
  const zIndexRef = useRef<number>(zIndex);
  const titleRef = useRef<string | undefined>(title);
  const onClickRef = useRef<(() => void) | undefined>(onClick);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);

  positionRef.current = position;
  zIndexRef.current = zIndex;
  titleRef.current = title;
  onClickRef.current = onClick;

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.OverlayView) return;

    const div = document.createElement('div');
    div.style.position = 'absolute';
    div.style.transform = 'translate(-50%, -50%)';
    div.style.userSelect = 'none';
    div.style.zIndex = String(zIndexRef.current ?? 10);
    if (titleRef.current) {
      div.title = titleRef.current;
    }

    const handleClick = (event: MouseEvent) => {
      if (!onClickRef.current) return;
      event.stopPropagation();
      onClickRef.current();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!onClickRef.current) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        onClickRef.current();
      }
    };

    div.addEventListener('click', handleClick);
    div.addEventListener('keydown', handleKeyDown);

    class ReactDomOverlay extends google.maps.OverlayView {
      onAdd() {
        google.maps.OverlayView.preventMapHitsFrom(div);
        const panes = this.getPanes();
        if (panes?.overlayMouseTarget) {
          panes.overlayMouseTarget.appendChild(div);
        } else if (panes?.floatPane) {
          panes.floatPane.appendChild(div);
        }
        setContainerEl(div);
      }

      draw() {
        const projection = this.getProjection();
        if (!projection) return;
        const pos = positionRef.current;
        const pixel = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(pos.lat, pos.lng)
        );
        if (!pixel) return;
        div.style.left = `${pixel.x.toFixed(1)}px`;
        div.style.top = `${pixel.y.toFixed(1)}px`;
        div.style.zIndex = String(zIndexRef.current ?? 10);
      }

      onRemove() {
        if (div.parentNode) {
          div.parentNode.removeChild(div);
        }
        setContainerEl(null);
      }
    }

    const overlay = new ReactDomOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    return () => {
      div.removeEventListener('click', handleClick);
      div.removeEventListener('keydown', handleKeyDown);
      overlay.setMap(null);
      if (overlayRef.current === overlay) {
        overlayRef.current = null;
      }
      setContainerEl(null);
    };
  }, [map]);

  useEffect(() => {
    if (!containerEl) return;
    containerEl.style.zIndex = String(zIndex ?? 10);
    containerEl.style.cursor = onClick ? 'pointer' : 'default';
    if (onClick) {
      containerEl.setAttribute('role', 'button');
      containerEl.tabIndex = 0;
      if (title) {
        containerEl.setAttribute('aria-label', title);
      }
    } else {
      containerEl.removeAttribute('role');
      containerEl.removeAttribute('tabindex');
      containerEl.removeAttribute('aria-label');
    }
    if (title) {
      containerEl.title = title;
    } else {
      containerEl.removeAttribute('title');
    }
    overlayRef.current?.draw();
  }, [containerEl, position.lat, position.lng, zIndex, title, onClick]);

  if (!containerEl) return null;
  return createPortal(children, containerEl);
};

interface SmoothVehicleOverlayProps {
  position: LatLng;
  bearingDeg: number;
  speedKmh: number;
  zIndex?: number;
  title?: string;
  useAdvancedMarker: boolean;
  onClickWithAnchor?: (marker: AdvancedMarkerInstance | null) => void;
  children: React.ReactNode;
}

/**
 * 60fps interpolated vehicle marker that blends incoming coordinates and gently
 * dead-reckons along bearingDeg & speedKmh directly via DOM projection so
 * trains and buses glide cleanly without React re-render jitter or snapping.
 */
const SmoothVehicleOverlay: React.FC<SmoothVehicleOverlayProps> = ({
  position,
  bearingDeg,
  speedKmh,
  zIndex = 44,
  title,
  useAdvancedMarker,
  onClickWithAnchor,
  children,
}) => {
  const map = useMap();
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const zIndexRef = useRef(zIndex);
  const titleRef = useRef(title);
  const onClickRef = useRef(onClickWithAnchor);

  zIndexRef.current = zIndex;
  titleRef.current = title;
  onClickRef.current = onClickWithAnchor;

  const motionRef = useRef({
    fromLat: position.lat,
    fromLng: position.lng,
    fromBearing: bearingDeg,
    toLat: position.lat,
    toLng: position.lng,
    toBearing: bearingDeg,
    curLat: position.lat,
    curLng: position.lng,
    curBearing: bearingDeg,
    speedKmh,
    changedAtMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  useEffect(() => {
    const m = motionRef.current;
    const dLat = Math.abs(position.lat - m.toLat);
    const dLng = Math.abs(position.lng - m.toLng);
    const isLargeJump = dLat > 0.04 || dLng > 0.04;

    if (isLargeJump) {
      m.fromLat = position.lat;
      m.fromLng = position.lng;
      m.curLat = position.lat;
      m.curLng = position.lng;
      m.fromBearing = bearingDeg;
      m.curBearing = bearingDeg;
    } else {
      m.fromLat = m.curLat;
      m.fromLng = m.curLng;
      m.fromBearing = m.curBearing;
    }
    m.toLat = position.lat;
    m.toLng = position.lng;
    m.toBearing = bearingDeg;
    m.speedKmh = speedKmh;
    m.changedAtMs = performance.now();
  }, [position.lat, position.lng, bearingDeg, speedKmh]);

  useEffect(() => {
    if (useAdvancedMarker || !map || typeof google === 'undefined' || !google.maps?.OverlayView) {
      return;
    }

    const div = document.createElement('div');
    div.style.position = 'absolute';
    div.style.transform = 'translate(-50%, -50%)';
    div.style.userSelect = 'none';
    div.style.willChange = 'left, top';
    div.style.zIndex = String(zIndexRef.current);

    const handleClick = (event: MouseEvent) => {
      if (!onClickRef.current) return;
      event.stopPropagation();
      onClickRef.current(null);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!onClickRef.current) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        onClickRef.current(null);
      }
    };

    div.addEventListener('click', handleClick);
    div.addEventListener('keydown', handleKeyDown);

    class SmoothOverlay extends google.maps.OverlayView {
      onAdd() {
        google.maps.OverlayView.preventMapHitsFrom(div);
        const panes = this.getPanes();
        if (panes?.overlayMouseTarget) {
          panes.overlayMouseTarget.appendChild(div);
        } else if (panes?.floatPane) {
          panes.floatPane.appendChild(div);
        }
        setContainerEl(div);
      }

      draw() {
        const projection = this.getProjection();
        if (!projection) return;
        const m = motionRef.current;
        const pixel = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(m.curLat, m.curLng)
        );
        if (!pixel) return;
        div.style.left = `${pixel.x.toFixed(1)}px`;
        div.style.top = `${pixel.y.toFixed(1)}px`;
      }

      onRemove() {
        if (div.parentNode) {
          div.parentNode.removeChild(div);
        }
        setContainerEl(null);
      }
    }

    const overlay = new SmoothOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    const unsubscribe = subscribeVehicleTicker((nowMs) => {
      const m = motionRef.current;
      const elapsedMs = Math.max(0, nowMs - m.changedAtMs);
      const blendDurationMs = 1150;
      const t = Math.min(1, elapsedMs / blendDurationMs);
      // Smooth easeOutCubic blend from previous coordinates to latest snapshot
      const eased = 1 - Math.pow(1 - t, 3);

      let lat = m.fromLat + (m.toLat - m.fromLat) * eased;
      let lng = m.fromLng + (m.toLng - m.fromLng) * eased;

      // Subtle continuous dead-reckoning along bearing after blend settles (capped at 5s)
      if (t >= 1 && m.speedKmh > 2) {
        const driftSec = Math.min(5, (elapsedMs - blendDurationMs) / 1000);
        if (driftSec > 0) {
          const distKm = (m.speedKmh / 3600) * driftSec * 0.65;
          const rad = (m.toBearing * Math.PI) / 180;
          const dLatKm = distKm * Math.cos(rad);
          const dLngKm = distKm * Math.sin(rad);
          lat += dLatKm / 111.32;
          lng += dLngKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
        }
      }

      const bearingDelta = shortestBearingDelta(m.fromBearing, m.toBearing);
      const curBearing = (m.fromBearing + bearingDelta * eased + 360) % 360;

      m.curLat = lat;
      m.curLng = lng;
      m.curBearing = curBearing;

      const projection = overlay.getProjection();
      if (projection) {
        const pixel = projection.fromLatLngToDivPixel(new google.maps.LatLng(lat, lng));
        if (pixel) {
          div.style.left = `${pixel.x.toFixed(1)}px`;
          div.style.top = `${pixel.y.toFixed(1)}px`;
        }
      }

      const arrowEl = div.querySelector<HTMLElement>('[data-heading-arrow="true"]');
      if (arrowEl) {
        arrowEl.style.transform = `rotate(${curBearing.toFixed(1)}deg)`;
      }
    });

    return () => {
      unsubscribe();
      div.removeEventListener('click', handleClick);
      div.removeEventListener('keydown', handleKeyDown);
      overlay.setMap(null);
      if (overlayRef.current === overlay) {
        overlayRef.current = null;
      }
      setContainerEl(null);
    };
  }, [map, useAdvancedMarker]);

  useEffect(() => {
    if (!containerEl) return;
    containerEl.style.zIndex = String(zIndex ?? 44);
    containerEl.style.cursor = onClickWithAnchor ? 'pointer' : 'default';
    if (onClickWithAnchor) {
      containerEl.setAttribute('role', 'button');
      containerEl.tabIndex = 0;
      if (title) containerEl.setAttribute('aria-label', title);
    } else {
      containerEl.removeAttribute('role');
      containerEl.removeAttribute('tabindex');
      containerEl.removeAttribute('aria-label');
    }
    if (title) containerEl.title = title;
    const arrowEl = containerEl.querySelector<HTMLElement>('[data-heading-arrow="true"]');
    if (arrowEl) {
      arrowEl.style.transform = `rotate(${motionRef.current.curBearing.toFixed(1)}deg)`;
    }
    overlayRef.current?.draw();
  }, [containerEl, zIndex, title, onClickWithAnchor]);

  if (useAdvancedMarker) {
    return (
      <MarkerWithAnchor
        position={position}
        zIndex={zIndex}
        title={title}
        onClickWithMarker={
          onClickWithAnchor ? (marker) => onClickWithAnchor(marker) : undefined
        }
      >
        {children}
      </MarkerWithAnchor>
    );
  }

  if (!containerEl) return null;
  return createPortal(children, containerEl);
};

interface TransitMapMarkerProps {
  position: LatLng;
  zIndex?: number;
  title?: string;
  useAdvancedMarker: boolean;
  onClickWithAnchor?: (marker: AdvancedMarkerInstance | null) => void;
  children: React.ReactNode;
}

const TransitMapMarker: React.FC<TransitMapMarkerProps> = ({
  position,
  zIndex,
  title,
  useAdvancedMarker,
  onClickWithAnchor,
  children,
}) => {
  if (useAdvancedMarker) {
    return (
      <MarkerWithAnchor
        position={position}
        zIndex={zIndex}
        title={title}
        onClickWithMarker={
          onClickWithAnchor ? (marker) => onClickWithAnchor(marker) : undefined
        }
      >
        {children}
      </MarkerWithAnchor>
    );
  }

  return (
    <CustomOverlayMarker
      position={position}
      zIndex={zIndex}
      title={title}
      onClick={onClickWithAnchor ? () => onClickWithAnchor(null) : undefined}
    >
      {children}
    </CustomOverlayMarker>
  );
};

function MapViewportListener({
  onViewportChange,
}: {
  onViewportChange?: (bounds: MapViewportBounds, center: LatLng, zoom: number) => void;
}) {
  const map = useMap();
  const callbackRef = useRef(onViewportChange);
  callbackRef.current = onViewportChange;

  useEffect(() => {
    if (!map || typeof google === 'undefined') return;
    let debounceTimer: number | null = null;

    const emitBounds = () => {
      const cb = callbackRef.current;
      if (!cb) return;
      const b = map.getBounds();
      const c = map.getCenter();
      if (!b || !c) return;
      const ne = b.getNorthEast();
      const sw = b.getSouthWest();
      cb(
        {
          south: sw.lat(),
          west: sw.lng(),
          north: ne.lat(),
          east: ne.lng(),
        },
        { lat: c.lat(), lng: c.lng() },
        map.getZoom() ?? 12
      );
    };

    const listener = map.addListener('idle', () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(emitBounds, 160);
    });

    const initTimer = window.setTimeout(emitBounds, 250);

    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearTimeout(initTimer);
      google.maps.event.removeListener(listener);
    };
  }, [map]);

  return null;
}

function RoutePolylinesLayer({
  lines,
  activeRoute,
  activeMetroSegment,
  autoPolyline,
  busWalkPolyline,
  selectedBusRoute,
}: {
  lines: MapLinePayload[];
  activeRoute: DoorToDoorPlan | null;
  activeMetroSegment: LatLng[] | null;
  autoPolyline: LatLng[] | null;
  busWalkPolyline: LatLng[] | null;
  selectedBusRoute: PmpmlRouteDetail | null;
}) {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;

    for (const pl of polylinesRef.current) {
      pl.setMap(null);
    }
    polylinesRef.current = [];

    const hasFocusOverlay = Boolean(activeRoute || selectedBusRoute);
    const created: google.maps.Polyline[] = [];

    const pinkColor = readTokenColor('--pink') || readTokenColor('--color-metro-pink');
    const blueColor = readTokenColor('--blue') || readTokenColor('--color-metro-blue');
    const orangeColor = readTokenColor('--orange') || readTokenColor('--color-auto-orange');
    const greenColor = readTokenColor('--green') || readTokenColor('--color-senior-green');

    // 1. Base Pune Metro lines
    for (const line of lines) {
      const path = line.stations.map((s) => ({ lat: s.lat, lng: s.lng }));
      if (path.length < 2) continue;
      const strokeColor = readTokenColor(tokenToCssVar(line.colorVar)) || pinkColor;
      created.push(
        new google.maps.Polyline({
          map,
          path,
          strokeColor,
          strokeWeight: line.id === 'pink' ? 5 : 4,
          strokeOpacity: hasFocusOverlay ? 0.35 : 0.85,
          zIndex: line.id === 'pink' ? 12 : 10,
        })
      );
    }

    // 2. Active PMPML bus GTFS route polyline
    if (selectedBusRoute && selectedBusRoute.polyline.length >= 2) {
      created.push(
        new google.maps.Polyline({
          map,
          path: selectedBusRoute.polyline,
          strokeColor: greenColor,
          strokeWeight: 6,
          strokeOpacity: 0.92,
          zIndex: 26,
        })
      );
    }

    // 3. Active door-to-door legs
    if (activeRoute && !activeRoute.skipMetro && activeRoute.metroLeg) {
      created.push(
        new google.maps.Polyline({
          map,
          path: [
            activeRoute.origin.coords,
            {
              lat: activeRoute.metroLeg.boardingStation.lat,
              lng: activeRoute.metroLeg.boardingStation.lng,
            },
          ],
          strokeColor: blueColor,
          strokeOpacity: 0,
          strokeWeight: 4,
          zIndex: 30,
          icons: [
            {
              icon: {
                path: 'M 0,-1 0,1',
                strokeOpacity: 0.95,
                strokeColor: blueColor,
                scale: 3.2,
              },
              offset: '0',
              repeat: '14px',
            },
          ],
        })
      );

      if (activeMetroSegment && activeMetroSegment.length >= 2) {
        created.push(
          new google.maps.Polyline({
            map,
            path: activeMetroSegment,
            strokeColor: pinkColor,
            strokeWeight: 8,
            strokeOpacity: 1,
            zIndex: 32,
          })
        );
      }
    }

    // Leg 3a: Auto road route
    if (autoPolyline && autoPolyline.length >= 2) {
      created.push(
        new google.maps.Polyline({
          map,
          path: autoPolyline,
          strokeColor: orangeColor,
          strokeWeight: 5,
          strokeOpacity: 0.95,
          zIndex: 28,
        })
      );
    }

    // Leg 3b: Bus drop -> Destination walk leg
    if (busWalkPolyline && busWalkPolyline.length >= 2) {
      created.push(
        new google.maps.Polyline({
          map,
          path: busWalkPolyline,
          strokeColor: greenColor,
          strokeOpacity: 0,
          strokeWeight: 4,
          zIndex: 29,
          icons: [
            {
              icon: {
                path: 'M 0,-1 0,1',
                strokeOpacity: 0.95,
                strokeColor: greenColor,
                scale: 3,
              },
              offset: '0',
              repeat: '12px',
            },
          ],
        })
      );
    }

    polylinesRef.current = created;

    return () => {
      for (const pl of polylinesRef.current) {
        pl.setMap(null);
      }
      polylinesRef.current = [];
    };
  }, [map, lines, activeRoute, activeMetroSegment, autoPolyline, busWalkPolyline, selectedBusRoute]);

  return null;
}

function MapCameraController({
  lines,
  activeRoute,
  selectedBusRoute,
  selectedLiveBus,
  selectedStationId,
  focusedStreetPoint,
}: {
  lines: MapLinePayload[];
  activeRoute: DoorToDoorPlan | null;
  selectedBusRoute: PmpmlRouteDetail | null;
  selectedLiveBus: LivePmpmlBus | null;
  selectedStationId?: string | null;
  focusedStreetPoint?: { lat: number; lng: number; label: string } | null;
}) {
  const map = useMap();

  const routeKey = activeRoute
    ? `${activeRoute.origin.coords.lat.toFixed(4)},${activeRoute.origin.coords.lng.toFixed(4)}->${activeRoute.destination.coords.lat.toFixed(4)},${activeRoute.destination.coords.lng.toFixed(4)}`
    : '';
  const busRouteKey = selectedBusRoute ? `${selectedBusRoute.routeNumber}:${selectedBusRoute.polyline.length}` : '';
  const busIdKey = selectedLiveBus ? selectedLiveBus.id : '';
  const streetKey = focusedStreetPoint ? `${focusedStreetPoint.lat.toFixed(4)},${focusedStreetPoint.lng.toFixed(4)}` : '';

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) return;

    if (activeRoute) {
      const bounds = new google.maps.LatLngBounds();
      bounds.extend(activeRoute.origin.coords);
      bounds.extend(activeRoute.destination.coords);
      if (activeRoute.metroLeg) {
        bounds.extend({
          lat: activeRoute.metroLeg.boardingStation.lat,
          lng: activeRoute.metroLeg.boardingStation.lng,
        });
        bounds.extend({
          lat: activeRoute.metroLeg.alightingStation.lat,
          lng: activeRoute.metroLeg.alightingStation.lng,
        });
      }
      map.fitBounds(bounds, 44);
      return;
    }

    if (selectedBusRoute && selectedBusRoute.polyline.length >= 2) {
      const bounds = new google.maps.LatLngBounds();
      for (const pt of selectedBusRoute.polyline) {
        bounds.extend(pt);
      }
      map.fitBounds(bounds, 40);
      return;
    }

    if (focusedStreetPoint) {
      map.panTo({ lat: focusedStreetPoint.lat, lng: focusedStreetPoint.lng });
      if ((map.getZoom() ?? 12) < 14) map.setZoom(14);
      return;
    }

    if (selectedLiveBus) {
      map.panTo({ lat: selectedLiveBus.lat, lng: selectedLiveBus.lng });
      if ((map.getZoom() ?? 12) < 14) map.setZoom(14);
      return;
    }

    if (selectedStationId) {
      for (const line of lines) {
        const st = line.stations.find((s) => s.id === selectedStationId);
        if (st) {
          map.panTo({ lat: st.lat, lng: st.lng });
          if ((map.getZoom() ?? 12) < 13) map.setZoom(13);
          break;
        }
      }
    }
  }, [map, lines, routeKey, busRouteKey, busIdKey, streetKey, selectedStationId]);

  return null;
}

export const TransitMap: React.FC<Props> = ({
  lines,
  lang,
  selectedStationId,
  onSelectStation,
  doorToDoorPlan,
  userLocation,
  alertPins = [],
  liveTrains = [],
  liveBuses = [],
  selectedLiveBus = null,
  onSelectBus,
  selectedBusRoute = null,
  focusedStreetPoint = null,
  mapTypeId = 'roadmap',
  mapsQuotaExceeded = false,
  showOnlyLiveBuses = false,
  onViewportChange,
  heightClass = 'h-[420px] sm:h-[520px]',
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const rawMapId = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || '').trim();
  const configuredMapId =
    rawMapId && rawMapId !== 'DEMO_MAP_ID' ? rawMapId : undefined;
  const activeRoute = doorToDoorPlan && doorToDoorPlan.status === 'ok' ? doorToDoorPlan : null;
  const boardingId = activeRoute?.metroLeg?.boardingStation.id ?? null;
  const alightingId = activeRoute?.metroLeg?.alightingStation.id ?? null;
  const topBus = activeRoute?.pmpmlOption.matches[0] ?? null;

  const [advancedMarkersReady, setAdvancedMarkersReady] = useState<boolean>(false);
  const useAdvancedMarkers = Boolean(configuredMapId) && advancedMarkersReady;

  const [anchorMarker, setAnchorMarker] = useState<AdvancedMarkerInstance | null>(null);
  const [infoTarget, setInfoTarget] = useState<InfoTarget | null>(null);

  const openInfo = useCallback((marker: AdvancedMarkerInstance | null, target: InfoTarget) => {
    setAnchorMarker(marker);
    setInfoTarget(target);
  }, []);

  const closeInfo = useCallback(() => {
    setInfoTarget(null);
    setAnchorMarker(null);
  }, []);

  const activeMetroSegment = useMemo<LatLng[] | null>(() => {
    if (!activeRoute?.metroLeg) return null;
    const { boardingStation, alightingStation } = activeRoute.metroLeg;
    if (boardingStation.line === alightingStation.line) {
      const lineObj = lines.find((l) => l.id === boardingStation.line);
      if (lineObj) {
        const bIdx = lineObj.stations.findIndex((s) => s.id === boardingStation.id);
        const aIdx = lineObj.stations.findIndex((s) => s.id === alightingStation.id);
        if (bIdx !== -1 && aIdx !== -1) {
          const slice =
            bIdx <= aIdx
              ? lineObj.stations.slice(bIdx, aIdx + 1)
              : lineObj.stations.slice(aIdx, bIdx + 1).reverse();
          return slice.map((s) => ({ lat: s.lat, lng: s.lng }));
        }
      }
    }
    return [
      { lat: boardingStation.lat, lng: boardingStation.lng },
      { lat: alightingStation.lat, lng: alightingStation.lng },
    ];
  }, [activeRoute, lines]);

  const autoPolyline = useMemo<LatLng[] | null>(() => {
    if (!activeRoute) return null;
    if (activeRoute.autoOption.routeGeometry && activeRoute.autoOption.routeGeometry.length >= 2) {
      return activeRoute.autoOption.routeGeometry.map(([lat, lng]) => ({ lat, lng }));
    }
    const startLat = activeRoute.metroLeg
      ? activeRoute.metroLeg.recommendedExit.coords.lat
      : activeRoute.origin.coords.lat;
    const startLng = activeRoute.metroLeg
      ? activeRoute.metroLeg.recommendedExit.coords.lng
      : activeRoute.origin.coords.lng;
    return [
      { lat: startLat, lng: startLng },
      activeRoute.destination.coords,
    ];
  }, [activeRoute]);

  const busWalkPolyline = useMemo<LatLng[] | null>(() => {
    if (!activeRoute || !topBus) return null;
    if (topBus.walkGeometry && topBus.walkGeometry.length >= 2) {
      return topBus.walkGeometry.map(([lat, lng]) => ({ lat, lng }));
    }
    return [topBus.dropStopCoords, activeRoute.destination.coords];
  }, [activeRoute, topBus]);

  const isFullBleed = heightClass.includes('h-full');

  if (!apiKey || mapsQuotaExceeded) {
    const pinkStations = lines.find((l) => l.id === 'pink')?.stations || lines[0]?.stations || [];
    return (
      <div
        className={`w-full ${heightClass} overflow-y-auto bg-[var(--cream)] p-3 flex flex-col gap-2.5 ${
          isFullBleed
            ? 'rounded-[22px] border border-[var(--line)]'
            : 'rounded-[var(--radius-lg)] border border-[var(--line)]'
        }`}
      >
        <div className="rounded-[16px] bg-[var(--pink-soft)] border border-[var(--pink)] px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-[var(--pink)]">
              Pune Corridor Live Feed (Google Maps {mapsQuotaExceeded ? 'Quota Reached' : 'Key Pending'})
            </div>
            <div className="text-[11px] font-semibold text-[var(--muted)]">
              {liveTrains.length} active trains · {liveBuses.length} live PMPML buses · {alertPins.length} exit alerts
            </div>
          </div>
          <TrainFront className="w-5 h-5 text-[var(--pink)] shrink-0" />
        </div>

        {liveBuses.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--green)]">
              Live PMPML Buses across Pune
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {liveBuses.slice(0, 10).map((bus) => (
                <button
                  key={bus.id}
                  type="button"
                  onClick={() => onSelectBus?.(bus)}
                  className="rounded-[12px] bg-[var(--white)] border border-[var(--line)] px-2.5 py-2 text-left hover:border-[var(--green)]"
                >
                  <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                    Bus {bus.routeNumber}
                  </div>
                  <div className="text-[10px] font-semibold text-[var(--muted)] truncate">
                    Next: {bus.nextStopName || bus.destinationName}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
            Pink Line Stations
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pinkStations.slice(0, 14).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onSelectStation?.(st.id, st.lineId)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  selectedStationId === st.id
                    ? 'bg-[var(--pink)] text-[var(--white)] border-[var(--pink)]'
                    : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
                }`}
              >
                {st.name[lang] || st.name.en}
                {st.status === 'CLOSED' ? ' (Closed)' : ''}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`w-full ${heightClass} overflow-hidden relative ${
        isFullBleed
          ? 'rounded-[22px] border border-[var(--line)] shadow-[var(--shadow-sm)]'
          : 'rounded-[var(--radius-lg)] border border-[var(--line)] shadow-[var(--shadow-sm)]'
      }`}
    >
      <APIProvider
        apiKey={apiKey}
        {...(configuredMapId ? { libraries: ['marker'] } : {})}
        language={lang}
        region="IN"
      >
        <GoogleMap
          {...(configuredMapId ? { mapId: configuredMapId } : {})}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={PUNE_CENTER}
          defaultZoom={12}
          minZoom={10}
          maxZoom={18}
          mapTypeId={mapTypeId}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          onMapCapabilitiesChanged={(ev) => {
            if (!configuredMapId) {
              setAdvancedMarkersReady(false);
              return;
            }
            const caps = ev.map.getMapCapabilities();
            setAdvancedMarkersReady(Boolean(caps?.isAdvancedMarkersAvailable));
          }}
          className="w-full h-full"
        >
          <MapViewportListener onViewportChange={onViewportChange} />

          <RoutePolylinesLayer
            lines={lines}
            activeRoute={activeRoute}
            activeMetroSegment={activeMetroSegment}
            autoPolyline={autoPolyline}
            busWalkPolyline={busWalkPolyline}
            selectedBusRoute={selectedBusRoute}
          />

          <MapCameraController
            lines={lines}
            activeRoute={activeRoute}
            selectedBusRoute={selectedBusRoute}
            selectedLiveBus={selectedLiveBus}
            selectedStationId={selectedStationId}
            focusedStreetPoint={focusedStreetPoint}
          />

          {/* 1. Metro Stations */}
          {!showOnlyLiveBuses &&
            lines.map((line) =>
              line.stations.map((station) => {
                const closed = station.status === 'CLOSED';
                const isRouteStop = station.id === boardingId || station.id === alightingId;
                const selected = selectedStationId === station.id || isRouteStop;
                const bgClass =
                  line.id === 'purple'
                    ? 'bg-[var(--violet)]'
                    : line.id === 'aqua'
                      ? 'bg-[var(--aqua-line)]'
                      : 'bg-[var(--pink)]';
                const pos = { lat: station.lat, lng: station.lng };

                return (
                  <TransitMapMarker
                    key={`${line.id}-${station.id}`}
                    position={pos}
                    zIndex={isRouteStop ? 40 : selected ? 30 : 12}
                    title={station.name[lang] || station.name.en}
                    useAdvancedMarker={useAdvancedMarkers}
                    onClickWithAnchor={(marker) => {
                      onSelectStation?.(station.id, line.id);
                      openInfo(marker, {
                        kind: 'station',
                        id: station.id,
                        title: station.name[lang] || station.name.en,
                        subtitle: closed
                          ? 'Station currently closed — auto-redirect active'
                          : isRouteStop
                            ? station.id === boardingId
                              ? 'Boarding Metro Station'
                              : 'Alighting Metro Station'
                            : `${line.name[lang] || line.name.en}`,
                        badge: closed ? 'CLOSED' : 'OPEN',
                        position: pos,
                      });
                    }}
                  >
                    <div
                      className={`rounded-full transition-transform ${
                        isRouteStop
                          ? `w-5 h-5 ${bgClass} border-[3px] border-[var(--white)] ring-2 ring-[var(--ink)] shadow-md`
                          : selected
                            ? `w-4 h-4 ${bgClass} border-2 border-[var(--white)] ring-2 ring-[var(--pink)] shadow-sm`
                            : closed
                              ? 'w-3.5 h-3.5 bg-[var(--white)] border-2 border-dashed border-[var(--muted)]'
                              : `w-3.5 h-3.5 ${bgClass} border-2 border-[var(--white)] shadow-sm`
                      }`}
                    />
                  </TransitMapMarker>
                );
              })
            )}

          {/* 2. Smooth 60fps Live Metro Trains with Animated Train Capsule + Direction Arrow */}
          {!showOnlyLiveBuses &&
            liveTrains.map((tr) => {
              const pos = { lat: tr.lat, lng: tr.lng };
              const lineBg = trainLineBgClass(tr.lineId);
              const lineBorder = trainLineBorderClass(tr.lineId);
              return (
                <SmoothVehicleOverlay
                  key={`train-${tr.id}`}
                  position={pos}
                  bearingDeg={tr.bearingDeg}
                  speedKmh={tr.speedKmh}
                  zIndex={50}
                  title={`${tr.directionLabel} · Next ${tr.nextStationName}`}
                  useAdvancedMarker={useAdvancedMarkers}
                  onClickWithAnchor={(marker) => {
                    onSelectStation?.(tr.nextStationId, tr.lineId);
                    openInfo(marker, {
                      kind: 'train',
                      id: tr.id,
                      title: `${tr.directionLabel}`,
                      subtitle: `Next: ${tr.nextStationName} (~${tr.etaMinutes} min · ${Math.round(tr.speedKmh)} km/h)`,
                      badge: tr.source === 'gtfs-rt' ? 'GTFS-RT LIVE' : 'METRO LIVE',
                      position: pos,
                    });
                  }}
                >
                  <div className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center pointer-events-auto">
                    <div
                      className={`px-2 py-1 rounded-full bg-[var(--navy)] text-[var(--white)] border-[2px] ${lineBorder} shadow-[var(--shadow-hard-small)] inline-flex items-center gap-1.5 text-[10px] font-extrabold whitespace-nowrap`}
                    >
                      <span className={`w-2 h-2 rounded-full ${lineBg} animate-pulse shrink-0`} />
                      <svg
                        width="16"
                        height="11"
                        viewBox="0 0 18 12"
                        fill="none"
                        aria-hidden="true"
                        className="shrink-0"
                      >
                        <rect x="1" y="1" width="16" height="9" rx="3.5" fill="var(--white)" />
                        <rect x="2.5" y="3" width="3.5" height="3" rx="0.8" fill="var(--navy)" />
                        <rect x="7" y="3" width="4" height="3" rx="0.8" fill="var(--navy)" />
                        <rect x="12" y="3" width="3" height="3" rx="0.8" fill="var(--navy)" />
                        <circle cx="4.5" cy="10.5" r="1.1" fill="var(--yellow)" />
                        <circle cx="13.5" cy="10.5" r="1.1" fill="var(--yellow)" />
                      </svg>
                      <span className="gt-num">{tr.etaMinutes} min</span>
                      <span
                        data-heading-arrow="true"
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full bg-[var(--white)]/15 flex items-center justify-center shrink-0"
                      >
                        <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
                          <path d="M5 0.8L8.8 8.8L5 6.8L1.2 8.8L5 0.8Z" fill="var(--yellow)" />
                        </svg>
                      </span>
                    </div>
                  </div>
                </SmoothVehicleOverlay>
              );
            })}

          {/* 3. Smooth 60fps Live PMPML Buses across Pune (Route Number on Top of Bus + Direction Arrow) */}
          {liveBuses.map((bus) => {
            const isSelectedBus = selectedLiveBus?.id === bus.id;
            const pos = { lat: bus.lat, lng: bus.lng };
            return (
              <SmoothVehicleOverlay
                key={`bus-${bus.id}`}
                position={pos}
                bearingDeg={bus.bearingDeg}
                speedKmh={bus.speedKmh}
                zIndex={isSelectedBus ? 66 : 45}
                title={`PMPML ${bus.routeNumber} → ${bus.destinationName}`}
                useAdvancedMarker={useAdvancedMarkers}
                onClickWithAnchor={(marker) => {
                  onSelectBus?.(bus);
                  openInfo(marker, {
                    kind: 'bus',
                    id: bus.id,
                    title: `PMPML ${bus.routeNumber} · ${bus.vehicleNumber}`,
                    subtitle: `Next: ${bus.nextStopName || 'En route'} → ${bus.destinationName}`,
                    badge:
                      bus.source === 'reclaim_live'
                        ? 'LIVE GPS'
                        : 'GTFS SCHEDULE',
                    position: pos,
                  });
                }}
              >
                <div className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center pointer-events-auto">
                  {/* Route Number Badge Mounted Clearly ON TOP of Bus */}
                  <span
                    className={`px-1.5 py-[1px] rounded-[6px] text-[10px] font-black leading-tight tracking-tight shadow-sm whitespace-nowrap mb-[2px] gt-num ${
                      isSelectedBus
                        ? 'bg-[var(--yellow)] text-[var(--ink)] border border-[var(--ink)]'
                        : 'bg-[var(--navy)] text-[var(--white)] border border-[var(--white)]/80'
                    }`}
                  >
                    {bus.routeNumber}
                  </span>

                  {/* Miniature Animated Bus Body + Rotated Bearing Arrow */}
                  <div className="relative flex items-center justify-center">
                    <div
                      className={`px-1.5 py-0.5 rounded-[7px] border shadow-md inline-flex items-center gap-1 transition-transform ${
                        isSelectedBus
                          ? 'bg-[var(--ink)] text-[var(--yellow)] border-[var(--yellow)] scale-110'
                          : 'bg-[var(--green)] text-[var(--white)] border-[var(--white)]'
                      }`}
                    >
                      <svg
                        width="15"
                        height="11"
                        viewBox="0 0 18 12"
                        fill="none"
                        aria-hidden="true"
                        className="shrink-0"
                      >
                        <rect
                          x="1"
                          y="1.5"
                          width="16"
                          height="8"
                          rx="2.2"
                          fill="currentColor"
                          fillOpacity="0.96"
                        />
                        <rect x="2.5" y="3" width="3.5" height="3" rx="0.6" fill="var(--navy)" />
                        <rect x="7" y="3" width="3.5" height="3" rx="0.6" fill="var(--navy)" />
                        <rect x="11.5" y="3" width="3.8" height="3" rx="0.6" fill="var(--navy)" />
                        <circle cx="4.5" cy="10.2" r="1.4" fill="var(--ink)" />
                        <circle cx="13.5" cy="10.2" r="1.4" fill="var(--ink)" />
                      </svg>
                      <span
                        data-heading-arrow="true"
                        aria-hidden="true"
                        className="w-3.5 h-3.5 rounded-full bg-[var(--ink)]/25 flex items-center justify-center shrink-0"
                      >
                        <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                          <path d="M5 0.8L8.8 8.8L5 6.8L1.2 8.8L5 0.8Z" fill="var(--yellow)" />
                        </svg>
                      </span>
                    </div>
                  </div>
                </div>
              </SmoothVehicleOverlay>
            );
          })}

          {/* 4. Selected PMPML Bus Route Stops */}
          {selectedBusRoute &&
            selectedBusRoute.stops.map((stop, idx) => (
              <TransitMapMarker
                key={`bus-stop-${stop.id}-${idx}`}
                position={{ lat: stop.lat, lng: stop.lng }}
                zIndex={27}
                title={stop.name}
                useAdvancedMarker={useAdvancedMarkers}
              >
                <div className="w-2.5 h-2.5 rounded-full bg-[var(--white)] border-2 border-[var(--green)] shadow-sm" />
              </TransitMapMarker>
            ))}

          {/* 5. User Live GPS Blue Dot */}
          {(activeRoute?.origin.coords || userLocation) && (
            <TransitMapMarker
              position={activeRoute?.origin.coords ?? userLocation!}
              zIndex={60}
              title={activeRoute?.origin.label || 'Your current location'}
              useAdvancedMarker={useAdvancedMarkers}
            >
              <div className="relative flex items-center justify-center w-7 h-7">
                <span className="absolute inset-0 rounded-full bg-[var(--blue)] opacity-25 animate-ping" />
                <span className="w-4 h-4 rounded-full bg-[var(--blue)] border-[2.5px] border-[var(--white)] shadow-md" />
              </div>
            </TransitMapMarker>
          )}

          {/* 6. Focused Street or Landmark Pin */}
          {focusedStreetPoint && (
            <TransitMapMarker
              position={{ lat: focusedStreetPoint.lat, lng: focusedStreetPoint.lng }}
              zIndex={58}
              title={focusedStreetPoint.label}
              useAdvancedMarker={useAdvancedMarkers}
              onClickWithAnchor={(marker) =>
                openInfo(marker, {
                  kind: 'place',
                  id: 'street-pin',
                  title: focusedStreetPoint.label,
                  subtitle: 'Selected Pune place',
                  badge: 'PLACE',
                  position: { lat: focusedStreetPoint.lat, lng: focusedStreetPoint.lng },
                })
              }
            >
              <div className="px-2 py-1 rounded-full bg-[var(--yellow)] text-[var(--ink)] border-2 border-[var(--ink)] shadow-md inline-flex items-center gap-1 text-[10px] font-extrabold whitespace-nowrap">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="max-w-[110px] truncate">{focusedStreetPoint.label}</span>
              </div>
            </TransitMapMarker>
          )}

          {/* 7. PMPML Bus Drop Stop Marker for Active Plan */}
          {topBus && (
            <TransitMapMarker
              position={topBus.dropStopCoords}
              zIndex={52}
              title={`Bus ${topBus.routeNumber} Drop: ${topBus.dropStopName}`}
              useAdvancedMarker={useAdvancedMarkers}
              onClickWithAnchor={(marker) =>
                openInfo(marker, {
                  kind: 'place',
                  id: 'bus-drop',
                  title: `Bus ${topBus.routeNumber} Drop`,
                  subtitle: `${topBus.dropStopName} (${topBus.walkToDestinationKm} km walk)`,
                  badge: 'BUS STOP',
                  position: topBus.dropStopCoords,
                })
              }
            >
              <div className="w-4 h-4 rounded-full bg-[var(--yellow)] border-2 border-[var(--ink)] shadow-sm" />
            </TransitMapMarker>
          )}

          {/* 8. Live 30-Minute Crowd Alert Pins */}
          {!showOnlyLiveBuses &&
            alertPins.map((pin) => {
              const pos = { lat: pin.lat, lng: pin.lng };
              return (
                <TransitMapMarker
                  key={`alert-${pin.id}`}
                  position={pos}
                  zIndex={55}
                  title={pin.summary}
                  useAdvancedMarker={useAdvancedMarkers}
                  onClickWithAnchor={(marker) => {
                    onSelectStation?.(pin.stationId, 'pink');
                    openInfo(marker, {
                      kind: 'alert',
                      id: pin.id,
                      title: pin.summary,
                      subtitle: `${pin.confirmations} riders verified · 30-min live report`,
                      badge: pin.problemType.replace('_', ' '),
                      position: pos,
                    });
                  }}
                >
                  <div
                    className={`px-1.5 py-0.5 rounded-full border-2 border-[var(--white)] shadow-md inline-flex items-center gap-0.5 text-[10px] font-extrabold whitespace-nowrap ${
                      pin.problemType === 'LIFT_BROKEN'
                        ? 'bg-[var(--orange)] text-[var(--ink)]'
                        : pin.problemType === 'BUS_LATE'
                          ? 'bg-[var(--green)] text-[var(--white)]'
                          : 'bg-[var(--red)] text-[var(--white)]'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>{pin.confirmations}</span>
                  </div>
                </TransitMapMarker>
              );
            })}

          {/* 9. Active Plan Final Destination Pin */}
          {activeRoute && (
            <TransitMapMarker
              position={activeRoute.destination.coords}
              zIndex={62}
              title={activeRoute.destination.name}
              useAdvancedMarker={useAdvancedMarkers}
              onClickWithAnchor={(marker) =>
                openInfo(marker, {
                  kind: 'place',
                  id: 'dest-pin',
                  title: activeRoute.destination.name,
                  subtitle: 'Final destination',
                  badge: 'GOAL',
                  position: activeRoute.destination.coords,
                })
              }
            >
              <div className="px-2 py-0.5 rounded-full bg-[var(--green)] text-[var(--white)] border-2 border-[var(--white)] shadow-md inline-flex items-center gap-1 text-[10px] font-extrabold whitespace-nowrap">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="max-w-[100px] truncate">{activeRoute.destination.name}</span>
              </div>
            </TransitMapMarker>
          )}

          {/* Anchored Google Maps InfoWindow */}
          {infoTarget && (!useAdvancedMarkers || Boolean(anchorMarker)) && (
            <InfoWindow
              {...(useAdvancedMarkers && anchorMarker
                ? { anchor: anchorMarker, pixelOffset: [0, -6] as [number, number] }
                : { position: infoTarget.position, pixelOffset: [0, -18] as [number, number] })}
              onCloseClick={closeInfo}
            >
              <div className="max-w-[210px] p-0.5 text-[var(--ink)]">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--pink)]">
                  {infoTarget.badge}
                </div>
                <div className="text-xs font-extrabold leading-snug mt-0.5">
                  {infoTarget.title}
                </div>
                <div className="text-[11px] font-semibold text-[var(--muted)] mt-0.5 leading-snug">
                  {infoTarget.subtitle}
                </div>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </APIProvider>
    </div>
  );
};
