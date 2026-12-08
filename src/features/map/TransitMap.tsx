import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, Bus, MapPin, TrainFront } from 'lucide-react';
import type { LiveTrainVehicleItem, MapTypeOption } from '../../context/AppContext';
import type { Lang } from '../../data/i18n';
import type {
  LivePmpmlBus,
  MapLinePayload,
  MapViewportBounds,
  PmpmlMapStop,
  PmpmlRouteDetail,
} from '../../lib/transitApi';
import { readTokenColor } from '../../lib/tokens';
import { formatDistance } from '../../lib/distance';
import { MapSkeleton } from '../../components/Skeletons';
import type { DoorToDoorPlan, LatLng, TopRouteMode } from '../../types/doorToDoor';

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
  selectedTopMode?: TopRouteMode;
  preferredFirstMile?: 'bus' | 'switch_bus' | 'auto';
  preferredLastMile?: 'walk' | 'bus' | 'switch_bus' | 'auto';
  selectedDirectBusIndex?: number;
  selectedJourneyIndex?: number;
  userLocation?: LatLng | null;
  userHeading?: number | null;
  isNavigating?: boolean;
  alertPins?: MapAlertPin[];
  liveTrains?: LiveTrainVehicleItem[];
  liveBuses?: LivePmpmlBus[];
  selectedLiveBus?: LivePmpmlBus | null;
  onSelectBus?: (bus: LivePmpmlBus | null) => void;
  selectedLiveTrain?: LiveTrainVehicleItem | null;
  onSelectTrain?: (train: LiveTrainVehicleItem | null) => void;
  selectedBusRoute?: PmpmlRouteDetail | null;
  pmpmlMapStops?: PmpmlMapStop[];
  selectedBusStop?: PmpmlMapStop | null;
  onSelectBusStop?: (stop: PmpmlMapStop | null) => void;
  onMapBackgroundClick?: () => void;
  focusedStreetPoint?: { lat: number; lng: number; label: string } | null;
  onSelectFocusedPlace?: () => void;
  stationFocusNonce?: number;
  recenterNonce?: number;
  mapTypeId?: MapTypeOption;
  mapsQuotaExceeded?: boolean;
  showOnlyLiveBuses?: boolean;
  onViewportChange?: (bounds: MapViewportBounds, center: LatLng, zoom: number) => void;
  heightClass?: string;
}

type AdvancedMarkerInstance = google.maps.marker.AdvancedMarkerElement;

const PUNE_CENTER: LatLng = { lat: 18.532, lng: 73.848 };

function tokenToCssVar(colorVar: string): string {
  return colorVar.startsWith('--') ? colorVar : `--${colorVar}`;
}

function shortestBearingDelta(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

interface CanvasPalette {
  green: string;
  greenHalo: string;
  navy: string;
  navyDeep: string;
  navySurface: string;
  yellow: string;
  orange: string;
  red: string;
  white: string;
  ink: string;
  pink: string;
  pinkMid: string;
  violet: string;
  aqua: string;
  blue: string;
  line: string;
  track: string;
}

function readCanvasPalette(): CanvasPalette {
  return {
    green: readTokenColor('--green') || 'rgb(10, 123, 74)',
    greenHalo: readTokenColor('--green-halo') || 'rgb(21, 153, 96)',
    navy: readTokenColor('--navy') || 'rgb(15, 27, 51)',
    navyDeep: readTokenColor('--navy-deep') || 'rgb(9, 18, 36)',
    navySurface: readTokenColor('--navy-surface') || 'rgb(24, 40, 72)',
    yellow: readTokenColor('--yellow') || 'rgb(247, 201, 72)',
    orange: readTokenColor('--orange') || 'rgb(217, 107, 0)',
    red: readTokenColor('--red') || 'rgb(217, 45, 32)',
    white: readTokenColor('--white') || 'rgb(255, 255, 255)',
    ink: readTokenColor('--ink') || 'rgb(22, 22, 34)',
    pink: readTokenColor('--pink') || 'rgb(214, 20, 110)',
    pinkMid: readTokenColor('--pink-mid') || 'rgb(236, 72, 153)',
    violet: readTokenColor('--violet') || 'rgb(91, 59, 224)',
    aqua: readTokenColor('--aqua-line') || 'rgb(56, 189, 248)',
    blue: readTokenColor('--nav-blue') || 'rgb(26, 86, 219)',
    line: readTokenColor('--line') || 'rgb(230, 224, 229)',
    track: readTokenColor('--track') || 'rgb(242, 239, 243)',
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function haversineKmFast(a: LatLng, b: LatLng): number {
  const latMid = ((a.lat + b.lat) * Math.PI) / 360;
  const dy = (b.lat - a.lat) * 111.32;
  const dx = (b.lng - a.lng) * 111.32 * Math.cos(latMid);
  return Math.hypot(dx, dy);
}

function segmentBearingDeg(a: LatLng, b: LatLng): number {
  const latMid = ((a.lat + b.lat) * Math.PI) / 360;
  const dy = b.lat - a.lat;
  const dx = (b.lng - a.lng) * Math.cos(latMid);
  const rad = Math.atan2(dx, dy);
  return ((rad * 180) / Math.PI + 360) % 360;
}

interface IndexedLineTrack {
  points: LatLng[];
  cumKm: number[];
  totalKm: number;
}

function buildIndexedTrack(stations: Array<{ lat: number; lng: number }>): IndexedLineTrack | null {
  if (stations.length < 2) return null;
  const points = stations.map((s) => ({ lat: s.lat, lng: s.lng }));
  const cumKm: number[] = [0];
  let acc = 0;
  for (let i = 1; i < points.length; i += 1) {
    acc += haversineKmFast(points[i - 1], points[i]);
    cumKm.push(acc);
  }
  return { points, cumKm, totalKm: acc };
}

function projectOntoTrack(
  track: IndexedLineTrack,
  pos: LatLng,
  headingDeg: number
): { alongKm: number; dirSign: 1 | -1 } {
  let bestDistSq = Infinity;
  let bestAlongKm = 0;
  let bestSegBearing = headingDeg;

  const cosLat = Math.cos((pos.lat * Math.PI) / 180);
  for (let i = 0; i < track.points.length - 1; i += 1) {
    const a = track.points[i];
    const b = track.points[i + 1];
    const ax = a.lng * cosLat;
    const ay = a.lat;
    const bx = b.lng * cosLat;
    const by = b.lat;
    const px = pos.lng * cosLat;
    const py = pos.lat;

    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq)) : 0;
    const projX = ax + abx * t;
    const projY = ay + aby * t;
    const dSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);

    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      const segLenKm = track.cumKm[i + 1] - track.cumKm[i];
      bestAlongKm = track.cumKm[i] + segLenKm * t;
      bestSegBearing = segmentBearingDeg(a, b);
    }
  }

  const angleDiff = Math.abs(shortestBearingDelta(bestSegBearing, headingDeg));
  const dirSign: 1 | -1 = angleDiff <= 90 ? 1 : -1;
  return { alongKm: bestAlongKm, dirSign };
}

function sampleTrackAtKm(
  track: IndexedLineTrack,
  alongKmRaw: number,
  dirSign: 1 | -1
): { lat: number; lng: number; bearingDeg: number } {
  const clamped = Math.max(0, Math.min(track.totalKm, alongKmRaw));
  let idx = 0;
  for (let i = 0; i < track.cumKm.length - 1; i += 1) {
    if (clamped >= track.cumKm[i] && clamped <= track.cumKm[i + 1]) {
      idx = i;
      break;
    }
  }
  const a = track.points[idx];
  const b = track.points[idx + 1] || a;
  const segLen = Math.max(1e-6, track.cumKm[idx + 1] - track.cumKm[idx]);
  const t = Math.max(0, Math.min(1, (clamped - track.cumKm[idx]) / segLen));
  const lat = a.lat + (b.lat - a.lat) * t;
  const lng = a.lng + (b.lng - a.lng) * t;
  const forwardBearing = segmentBearingDeg(a, b);
  const bearingDeg = dirSign === 1 ? forwardBearing : (forwardBearing + 180) % 360;
  return { lat, lng, bearingDeg };
}

interface Pt2 {
  x: number;
  y: number;
}

function fillQuad(
  ctx: CanvasRenderingContext2D,
  p0: Pt2,
  p1: Pt2,
  p2: Pt2,
  p3: Pt2,
  fill: string | CanvasGradient,
  stroke?: string,
  lineWidth = 0.7
) {
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/**
 * Draw an extruded 2.5D Isometric Oblique 3D Box at center (cx, cy) oriented along bearingDeg.
 * Produces authentic elevated architectural 3D vehicles (visible roof + visible side/front walls +
 * dark tinted windows + wheels + crisp black roof directional triangle) at every heading angle 0..360.
 */
function drawIsometricBus3D(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bearingDeg: number,
  scale: number,
  isAc: boolean,
  selected: boolean,
  p: CanvasPalette
) {
  const rad = (bearingDeg * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fy = -Math.cos(rad);
  const rx = Math.cos(rad);
  const ry = Math.sin(rad);

  const halfL = 16.5 * scale;
  const halfW = 5.4 * scale;
  const height = 8.4 * scale;

  const pt = (along: number, across: number, elev: number): Pt2 => ({
    x: cx + fx * along + rx * across,
    y: cy + fy * along + ry * across - elev,
  });

  // Base footprint corners (elev = 0)
  const bFL = pt(halfL, -halfW, 0);
  const bFR = pt(halfL, halfW, 0);
  const bRR = pt(-halfL, halfW, 0);
  const bRL = pt(-halfL, -halfW, 0);

  // Roof corners (elev = height)
  const tFL = pt(halfL, -halfW, height);
  const tFR = pt(halfL, halfW, height);
  const tRR = pt(-halfL, halfW, height);
  const tRL = pt(-halfL, -halfW, height);

  // 1. Soft 3D ground contact shadow (slightly offset down-right)
  const sOffX = 2.4 * scale;
  const sOffY = 2.8 * scale;
  fillQuad(
    ctx,
    { x: bFL.x + sOffX, y: bFL.y + sOffY },
    { x: bFR.x + sOffX, y: bFR.y + sOffY },
    { x: bRR.x + sOffX, y: bRR.y + sOffY },
    { x: bRL.x + sOffX, y: bRL.y + sOffY },
    'rgba(9, 18, 36, 0.24)'
  );

  // Color palette matching real PMPML Normal Green CNG & Pearl-White Olectra AC e-Bus
  const roofLight = isAc ? 'rgb(255, 255, 255)' : 'rgb(112, 214, 72)';
  const roofDark = isAc ? 'rgb(232, 238, 245)' : 'rgb(64, 178, 52)';
  const sideWallColor = isAc ? 'rgb(220, 228, 238)' : 'rgb(34, 134, 46)';
  const endWallColor = isAc ? 'rgb(206, 216, 228)' : 'rgb(26, 114, 40)';
  const edgeStroke = selected
    ? p.yellow
    : isAc
      ? 'rgba(30, 41, 59, 0.55)'
      : 'rgba(14, 72, 24, 0.65)';

  // Helper to draw side wall with realistic dark windows, yellow PMPML beltline & twin wheels
  const drawSideWall = (acrossSign: 1 | -1) => {
    const a = acrossSign * halfW;
    const cFrontB = pt(halfL, a, 0);
    const cRearB = pt(-halfL, a, 0);
    const cRearT = pt(-halfL, a, height);
    const cFrontT = pt(halfL, a, height);
    fillQuad(ctx, cFrontB, cRearB, cRearT, cFrontT, sideWallColor, edgeStroke, 0.75);

    // Lower dark chassis skirt
    fillQuad(
      ctx,
      pt(halfL * 0.96, a, 0),
      pt(-halfL * 0.96, a, 0),
      pt(-halfL * 0.96, a, height * 0.16),
      pt(halfL * 0.96, a, height * 0.16),
      'rgb(32, 38, 48)'
    );

    // Signature thin side beltline (yellow on normal green bus, emerald green on AC white e-Bus)
    fillQuad(
      ctx,
      pt(halfL * 0.94, a, height * 0.34),
      pt(-halfL * 0.94, a, height * 0.34),
      pt(-halfL * 0.94, a, height * 0.44),
      pt(halfL * 0.94, a, height * 0.44),
      isAc ? 'rgb(34, 177, 76)' : p.yellow
    );

    // Continuous dark tinted passenger window ribbon divided into crisp bays
    const winLow = height * 0.48;
    const winHigh = height * 0.86;
    const bays = 4;
    for (let i = 0; i < bays; i += 1) {
      const f0 = halfL * (0.82 - i * 0.43);
      const f1 = f0 - halfL * 0.35;
      fillQuad(
        ctx,
        pt(f0, a, winLow),
        pt(f1, a, winLow),
        pt(f1, a, winHigh),
        pt(f0, a, winHigh),
        'rgb(22, 32, 48)'
      );
    }

    // Two dark wheel arches along the bottom edge
    const wheelF = pt(halfL * 0.56, a, height * 0.08);
    const wheelR = pt(-halfL * 0.52, a, height * 0.08);
    ctx.fillStyle = 'rgb(15, 23, 42)';
    ctx.beginPath();
    ctx.arc(wheelF.x, wheelF.y, 1.85 * scale, 0, Math.PI * 2);
    ctx.arc(wheelR.x, wheelR.y, 1.85 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgb(148, 163, 184)';
    ctx.beginPath();
    ctx.arc(wheelF.x, wheelF.y, 0.75 * scale, 0, Math.PI * 2);
    ctx.arc(wheelR.x, wheelR.y, 0.75 * scale, 0, Math.PI * 2);
    ctx.fill();
  };

  // Helper to draw front face (windshield + headlights + bumper)
  const drawFrontFace = () => {
    fillQuad(ctx, bFL, bFR, tFR, tFL, endWallColor, edgeStroke, 0.75);
    // Panoramic dark windshield
    fillQuad(
      ctx,
      pt(halfL, -halfW * 0.84, height * 0.38),
      pt(halfL, halfW * 0.84, height * 0.38),
      pt(halfL, halfW * 0.84, height * 0.88),
      pt(halfL, -halfW * 0.84, height * 0.88),
      'rgb(18, 26, 42)'
    );
    // Twin bright LED headlights
    const hlL = pt(halfL, -halfW * 0.58, height * 0.22);
    const hlR = pt(halfL, halfW * 0.58, height * 0.22);
    ctx.fillStyle = p.yellow;
    ctx.beginPath();
    ctx.arc(hlL.x, hlL.y, 1.1 * scale, 0, Math.PI * 2);
    ctx.arc(hlR.x, hlR.y, 1.1 * scale, 0, Math.PI * 2);
    ctx.fill();
  };

  // Helper to draw rear face (rear glass + red tail lights)
  const drawRearFace = () => {
    fillQuad(ctx, bRR, bRL, tRL, tRR, endWallColor, edgeStroke, 0.75);
    fillQuad(
      ctx,
      pt(-halfL, halfW * 0.75, height * 0.48),
      pt(-halfL, -halfW * 0.75, height * 0.48),
      pt(-halfL, -halfW * 0.75, height * 0.84),
      pt(-halfL, halfW * 0.75, height * 0.84),
      'rgb(26, 36, 52)'
    );
    const tlL = pt(-halfL, -halfW * 0.62, height * 0.26);
    const tlR = pt(-halfL, halfW * 0.62, height * 0.26);
    ctx.fillStyle = p.red;
    ctx.beginPath();
    ctx.arc(tlL.x, tlL.y, 1.0 * scale, 0, Math.PI * 2);
    ctx.arc(tlR.x, tlR.y, 1.0 * scale, 0, Math.PI * 2);
    ctx.fill();
  };

  // 2. Render only the viewer-facing vertical 3D walls (painter's algorithm)
  if (ry > 0.02) drawSideWall(1);
  if (ry < -0.02) drawSideWall(-1);
  if (fy > 0.02) drawFrontFace();
  if (fy < -0.02) drawRearFace();

  // 3. Elevated 3D Roof Deck
  const roofGrad = ctx.createLinearGradient(tRL.x, tRL.y, tFR.x, tFR.y);
  roofGrad.addColorStop(0, roofDark);
  roofGrad.addColorStop(1, roofLight);
  fillQuad(ctx, tFL, tFR, tRR, tRL, roofGrad, edgeStroke, selected ? 1.8 : 0.85);

  if (isAc) {
    // Signature White Olectra AC e-Bus raised rooftop HVAC/battery cowling pod
    const podElev = height + 1.5 * scale;
    fillQuad(
      ctx,
      pt(halfL * 0.22, -halfW * 0.64, podElev),
      pt(halfL * 0.22, halfW * 0.64, podElev),
      pt(-halfL * 0.52, halfW * 0.64, podElev),
      pt(-halfL * 0.52, -halfW * 0.64, podElev),
      'rgb(42, 52, 68)',
      'rgb(255, 255, 255)',
      0.7
    );
    // Green trim strip on rear of white AC roof
    fillQuad(
      ctx,
      pt(-halfL * 0.64, -halfW * 0.58, height + 0.3 * scale),
      pt(-halfL * 0.64, halfW * 0.58, height + 0.3 * scale),
      pt(-halfL * 0.82, halfW * 0.58, height + 0.3 * scale),
      pt(-halfL * 0.82, -halfW * 0.58, height + 0.3 * scale),
      'rgb(34, 177, 76)'
    );
  } else {
    // Subtle sunlit CNG roof hatch on normal green bus
    fillQuad(
      ctx,
      pt(-halfL * 0.12, -halfW * 0.52, height + 0.4 * scale),
      pt(-halfL * 0.12, halfW * 0.52, height + 0.4 * scale),
      pt(-halfL * 0.56, halfW * 0.52, height + 0.4 * scale),
      pt(-halfL * 0.56, -halfW * 0.52, height + 0.4 * scale),
      'rgba(255, 255, 255, 0.24)'
    );
  }

  // Clean authentic Pune PMPML roof finish (directional arrow & route number sit in the refined side callout)
}

/**
 * Draw an extruded 2.5D Isometric 3-Car Articulated Pune Metro Trainset (Blue Aqua, Purple, Pink).
 * Cars are painter-sorted back-to-front by screen Y so 3D depth occlusion is accurate at all angles.
 */
function drawIsometricMetro3D(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bearingDeg: number,
  scale: number,
  lineId: LiveTrainVehicleItem['lineId'],
  selected: boolean,
  p: CanvasPalette
) {
  const rad = (bearingDeg * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fy = -Math.cos(rad);
  const rx = Math.cos(rad);
  const ry = Math.sin(rad);

  const carHalfL = 8.4 * scale;
  const carGap = 2.0 * scale;
  const carStride = carHalfL * 2 + carGap;
  const halfW = 5.1 * scale;
  const height = 7.8 * scale;

  // Unified signature Pink Pune Metro trainset livery across every corridor
  void lineId;
  const corridorMain = 'rgb(214, 20, 110)';
  const corridorSide = 'rgb(168, 16, 88)';
  const edgeStroke = selected ? p.yellow : 'rgba(15, 23, 42, 0.65)';

  // 3 articulated coaches: +1 (lead), 0 (center), -1 (rear). Sort back-to-front by screen Y!
  const carIndices: Array<1 | 0 | -1> = [1, 0, -1];
  carIndices.sort((a, b) => a * fy - b * fy);

  for (const idx of carIndices) {
    const offsetAlong = idx * carStride;
    const carCx = cx + fx * offsetAlong;
    const carCy = cy + fy * offsetAlong;

    const pt = (along: number, across: number, elev: number): Pt2 => ({
      x: carCx + fx * along + rx * across,
      y: carCy + fy * along + ry * across - elev,
    });

    const bFL = pt(carHalfL, -halfW, 0);
    const bFR = pt(carHalfL, halfW, 0);
    const bRR = pt(-carHalfL, halfW, 0);
    const bRL = pt(-carHalfL, -halfW, 0);

    const tFL = pt(carHalfL, -halfW, height);
    const tFR = pt(carHalfL, halfW, height);
    const tRR = pt(-carHalfL, halfW, height);
    const tRL = pt(-carHalfL, -halfW, height);

    // Viaduct ground drop shadow
    const shX = 2.2 * scale;
    const shY = 3.0 * scale;
    fillQuad(
      ctx,
      { x: bFL.x + shX, y: bFL.y + shY },
      { x: bFR.x + shX, y: bFR.y + shY },
      { x: bRR.x + shX, y: bRR.y + shY },
      { x: bRL.x + shX, y: bRL.y + shY },
      'rgba(9, 18, 36, 0.28)'
    );

    // Side wall renderer (metallic lower body + bold corridor livery stripe + sleek Metro windows)
    const drawCoachSide = (acrossSign: 1 | -1) => {
      const a = acrossSign * halfW;
      fillQuad(
        ctx,
        pt(carHalfL, a, 0),
        pt(-carHalfL, a, 0),
        pt(-carHalfL, a, height),
        pt(carHalfL, a, height),
        'rgb(226, 232, 240)',
        edgeStroke,
        0.7
      );
      // Vibrant corridor color side swoosh band (Purple / Blue Aqua / Pink)
      fillQuad(
        ctx,
        pt(carHalfL, a, height * 0.14),
        pt(-carHalfL, a, height * 0.14),
        pt(-carHalfL, a, height * 0.44),
        pt(carHalfL, a, height * 0.44),
        corridorSide
      );
      // Continuous dark panoramic Metro coach windows
      fillQuad(
        ctx,
        pt(carHalfL * 0.84, a, height * 0.48),
        pt(-carHalfL * 0.84, a, height * 0.48),
        pt(-carHalfL * 0.84, a, height * 0.84),
        pt(carHalfL * 0.84, a, height * 0.84),
        'rgb(18, 26, 44)'
      );
    };

    if (ry > 0.02) drawCoachSide(1);
    if (ry < -0.02) drawCoachSide(-1);

    // End faces
    if (fy > 0.02) {
      fillQuad(
        ctx,
        bFL,
        bFR,
        tFR,
        tFL,
        idx === 1 ? 'rgb(20, 28, 44)' : 'rgb(34, 42, 58)',
        edgeStroke,
        0.7
      );
      if (idx === 1) {
        // Leading aerodynamic cab nose stripe + warm twin LED headlights
        fillQuad(
          ctx,
          pt(carHalfL, -halfW * 0.85, height * 0.08),
          pt(carHalfL, halfW * 0.85, height * 0.08),
          pt(carHalfL, halfW * 0.85, height * 0.28),
          pt(carHalfL, -halfW * 0.85, height * 0.28),
          corridorMain
        );
        const h1 = pt(carHalfL, -halfW * 0.52, height * 0.24);
        const h2 = pt(carHalfL, halfW * 0.52, height * 0.24);
        ctx.fillStyle = p.yellow;
        ctx.beginPath();
        ctx.arc(h1.x, h1.y, 1.15 * scale, 0, Math.PI * 2);
        ctx.arc(h2.x, h2.y, 1.15 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (fy < -0.02) {
      fillQuad(
        ctx,
        bRR,
        bRL,
        tRL,
        tRR,
        idx === -1 ? 'rgb(20, 28, 44)' : 'rgb(34, 42, 58)',
        edgeStroke,
        0.7
      );
      if (idx === -1) {
        const t1 = pt(-carHalfL, -halfW * 0.52, height * 0.26);
        const t2 = pt(-carHalfL, halfW * 0.52, height * 0.26);
        ctx.fillStyle = p.red;
        ctx.beginPath();
        ctx.arc(t1.x, t1.y, 1.0 * scale, 0, Math.PI * 2);
        ctx.arc(t2.x, t2.y, 1.0 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Elevated Pearlescent Silver-White Metro Roof Deck + bold corridor livery roof edges
    const roofGrad = ctx.createLinearGradient(tRL.x, tRL.y, tFR.x, tFR.y);
    roofGrad.addColorStop(0, 'rgb(226, 232, 240)');
    roofGrad.addColorStop(0.5, 'rgb(255, 255, 255)');
    roofGrad.addColorStop(1, 'rgb(212, 220, 232)');
    fillQuad(ctx, tFL, tFR, tRR, tRL, roofGrad, edgeStroke, selected ? 1.8 : 0.8);

    // Bold corridor color accent ribbons along both roof borders (immediately identifies Blue / Purple / Pink!)
    fillQuad(
      ctx,
      pt(carHalfL * 0.94, -halfW * 0.92, height + 0.15 * scale),
      pt(carHalfL * 0.94, -halfW * 0.52, height + 0.15 * scale),
      pt(-carHalfL * 0.94, -halfW * 0.52, height + 0.15 * scale),
      pt(-carHalfL * 0.94, -halfW * 0.92, height + 0.15 * scale),
      corridorMain
    );
    fillQuad(
      ctx,
      pt(carHalfL * 0.94, halfW * 0.52, height + 0.15 * scale),
      pt(carHalfL * 0.94, halfW * 0.92, height + 0.15 * scale),
      pt(-carHalfL * 0.94, halfW * 0.92, height + 0.15 * scale),
      pt(-carHalfL * 0.94, halfW * 0.52, height + 0.15 * scale),
      corridorMain
    );

    // Center coach rooftop HVAC / pantograph detail
    if (idx === 0) {
      fillQuad(
        ctx,
        pt(carHalfL * 0.42, -halfW * 0.36, height + 0.9 * scale),
        pt(carHalfL * 0.42, halfW * 0.36, height + 0.9 * scale),
        pt(-carHalfL * 0.42, halfW * 0.36, height + 0.9 * scale),
        pt(-carHalfL * 0.42, -halfW * 0.36, height + 0.9 * scale),
        'rgb(51, 65, 85)',
        'rgb(255, 255, 255)',
        0.55
      );
    }

    // Leading cab dark aerodynamic windshield cap (clean rooftop — direction arrow sits in front of the parallel distance badge)
    if (idx === 1) {
      fillQuad(
        ctx,
        pt(carHalfL * 0.96, -halfW * 0.72, height + 0.25 * scale),
        pt(carHalfL * 0.96, halfW * 0.72, height + 0.25 * scale),
        pt(carHalfL * 0.54, halfW * 0.72, height + 0.25 * scale),
        pt(carHalfL * 0.54, -halfW * 0.72, height + 0.25 * scale),
        'rgb(15, 23, 42)'
      );
    }
  }
}

interface BusMotionState {
  fromLat: number;
  fromLng: number;
  fromBearing: number;
  toLat: number;
  toLng: number;
  toBearing: number;
  curLat: number;
  curLng: number;
  curBearing: number;
  rawLat: number;
  rawLng: number;
  fixEpochSec?: number;
  nextStopCoords?: LatLng;
  speedKmh: number;
  isStationary: boolean;
  blendMs: number;
  changedAtMs: number;
  lastSeenAtMs: number;
}

interface TrainMotionState {
  lineId: LiveTrainVehicleItem['lineId'];
  fromAlongKm: number;
  toAlongKm: number;
  curAlongKm: number;
  dirSign: 1 | -1;
  speedKmh: number;
  changedAtMs: number;
  // Fallback when track polyline not loaded yet
  curLat: number;
  curLng: number;
  curBearing: number;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  toBearing: number;
}

interface RotatedHitBox {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  angle: number;
}

interface RenderedScreenHit {
  kind: 'bus' | 'train';
  x: number;
  y: number;
  selected: boolean;
  bodyBox: RotatedHitBox;
  calloutBox?: RotatedHitBox;
  bus?: LivePmpmlBus;
  train?: LiveTrainVehicleItem;
}

function pointDistToRotatedBox(px: number, py: number, box: RotatedHitBox): number {
  const dx = px - box.cx;
  const dy = py - box.cy;
  const cos = Math.cos(-box.angle);
  const sin = Math.sin(-box.angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  const ex = Math.max(0, Math.abs(lx) - box.halfW);
  const ey = Math.max(0, Math.abs(ly) - box.halfH);
  return Math.hypot(ex, ey);
}

/**
 * High-performance single-canvas Google Maps OverlayView mounted in `floatPane` (ABOVE all polylines)
 * rendering 2.5D Isometric 3D PMPML buses and 3-Car Pune Metro trains continuously at 60fps.
 */
const CanvasVehiclesOverlay: React.FC<{
  lines: MapLinePayload[];
  lang: Lang;
  liveBuses: LivePmpmlBus[];
  liveTrains: LiveTrainVehicleItem[];
  selectedLiveBus: LivePmpmlBus | null;
  selectedLiveTrain: LiveTrainVehicleItem | null;
  showOnlyLiveBuses: boolean;
  onHitBus: (bus: LivePmpmlBus) => void;
  onHitTrain: (train: LiveTrainVehicleItem) => void;
  onBackgroundClick?: () => void;
}> = ({
  lines,
  lang,
  liveBuses,
  liveTrains,
  selectedLiveBus,
  selectedLiveTrain,
  showOnlyLiveBuses,
  onHitBus,
  onHitTrain,
  onBackgroundClick,
}) => {
  const map = useMap();

  const indexedTracks = useMemo(() => {
    const result: Record<string, IndexedLineTrack | null> = {};
    for (const line of lines) {
      const pts =
        line.corridorPath && line.corridorPath.length >= 2 ? line.corridorPath : line.stations;
      result[line.id] = buildIndexedTrack(pts);
    }
    return result;
  }, [lines]);

  const dataRef = useRef({
    indexedTracks,
    lang,
    liveBuses,
    liveTrains,
    selectedLiveBus,
    selectedLiveTrain,
    showOnlyLiveBuses,
    onHitBus,
    onHitTrain,
    onBackgroundClick,
  });
  dataRef.current = {
    indexedTracks,
    lang,
    liveBuses,
    liveTrains,
    selectedLiveBus,
    selectedLiveTrain,
    showOnlyLiveBuses,
    onHitBus,
    onHitTrain,
    onBackgroundClick,
  };

  const busMotionRef = useRef<Map<string, BusMotionState>>(new Map());
  const trainMotionRef = useRef<Map<string, TrainMotionState>>(new Map());
  const hitsRef = useRef<RenderedScreenHit[]>([]);

  // Update PMPML bus continuous interpolation targets without freezing on identical GPS polls
  useEffect(() => {
    const now = performance.now();
    const store = busMotionRef.current;
    const seen = new Set<string>();

    for (const bus of liveBuses) {
      seen.add(bus.id);
      const busRawLat = bus.rawLat ?? bus.lat;
      const busRawLng = bus.rawLng ?? bus.lng;
      const busStationary = Boolean(bus.isStationary) || bus.speedKmh <= 2;
      const prev = store.get(bus.id);
      if (!prev) {
        const initBearing =
          bus.bearingDeg ||
          (bus.nextStopCoords
            ? segmentBearingDeg({ lat: bus.lat, lng: bus.lng }, bus.nextStopCoords)
            : 0);
        store.set(bus.id, {
          fromLat: bus.lat,
          fromLng: bus.lng,
          fromBearing: initBearing,
          toLat: bus.lat,
          toLng: bus.lng,
          toBearing: initBearing,
          curLat: bus.lat,
          curLng: bus.lng,
          curBearing: initBearing,
          rawLat: busRawLat,
          rawLng: busRawLng,
          fixEpochSec: bus.fixEpochSec,
          nextStopCoords: bus.nextStopCoords,
          speedKmh: busStationary ? 0 : bus.speedKmh > 2 ? bus.speedKmh : 18,
          isStationary: busStationary,
          blendMs: 850,
          changedAtMs: now,
          lastSeenAtMs: now,
        });
        continue;
      }

      prev.lastSeenAtMs = now;
      prev.nextStopCoords = bus.nextStopCoords ?? prev.nextStopCoords;

      const targetMoved =
        Math.abs(bus.lat - prev.toLat) > 5e-6 || Math.abs(bus.lng - prev.toLng) > 5e-6;
      const rawCoordsChanged =
        Math.abs(busRawLat - prev.rawLat) > 1e-6 || Math.abs(busRawLng - prev.rawLng) > 1e-6;
      const fixEpochChanged =
        typeof bus.fixEpochSec === 'number' &&
        typeof prev.fixEpochSec === 'number' &&
        bus.fixEpochSec !== prev.fixEpochSec;
      const stationaryChanged = busStationary !== prev.isStationary;

      if (!targetMoved && !rawCoordsChanged && !fixEpochChanged && !stationaryChanged) {
        if (busStationary) {
          prev.speedKmh = 0;
          prev.isStationary = true;
        }
        continue;
      }

      const jumpKm = haversineKmFast(
        { lat: prev.curLat, lng: prev.curLng },
        { lat: bus.lat, lng: bus.lng }
      );
      const rawStepKm = haversineKmFast(
        { lat: prev.rawLat, lng: prev.rawLng },
        { lat: busRawLat, lng: busRawLng }
      );
      const elapsedSec = Math.max(0.8, (now - prev.changedAtMs) / 1000);
      const derivedBearing =
        bus.bearingDeg > 0
          ? bus.bearingDeg
          : rawStepKm > 0.012
            ? segmentBearingDeg({ lat: prev.rawLat, lng: prev.rawLng }, { lat: busRawLat, lng: busRawLng })
            : prev.toBearing;

      if (jumpKm > 1.5) {
        prev.fromLat = bus.lat;
        prev.fromLng = bus.lng;
        prev.curLat = bus.lat;
        prev.curLng = bus.lng;
        prev.fromBearing = derivedBearing;
        prev.curBearing = derivedBearing;
      } else {
        prev.fromLat = prev.curLat;
        prev.fromLng = prev.curLng;
        prev.fromBearing = prev.curBearing;
      }

      prev.rawLat = busRawLat;
      prev.rawLng = busRawLng;
      prev.fixEpochSec = bus.fixEpochSec;
      prev.toLat = bus.lat;
      prev.toLng = bus.lng;
      prev.toBearing = derivedBearing;
      prev.isStationary = busStationary;
      const observedSpeed = rawStepKm > 0.008 ? (rawStepKm / Math.max(2, elapsedSec)) * 3600 : 0;
      prev.speedKmh = busStationary
        ? 0
        : bus.speedKmh > 2
          ? bus.speedKmh
          : observedSpeed > 3
            ? Math.min(48, Math.max(10, observedSpeed))
            : prev.speedKmh > 2
              ? prev.speedKmh
              : 18;
      // Fast forward-looking convergence (650–1100ms) eliminates multi-second trailing behind real bus
      prev.blendMs = jumpKm > 0.15 ? 1100 : 850;
      prev.changedAtMs = now;
    }

    // Keep recently seen buses for a 6.5s grace period so zooming/panning never pops or teleports them
    for (const [key, entry] of store.entries()) {
      if (!seen.has(key) && now - entry.lastSeenAtMs > 6500) {
        store.delete(key);
      }
    }
  }, [liveBuses]);

  // Update Pune Metro train polyline-snapped continuous motion targets
  useEffect(() => {
    const now = performance.now();
    const store = trainMotionRef.current;
    const seen = new Set<string>();

    for (const tr of liveTrains) {
      seen.add(tr.id);
      const track = indexedTracks[tr.lineId];
      const proj = track ? projectOntoTrack(track, { lat: tr.lat, lng: tr.lng }, tr.bearingDeg) : null;
      const isNightParked =
        tr.speedKmh <= 0 &&
        tr.status === 'STOPPED_AT' &&
        (tr.distanceToNextKm ?? 0) === 0;
      const effectiveSpeed = isNightParked ? 0 : Math.max(24, tr.speedKmh || 34);
      const prev = store.get(tr.id);

      if (!prev) {
        const along = proj?.alongKm ?? 0;
        store.set(tr.id, {
          lineId: tr.lineId,
          fromAlongKm: along,
          toAlongKm: along,
          curAlongKm: along,
          dirSign: proj?.dirSign ?? 1,
          speedKmh: effectiveSpeed,
          changedAtMs: now,
          curLat: tr.lat,
          curLng: tr.lng,
          curBearing: tr.bearingDeg,
          fromLat: tr.lat,
          fromLng: tr.lng,
          toLat: tr.lat,
          toLng: tr.lng,
          toBearing: tr.bearingDeg,
        });
        continue;
      }

      if (isNightParked) {
        prev.fromLat = tr.lat;
        prev.fromLng = tr.lng;
        prev.toLat = tr.lat;
        prev.toLng = tr.lng;
        prev.curLat = tr.lat;
        prev.curLng = tr.lng;
        prev.curBearing = tr.bearingDeg;
        prev.toBearing = tr.bearingDeg;
        if (proj) {
          prev.fromAlongKm = proj.alongKm;
          prev.toAlongKm = proj.alongKm;
          prev.curAlongKm = proj.alongKm;
          prev.dirSign = proj.dirSign;
        }
        prev.lineId = tr.lineId;
        prev.speedKmh = 0;
        prev.changedAtMs = now;
        continue;
      }

      if (proj) {
        const jumpKm = Math.abs(proj.alongKm - prev.curAlongKm);
        if (jumpKm > 2.5 || prev.lineId !== tr.lineId) {
          prev.fromAlongKm = proj.alongKm;
          prev.curAlongKm = proj.alongKm;
        } else {
          prev.fromAlongKm = prev.curAlongKm;
        }
        prev.toAlongKm = proj.alongKm;
        prev.dirSign = proj.dirSign;
      } else {
        prev.fromLat = prev.curLat;
        prev.fromLng = prev.curLng;
        prev.toLat = tr.lat;
        prev.toLng = tr.lng;
        prev.toBearing = tr.bearingDeg;
      }
      prev.lineId = tr.lineId;
      prev.speedKmh = effectiveSpeed;
      prev.changedAtMs = now;
    }

    for (const key of store.keys()) {
      if (!seen.has(key)) store.delete(key);
    }
  }, [liveTrains, indexedTracks]);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.OverlayView) return;

    const palette = readCanvasPalette();
    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '2';

    let overlay: google.maps.OverlayView | null = null;
    let mapDivWidth = 0;
    let mapDivHeight = 0;

    class SingleCanvasOverlay extends google.maps.OverlayView {
      onAdd() {
        const panes = this.getPanes();
        // Mount in overlayMouseTarget (BELOW floatPane InfoWindows, ABOVE overlayLayer polylines)
        // so moving 3D vehicles NEVER bleed through open station/bus/train InfoWindow popups!
        if (panes?.overlayMouseTarget) {
          panes.overlayMouseTarget.insertBefore(canvas, panes.overlayMouseTarget.firstChild);
        } else if (panes?.markerLayer) {
          panes.markerLayer.insertBefore(canvas, panes.markerLayer.firstChild);
        } else if (panes?.overlayLayer) {
          panes.overlayLayer.appendChild(canvas);
        }
      }
      draw() {
        renderFrame(performance.now());
      }
      onRemove() {
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      }
    }

    const advanceBus = (id: string, nowMs: number): BusMotionState | undefined => {
      const m = busMotionRef.current.get(id);
      if (!m) return undefined;
      const elapsedMs = Math.max(0, nowMs - m.changedAtMs);
      const elapsedSec = elapsedMs / 1000;
      const blendMs = Math.max(500, m.blendMs);
      const t = Math.min(1, elapsedMs / blendMs);
      const easeT = 1 - (1 - t) * (1 - t);

      // Compute forward-moving target along road bearing with signal & bus-stop guards
      let targetLat = m.toLat;
      let targetLng = m.toLng;
      let activeBearing = m.toBearing;

      if (!m.isStationary && m.speedKmh > 2 && elapsedSec > 0) {
        // Linear over 0-4s between WebSocket frames, smoothly damped up to 10s max (~80m cap)
        const effectiveSec =
          elapsedSec <= 4 ? elapsedSec : 4 + 6 * (1 - Math.exp(-(elapsedSec - 4) / 6));
        const cruiseSpeedKmh = Math.min(48, Math.max(6, m.speedKmh));
        let distKm = Math.min(0.08, (cruiseSpeedKmh / 3600) * effectiveSec);

        if (m.nextStopCoords) {
          const toNextKm = haversineKmFast({ lat: m.toLat, lng: m.toLng }, m.nextStopCoords);
          if (toNextKm > 0.015 && toNextKm < 2.5) {
            const stopBearing = segmentBearingDeg({ lat: m.toLat, lng: m.toLng }, m.nextStopCoords);
            if (Math.abs(shortestBearingDelta(m.toBearing, stopBearing)) < 75) {
              activeBearing = stopBearing;
            }
            // Bus-Stop Guard: clamp ~15m before next stop bay
            distKm = Math.min(distKm, Math.max(0, toNextKm - 0.015));
          } else if (toNextKm <= 0.015) {
            distKm = 0;
          }
        }

        if (distKm > 0) {
          const rad = (activeBearing * Math.PI) / 180;
          targetLat += (distKm * Math.cos(rad)) / 111.32;
          targetLng +=
            (distKm * Math.sin(rad)) /
            (111.32 * Math.max(0.2, Math.cos((targetLat * Math.PI) / 180)));
        }
      }

      // Blend from previous screen position INTO the moving forward target (zero trailing lag)
      const lat = m.fromLat + (targetLat - m.fromLat) * easeT;
      const lng = m.fromLng + (targetLng - m.fromLng) * easeT;

      const turnT = Math.min(1, elapsedMs / 550);
      const deltaB = shortestBearingDelta(m.fromBearing, activeBearing);
      m.curLat = lat;
      m.curLng = lng;
      m.curBearing = (m.fromBearing + deltaB * turnT + 360) % 360;
      return m;
    };

    const advanceTrain = (
      id: string,
      nowMs: number,
      tracks: Record<string, IndexedLineTrack | null>
    ): TrainMotionState | undefined => {
      const m = trainMotionRef.current.get(id);
      if (!m) return undefined;
      // Night parked terminal trains remain completely stationary
      if (m.speedKmh <= 0) {
        m.curLat = m.toLat;
        m.curLng = m.toLng;
        m.curBearing = m.toBearing;
        return m;
      }
      const elapsedSec = Math.max(0, (nowMs - m.changedAtMs) / 1000);
      const track = tracks[m.lineId];

      if (track && track.totalKm > 0.1) {
        // Blend smoothly to the latest server track coordinate over 2.5s AND keep advancing continuously
        // along the exact Metro track polyline at live velocity so trains NEVER pause!
        const blendT = Math.min(1, elapsedSec / 2.5);
        const targetAheadKm = m.toAlongKm + m.dirSign * (m.speedKmh / 3600) * Math.min(elapsedSec, 6);
        const blendedKm = m.fromAlongKm + (targetAheadKm - m.fromAlongKm) * blendT;
        const clampedKm = Math.max(0, Math.min(track.totalKm, blendedKm));
        m.curAlongKm = clampedKm;
        const sampled = sampleTrackAtKm(track, clampedKm, m.dirSign);
        m.curLat = sampled.lat;
        m.curLng = sampled.lng;
        m.curBearing = sampled.bearingDeg;
        return m;
      }

      const t = Math.min(1, elapsedSec / 2.5);
      m.curLat = m.fromLat + (m.toLat - m.fromLat) * t;
      m.curLng = m.fromLng + (m.toLng - m.fromLng) * t;
      m.curBearing = m.toBearing;
      return m;
    };

    /**
     * Draw an upright, parallel-aligned rectangular bus badge cleanly attached to the upper side flank
     * beside the bus body (never floating diagonally behind the tail, never sitting on the bus roof).
     */
    const drawBusSideCallout = (
      ctx: CanvasRenderingContext2D,
      routeNum: string,
      cx: number,
      cy: number,
      bearingDeg: number,
      scale: number,
      selected: boolean,
      isAc: boolean
    ) => {
      ctx.font = selected
        ? '800 10px "Plus Jakarta Sans", system-ui, sans-serif'
        : '800 9.5px "Plus Jakarta Sans", system-ui, sans-serif';
      const numWidth = Math.ceil(ctx.measureText(routeNum).width);
      const acTagW = isAc ? 17 : 0;
      const gap = 3.5;
      const padX = 5;
      const rectW = padX + numWidth + (isAc ? gap + acTagW : 0) + padX;
      const rectH = 16;
      const arrowSpan = 13;
      const arrowGap = 3;

      // Bus screen forward vector (fx, fy) and upright angle parallel to the bus body
      const rad = (bearingDeg * Math.PI) / 180;
      const fx = Math.sin(rad);
      const fy = -Math.cos(rad);
      let parallelAngle = Math.atan2(fy, fx);
      let arrowPointsLeft = false;
      if (parallelAngle > Math.PI / 2) {
        parallelAngle -= Math.PI;
        arrowPointsLeft = true;
      } else if (parallelAngle < -Math.PI / 2) {
        parallelAngle += Math.PI;
        arrowPointsLeft = true;
      }

      // Upper flank normal parallel to bus side (never overlapping the bus rooftop)
      let nx = Math.sin(parallelAngle);
      let ny = -Math.cos(parallelAngle);
      if (ny > 0.15 || (Math.abs(ny) <= 0.15 && nx < 0)) {
        nx = -nx;
        ny = -ny;
      }

      const busVisualOffset = (5.4 + 10.2) * scale;
      const anchorX = cx + nx * busVisualOffset;
      const anchorY = cy - 4.8 * scale + ny * busVisualOffset;

      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.rotate(parallelAngle);

      const totalW = rectW + arrowGap + arrowSpan;
      const startX = -totalW / 2;
      const bx = arrowPointsLeft ? startX + arrowSpan + arrowGap : startX;
      const by = -rectH / 2;

      // Crisp micro-shadow under route number rectangle
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      drawRoundedRectPath(ctx, bx + 0.5, by + 1.5, rectW, rectH, 5);
      ctx.fill();

      // Route number rectangle (parallel to bus upper flank)
      ctx.fillStyle = selected ? palette.pink : 'rgba(255, 255, 255, 0.97)';
      drawRoundedRectPath(ctx, bx, by, rectW, rectH, 5);
      ctx.fill();

      const accentColor = selected
        ? palette.pink
        : isAc
          ? 'rgb(29, 99, 216)'
          : 'rgb(21, 128, 61)';
      ctx.strokeStyle = selected
        ? palette.white
        : isAc
          ? 'rgba(29, 99, 216, 0.6)'
          : 'rgba(21, 128, 61, 0.62)';
      ctx.lineWidth = selected ? 1.4 : 1;
      ctx.stroke();

      // Bus route number text
      const textX = bx + padX;
      ctx.fillStyle = selected ? palette.white : 'rgb(15, 23, 42)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(routeNum, textX, by + rectH / 2 + 0.4);

      // Compact inline AC tag on AC e-Buses
      if (isAc) {
        const acX = textX + numWidth + gap;
        const acY = by + 2.5;
        const acH = rectH - 5;
        ctx.fillStyle = selected ? 'rgba(255, 255, 255, 0.24)' : 'rgba(29, 99, 216, 0.14)';
        drawRoundedRectPath(ctx, acX, acY, acTagW, acH, 3);
        ctx.fill();
        ctx.font = '800 7.5px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = selected ? palette.white : 'rgb(29, 99, 216)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('AC', acX + acTagW / 2, acY + acH / 2 + 0.2);
      }

      // Leading direction arrow positioned cleanly in front of the bus number rectangle
      const arrowCx = arrowPointsLeft
        ? startX + arrowSpan / 2
        : bx + rectW + arrowGap + arrowSpan / 2;
      const arrowCy = 0;

      ctx.fillStyle = selected ? palette.white : accentColor;
      ctx.beginPath();
      ctx.arc(arrowCx, arrowCy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = selected ? palette.pink : 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.save();
      ctx.translate(arrowCx, arrowCy);
      ctx.rotate(arrowPointsLeft ? -Math.PI / 2 : Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -3.3);
      ctx.lineTo(2.6, 2.2);
      ctx.lineTo(0, 1.0);
      ctx.lineTo(-2.6, 2.2);
      ctx.closePath();
      ctx.fillStyle = selected ? palette.pink : 'rgb(255, 255, 255)';
      ctx.fill();
      ctx.restore();

      ctx.restore();

      return {
        cx: anchorX,
        cy: anchorY,
        halfW: totalW / 2 + 12,
        halfH: rectH / 2 + 12,
        angle: parallelAngle,
      } as RotatedHitBox;
    };

    const drawMetroSideCallout = (
      ctx: CanvasRenderingContext2D,
      text: string,
      cx: number,
      cy: number,
      bearingDeg: number,
      scale: number,
      isParked: boolean,
      selected: boolean,
      bg: string,
      fg: string,
      border: string
    ) => {
      ctx.font = '800 10px "Plus Jakarta Sans", system-ui, sans-serif';
      const padX = 5.5;
      const textW = Math.ceil(ctx.measureText(text).width);
      const pillW = Math.ceil(textW + padX * 2);
      const pillH = 16;
      const arrowSpan = isParked ? 0 : 13;
      const arrowGap = isParked ? 0 : 3;

      // Train screen forward vector (fx, fy) and upright angle horizontally parallel to the train body
      const rad = (bearingDeg * Math.PI) / 180;
      const fx = Math.sin(rad);
      const fy = -Math.cos(rad);
      let parallelAngle = Math.atan2(fy, fx);
      let arrowPointsLeft = false;
      if (parallelAngle > Math.PI / 2) {
        parallelAngle -= Math.PI;
        arrowPointsLeft = true;
      } else if (parallelAngle < -Math.PI / 2) {
        parallelAngle += Math.PI;
        arrowPointsLeft = true;
      }

      // Anchor parallel beside the train's upper flank (NOT sitting on top of the rooftop)
      let nx = Math.sin(parallelAngle);
      let ny = -Math.cos(parallelAngle);
      if (ny > 0.15 || (Math.abs(ny) <= 0.15 && nx < 0)) {
        nx = -nx;
        ny = -ny;
      }

      const metroVisualOffset = (5.1 + 11.2) * scale;
      const anchorX = cx + nx * metroVisualOffset;
      const anchorY = cy - 5.0 * scale + ny * metroVisualOffset;

      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.rotate(parallelAngle);

      const totalW = pillW + arrowGap + arrowSpan;
      const startX = -totalW / 2;
      const px = arrowPointsLeft ? startX + arrowSpan + arrowGap : startX;
      const py = -pillH / 2;

      // Soft shadow beneath distance rectangle
      ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
      drawRoundedRectPath(ctx, px + 0.5, py + 1.5, pillW, pillH, 5);
      ctx.fill();

      // Distance / meter rectangle parallel to the train flank
      ctx.fillStyle = bg;
      drawRoundedRectPath(ctx, px, py, pillW, pillH, 5);
      ctx.fill();
      ctx.lineWidth = selected ? 1.3 : 1;
      ctx.strokeStyle = border;
      ctx.stroke();

      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + pillW / 2, py + pillH / 2 + 0.4);

      // Leading direction arrow placed cleanly in front of the distance rectangle (never on the rooftop)
      if (!isParked) {
        const arrowCx = arrowPointsLeft
          ? startX + arrowSpan / 2
          : px + pillW + arrowGap + arrowSpan / 2;
        const arrowCy = 0;

        ctx.fillStyle = selected ? palette.ink : 'rgb(15, 23, 42)';
        ctx.beginPath();
        ctx.arc(arrowCx, arrowCy, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = selected ? palette.yellow : 'rgba(255, 255, 255, 0.95)';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        ctx.save();
        ctx.translate(arrowCx, arrowCy);
        ctx.rotate(arrowPointsLeft ? -Math.PI / 2 : Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, -3.4);
        ctx.lineTo(2.7, 2.2);
        ctx.lineTo(0, 1.0);
        ctx.lineTo(-2.7, 2.2);
        ctx.closePath();
        ctx.fillStyle = selected ? palette.yellow : 'rgb(255, 255, 255)';
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();

      return {
        cx: anchorX,
        cy: anchorY,
        halfW: totalW / 2 + 14,
        halfH: pillH / 2 + 14,
        angle: parallelAngle,
      } as RotatedHitBox;
    };

    const renderFrame = (nowMs: number) => {
      if (!overlay) return;
      const projection = overlay.getProjection();
      const mapDiv = map.getDiv();
      if (!projection || !mapDiv) return;

      const w = mapDiv.clientWidth || 360;
      const h = mapDiv.clientHeight || 500;
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      if (w !== mapDivWidth || h !== mapDivHeight || canvas.width !== Math.round(w * dpr)) {
        mapDivWidth = w;
        mapDivHeight = h;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }

      const topLeftLatLng = projection.fromContainerPixelToLatLng(new google.maps.Point(0, 0));
      if (!topLeftLatLng) return;
      const topLeftDiv = projection.fromLatLngToDivPixel(topLeftLatLng);
      if (!topLeftDiv) return;
      canvas.style.transform = `translate3d(${topLeftDiv.x.toFixed(1)}px, ${topLeftDiv.y.toFixed(1)}px, 0)`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const zoom = map.getZoom() ?? 12;
      const minCellPx = zoom <= 11 ? 42 : zoom === 12 ? 32 : zoom === 13 ? 24 : 18;
      const vehicleScale = zoom <= 11 ? 0.78 : zoom === 12 ? 0.9 : zoom >= 15 ? 1.15 : 1.0;
      const occupiedCells = new Set<string>();
      const hits: RenderedScreenHit[] = [];
      const snap = dataRef.current;

      // Collect visible buses and painter-sort by screen Y so northern buses draw behind southern buses
      const visibleBuses: Array<{
        bus: LivePmpmlBus;
        x: number;
        y: number;
        bearing: number;
        selected: boolean;
      }> = [];

      for (const bus of snap.liveBuses) {
        const m = advanceBus(bus.id, nowMs);
        if (!m) continue;
        const pt = projection.fromLatLngToContainerPixel(new google.maps.LatLng(m.curLat, m.curLng));
        if (!pt || pt.x < -48 || pt.x > w + 48 || pt.y < -48 || pt.y > h + 48) continue;

        const isSel = snap.selectedLiveBus?.id === bus.id;
        const isRing = bus.routeNumber.startsWith('RING-');
        if (!isSel && !isRing) {
          const cellKey = `${Math.floor(pt.x / minCellPx)}:${Math.floor(pt.y / minCellPx)}`;
          if (occupiedCells.has(cellKey)) continue;
          occupiedCells.add(cellKey);
        }

        visibleBuses.push({
          bus,
          x: pt.x,
          y: pt.y,
          bearing: m.curBearing,
          selected: isSel,
        });
      }

      visibleBuses.sort((a, b) => a.y - b.y);

      // 1. Draw 2.5D Isometric 3D PMPML Normal (Green) & AC e-Bus (White) vehicles
      for (const item of visibleBuses) {
        const isAc = Boolean(item.bus.isAc);
        drawIsometricBus3D(
          ctx,
          item.x,
          item.y,
          item.bearing,
          vehicleScale,
          isAc,
          item.selected,
          palette
        );

        // Refined horizontal side callout parallel to bus with route number + directional arrow + AC tag
        const busCalloutBox = drawBusSideCallout(
          ctx,
          item.bus.routeNumber,
          item.x,
          item.y,
          item.bearing,
          vehicleScale,
          item.selected,
          isAc
        );

        const busRad = (item.bearing * Math.PI) / 180;
        const busBodyAngle = Math.atan2(-Math.cos(busRad), Math.sin(busRad));
        hits.push({
          kind: 'bus',
          x: item.x,
          y: item.y,
          selected: item.selected,
          bodyBox: {
            cx: item.x,
            cy: item.y - 3 * vehicleScale,
            halfW: 16 * vehicleScale + 14,
            halfH: 10 * vehicleScale + 14,
            angle: busBodyAngle,
          },
          calloutBox: busCalloutBox,
          bus: item.bus,
        });
      }

      // 2. Draw 2.5D Isometric 3-Car Pune Metro Trainsets ABOVE all lines & buses
      if (!snap.showOnlyLiveBuses) {
        const visibleTrains: Array<{
          tr: LiveTrainVehicleItem;
          x: number;
          y: number;
          bearing: number;
          selected: boolean;
        }> = [];

        for (const tr of snap.liveTrains) {
          const m = advanceTrain(tr.id, nowMs, snap.indexedTracks);
          if (!m) continue;
          const pt = projection.fromLatLngToContainerPixel(new google.maps.LatLng(m.curLat, m.curLng));
          if (!pt || pt.x < -64 || pt.x > w + 64 || pt.y < -64 || pt.y > h + 64) continue;

          visibleTrains.push({
            tr,
            x: pt.x,
            y: pt.y,
            bearing: m.curBearing,
            selected: snap.selectedLiveTrain?.id === tr.id,
          });
        }

        visibleTrains.sort((a, b) => a.y - b.y);

        for (const item of visibleTrains) {
          drawIsometricMetro3D(
            ctx,
            item.x,
            item.y,
            item.bearing,
            vehicleScale,
            item.tr.lineId,
            item.selected,
            palette
          );

          const isParked =
            item.tr.speedKmh <= 0 &&
            item.tr.status === 'STOPPED_AT' &&
            (item.tr.distanceToNextKm ?? 0) === 0;
          const rawDistKm =
            typeof item.tr.distanceToNextKm === 'number'
              ? item.tr.distanceToNextKm
              : item.tr.etaMinutes * 0.55;
          const distLabel = isParked
            ? snap.lang === 'mr'
              ? 'थांबलेली'
              : snap.lang === 'hi'
                ? 'पार्क'
                : 'Parked'
            : formatDistance(rawDistKm, { lang: snap.lang, compact: true });
          const badgeBg = item.selected ? palette.yellow : palette.pink;

          const metroCalloutBox = drawMetroSideCallout(
            ctx,
            distLabel,
            item.x,
            item.y,
            item.bearing,
            vehicleScale,
            isParked,
            item.selected,
            badgeBg,
            item.selected ? palette.ink : palette.white,
            item.selected ? palette.ink : palette.white
          );

          const trRad = (item.bearing * Math.PI) / 180;
          const trBodyAngle = Math.atan2(-Math.cos(trRad), Math.sin(trRad));
          hits.push({
            kind: 'train',
            x: item.x,
            y: item.y,
            selected: item.selected,
            bodyBox: {
              cx: item.x,
              cy: item.y - 3 * vehicleScale,
              halfW: 32 * vehicleScale + 16,
              halfH: 11 * vehicleScale + 16,
              angle: trBodyAngle,
            },
            calloutBox: metroCalloutBox,
            train: item.tr,
          });
        }
      }

      hitsRef.current = hits;
    };

    overlay = new SingleCanvasOverlay();
    overlay.setMap(map);

    let rafId: number | null = null;
    const loop = (nowMs: number) => {
      renderFrame(nowMs);
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    let lastHitHandledMs = 0;
    const resolveHitAtContainerPoint = (px: number, py: number): boolean => {
      const nowHit = performance.now();
      if (nowHit - lastHitHandledMs < 180) return false;

      const hits = hitsRef.current;
      let best: RenderedScreenHit | null = null;
      let bestScore = 18; // generous outer forgiveness margin beyond already-padded >=44px boxes

      for (let i = hits.length - 1; i >= 0; i -= 1) {
        const hItem = hits[i];
        const bodyDist = pointDistToRotatedBox(px, py, hItem.bodyBox);
        const calloutDist = hItem.calloutBox
          ? pointDistToRotatedBox(px, py, hItem.calloutBox)
          : Infinity;
        const rawDist = Math.min(bodyDist, calloutDist);
        // Slightly favor Metro trains (rendered above buses) when overlapping closely
        const score = hItem.kind === 'train' ? rawDist - 2.5 : rawDist;
        if (rawDist <= 18 && score < bestScore) {
          bestScore = score;
          best = hItem;
          if (rawDist === 0 && hItem.kind === 'train') break;
        }
      }

      if (!best) return false;
      lastHitHandledMs = nowHit;
      if (best.kind === 'train' && best.train) {
        dataRef.current.onHitTrain(best.train);
        return true;
      }
      if (best.kind === 'bus' && best.bus) {
        dataRef.current.onHitBus(best.bus);
        return true;
      }
      return false;
    };

    // Fast 1-tap pointer detector on map container so tapping a train, meter badge, or bus
    // registers immediately on mobile and desktop without needing 2–3 precise clicks.
    const mapDiv = map.getDiv();
    let downX = 0;
    let downY = 0;
    let downAt = 0;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      downX = e.clientX;
      downY = e.clientY;
      downAt = performance.now();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (performance.now() - downAt > 480) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 12) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest?.('[data-gt-marker="true"]')) return;
      const rect = mapDiv.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      resolveHitAtContainerPoint(px, py);
    };
    mapDiv.addEventListener('pointerdown', onPointerDown, { passive: true });
    mapDiv.addEventListener('pointerup', onPointerUp, { passive: true });

    const clickListener = map.addListener('click', (ev: google.maps.MapMouseEvent) => {
      if (!ev.latLng || !overlay) return;
      const projection = overlay.getProjection();
      if (!projection) return;
      const clickPt = projection.fromLatLngToContainerPixel(ev.latLng);
      if (!clickPt) return;
      const nowClick = performance.now();
      if (nowClick - lastHitHandledMs < 240) return;
      const hit = resolveHitAtContainerPoint(clickPt.x, clickPt.y);
      if (!hit) {
        dataRef.current.onBackgroundClick?.();
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      mapDiv.removeEventListener('pointerdown', onPointerDown);
      mapDiv.removeEventListener('pointerup', onPointerUp);
      google.maps.event.removeListener(clickListener);
      overlay?.setMap(null);
      overlay = null;
    };
  }, [map]);

  return null;
};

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
    if (titleRef.current) div.title = titleRef.current;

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
        const pixel = projection.fromLatLngToDivPixel(new google.maps.LatLng(pos.lat, pos.lng));
        if (!pixel) return;
        div.style.left = `${pixel.x.toFixed(1)}px`;
        div.style.top = `${pixel.y.toFixed(1)}px`;
        div.style.zIndex = String(zIndexRef.current ?? 10);
      }

      onRemove() {
        if (div.parentNode) div.parentNode.removeChild(div);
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
      if (overlayRef.current === overlay) overlayRef.current = null;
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
      if (title) containerEl.setAttribute('aria-label', title);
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
      debounceTimer = window.setTimeout(emitBounds, 140);
    });

    const initTimer = window.setTimeout(emitBounds, 50);

    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearTimeout(initTimer);
      google.maps.event.removeListener(listener);
    };
  }, [map]);

  return null;
}

interface SinglePathOverlaySpec {
  firstMileRoad?: LatLng[] | null;
  firstMileWalk?: LatLng[] | null;
  firstMileWalkPaths?: LatLng[][];
  metroSegments: Array<{ lineId: 'pink' | 'purple' | 'aqua'; path: LatLng[] }>;
  busCorridorPaths: LatLng[][];
  finalRoad?: LatLng[] | null;
  finalWalk?: LatLng[] | null;
  finalWalkPaths?: LatLng[][];
}

interface EphemeralSnapEntry {
  path: LatLng[];
  expiresAtMs: number;
}

const MAX_ROAD_SNAP_CACHE_ENTRIES = 100;
const ROAD_SNAP_TTL_MS = 15 * 60_000;
const MAX_SESSION_ROUTE_SNAPS = 15;

const roadSnapCache = new Map<string, EphemeralSnapEntry>();
const roadSnapInFlight = new Set<string>();
let sessionRouteSnapCount = 0;

function getCachedRoadSnap(key: string): LatLng[] | undefined {
  const entry = roadSnapCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAtMs) {
    roadSnapCache.delete(key);
    return undefined;
  }
  return entry.path;
}

function setCachedRoadSnap(key: string, path: LatLng[]): void {
  if (roadSnapCache.size >= MAX_ROAD_SNAP_CACHE_ENTRIES && !roadSnapCache.has(key)) {
    const oldestKey = roadSnapCache.keys().next().value;
    if (oldestKey !== undefined) roadSnapCache.delete(oldestKey);
  }
  roadSnapCache.set(key, { path, expiresAtMs: Date.now() + ROAD_SNAP_TTL_MS });
}

function roadSnapCacheKey(mode: 'WALKING' | 'DRIVING', start: LatLng, end: LatLng): string {
  return `${mode}|${start.lat.toFixed(5)},${start.lng.toFixed(5)}|${end.lat.toFixed(5)},${end.lng.toFixed(5)}`;
}

function isStraightLineFallback(path: LatLng[] | null | undefined): path is LatLng[] {
  return Boolean(path && path.length === 2 && haversineKmFast(path[0], path[1]) > 0.045);
}

function anchorSnappedEndpoints(pts: LatLng[], start: LatLng, end: LatLng): LatLng[] {
  if (pts.length < 2) return [start, end];
  const out = [...pts];
  const dStart = haversineKmFast(start, out[0]);
  if (dStart > 0.004 && dStart <= 0.25) out.unshift(start);
  const dEnd = haversineKmFast(out[out.length - 1], end);
  if (dEnd > 0.004 && dEnd <= 0.25) out.push(end);
  return out;
}

function extractLatLngFromRoutePoint(
  pt: { lat: number | (() => number); lng: number | (() => number) }
): LatLng | null {
  const lat = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lng = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function resolveSnappedPath(
  path: LatLng[] | null | undefined,
  mode: 'WALKING' | 'DRIVING'
): LatLng[] | null {
  if (!path || path.length < 2) return null;
  if (!isStraightLineFallback(path)) return path;
  const cached = getCachedRoadSnap(roadSnapCacheKey(mode, path[0], path[1]));
  return cached && cached.length >= 2 ? cached : path;
}

function RoutePolylinesLayer({
  lines,
  activeRoute,
  pathSpec,
  selectedBusRoute,
  selectedJourneyIndex = 0,
}: {
  lines: MapLinePayload[];
  activeRoute: DoorToDoorPlan | null;
  pathSpec: SinglePathOverlaySpec;
  selectedBusRoute: PmpmlRouteDetail | null;
  selectedJourneyIndex?: number;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const [snapVersion, setSnapVersion] = useState(0);

  // Client-side road-snapping via modern Google Maps Route.computeRoutes() Essentials (`fields: ['path']`).
  // Strictly capped per session (MAX_SESSION_ROUTE_SNAPS) so free-tier quota is never exceeded
  // even when server-side OSRM is temporarily unreachable.
  useEffect(() => {
    if (!activeRoute || !routesLib) return;
    if (sessionRouteSnapCount >= MAX_SESSION_ROUTE_SNAPS) return;
    const RouteClass = (
      routesLib as unknown as {
        Route?: {
          computeRoutes: (req: {
            origin: LatLng;
            destination: LatLng;
            travelMode: 'WALKING' | 'DRIVING';
            fields: string[];
          }) => Promise<{
            routes?: Array<{
              path?: Array<{ lat: number | (() => number); lng: number | (() => number) }>;
            }>;
          }>;
        };
      }
    ).Route;
    if (!RouteClass?.computeRoutes) return;

    const pending: Array<{ mode: 'WALKING' | 'DRIVING'; start: LatLng; end: LatLng; key: string }> =
      [];
    const remainingBudget = Math.max(0, MAX_SESSION_ROUTE_SNAPS - sessionRouteSnapCount);
    const queueIfNeeded = (path: LatLng[] | null | undefined, mode: 'WALKING' | 'DRIVING') => {
      if (pending.length >= remainingBudget) return;
      if (!isStraightLineFallback(path)) return;
      const key = roadSnapCacheKey(mode, path[0], path[1]);
      if (getCachedRoadSnap(key) || roadSnapInFlight.has(key)) return;
      if (pending.some((item) => item.key === key)) return;
      pending.push({ mode, start: path[0], end: path[1], key });
    };

    queueIfNeeded(pathSpec.firstMileWalk, 'WALKING');
    for (const w of pathSpec.firstMileWalkPaths ?? []) queueIfNeeded(w, 'WALKING');
    queueIfNeeded(pathSpec.finalWalk, 'WALKING');
    for (const w of pathSpec.finalWalkPaths ?? []) queueIfNeeded(w, 'WALKING');
    queueIfNeeded(pathSpec.firstMileRoad, 'DRIVING');
    queueIfNeeded(pathSpec.finalRoad, 'DRIVING');
    for (const b of pathSpec.busCorridorPaths) queueIfNeeded(b, 'DRIVING');

    if (pending.length === 0) return;

    let cancelled = false;
    void Promise.all(
      pending.map(async (item) => {
        if (sessionRouteSnapCount >= MAX_SESSION_ROUTE_SNAPS) return false;
        sessionRouteSnapCount += 1;
        roadSnapInFlight.add(item.key);
        try {
          const response = await RouteClass.computeRoutes({
            origin: item.start,
            destination: item.end,
            travelMode: item.mode,
            fields: ['path'],
          });
          const rawPts = response?.routes?.[0]?.path ?? [];
          const parsed = rawPts
            .map((pt) => extractLatLngFromRoutePoint(pt))
            .filter((pt): pt is LatLng => pt !== null);
          if (parsed.length >= 2) {
            setCachedRoadSnap(item.key, anchorSnappedEndpoints(parsed, item.start, item.end));
            return true;
          }
        } catch {
          // Graceful fallback: retain original segment when Routes API is unavailable
        } finally {
          roadSnapInFlight.delete(item.key);
        }
        return false;
      })
    ).then((results) => {
      if (!cancelled && results.some(Boolean)) {
        setSnapVersion((v) => v + 1);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeRoute, pathSpec, routesLib]);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;

    for (const pl of polylinesRef.current) {
      pl.setMap(null);
    }
    polylinesRef.current = [];

    const hasFocusOverlay = Boolean(activeRoute || selectedBusRoute);
    const created: google.maps.Polyline[] = [];

    const pinkColor = readTokenColor('--pink') || readTokenColor('--color-metro-pink');
    const pinkActiveColor = readTokenColor('--pink-active') || pinkColor;
    const violetColor = readTokenColor('--violet') || pinkColor;
    const violetActiveColor = readTokenColor('--violet-active') || violetColor;
    const aquaColor = readTokenColor('--aqua-line') || readTokenColor('--blue');
    const aquaActiveColor = readTokenColor('--aqua-line-active') || aquaColor;
    const navBlueColor = readTokenColor('--nav-blue') || readTokenColor('--blue');
    const whiteColor = readTokenColor('--white') || 'rgb(255, 255, 255)';

    const lineActiveColorFor = (lineId: 'pink' | 'purple' | 'aqua') =>
      lineId === 'purple' ? violetActiveColor : lineId === 'aqua' ? aquaActiveColor : pinkActiveColor;

    const pushSolidRoad = (path: LatLng[], color: string, zIndex: number) => {
      if (path.length < 2) return;
      created.push(
        new google.maps.Polyline({
          map,
          path,
          strokeColor: whiteColor,
          strokeWeight: 9,
          strokeOpacity: 0.94,
          zIndex: zIndex - 1,
        })
      );
      created.push(
        new google.maps.Polyline({
          map,
          path,
          strokeColor: color,
          strokeWeight: 5.8,
          strokeOpacity: 0.98,
          zIndex,
        })
      );
    };

    const pushDottedWalk = (path: LatLng[], zIndex: number) => {
      if (path.length < 2) return;
      created.push(
        new google.maps.Polyline({
          map,
          path,
          strokeOpacity: 0,
          icons: [
            {
              icon: {
                path: google.maps.SymbolPath.CIRCLE,
                fillColor: navBlueColor,
                fillOpacity: 1,
                strokeColor: whiteColor,
                strokeWeight: 1.8,
                scale: 4.3,
              },
              offset: '0',
              repeat: '13px',
            },
          ],
          zIndex,
        })
      );
    };

    // 1. Base Pune Metro lines (muted when an active trip or bus route is focused)
    for (const line of lines) {
      const sourcePts =
        line.corridorPath && line.corridorPath.length >= 2 ? line.corridorPath : line.stations;
      const path = sourcePts.map((s) => ({ lat: s.lat, lng: s.lng }));
      if (path.length < 2) continue;
      const strokeColor =
        line.id === 'aqua'
          ? aquaColor
          : line.id === 'purple'
            ? violetColor
            : line.id === 'pink'
              ? pinkColor
              : readTokenColor(tokenToCssVar(line.colorVar)) || pinkColor;
      created.push(
        new google.maps.Polyline({
          map,
          path,
          strokeColor,
          strokeWeight: hasFocusOverlay ? 4.2 : 5.2,
          strokeOpacity: hasFocusOverlay ? 0.28 : 0.9,
          zIndex: line.id === 'pink' ? 12 : 10,
        })
      );
    }

    // 2. Selected live PMPML bus GTFS route trace (unified Google Maps solid dark blue)
    if (selectedBusRoute && selectedBusRoute.polyline.length >= 2) {
      pushSolidRoad(selectedBusRoute.polyline, navBlueColor, 26);
    }

    // 3. Render selected Phase-3/4 RAPTOR Journey geometry when available; otherwise fall back to legacy pathSpec
    const selectedJourney =
      activeRoute?.journeys && activeRoute.journeys.length > 0
        ? activeRoute.journeys[
            Math.max(0, Math.min(selectedJourneyIndex, activeRoute.journeys.length - 1))
          ] ?? null
        : null;
    const journeyDrawableLegs =
      selectedJourney?.legs.filter((leg) => Array.isArray(leg.geometry) && leg.geometry.length >= 2) ??
      [];

    if (activeRoute && journeyDrawableLegs.length > 0) {
      const amberColor = readTokenColor('--orange') || readTokenColor('--yellow') || navBlueColor;
      const walkDashColor = readTokenColor('--muted') || navBlueColor;
      const busColor = pinkActiveColor || navBlueColor;

      for (const leg of journeyDrawableLegs) {
        const legPath: LatLng[] = leg.geometry.map(([lat, lng]) => ({ lat, lng }));
        if (legPath.length < 2) continue;

        if (leg.mode === 'walk') {
          const snappedWalk = resolveSnappedPath(legPath, 'WALKING') ?? legPath;
          created.push(
            new google.maps.Polyline({
              map,
              path: snappedWalk,
              strokeOpacity: 0,
              icons: [
                {
                  icon: {
                    path: google.maps.SymbolPath.CIRCLE,
                    fillColor: walkDashColor,
                    fillOpacity: 0.95,
                    strokeColor: whiteColor,
                    strokeWeight: 1.5,
                    scale: 4,
                  },
                  offset: '0',
                  repeat: '12px',
                },
              ],
              zIndex: 33,
            })
          );
        } else if (leg.mode === 'metro') {
          const lineId: 'pink' | 'purple' | 'aqua' = leg.lineId ?? 'pink';
          created.push(
            new google.maps.Polyline({
              map,
              path: legPath,
              strokeColor: whiteColor,
              strokeWeight: 12,
              strokeOpacity: 0.95,
              zIndex: 31,
            })
          );
          created.push(
            new google.maps.Polyline({
              map,
              path: legPath,
              strokeColor: lineActiveColorFor(lineId),
              strokeWeight: 8,
              strokeOpacity: 1,
              zIndex: 32,
            })
          );
        } else if (leg.mode === 'bus') {
          pushSolidRoad(legPath, busColor, 31);
        } else if (leg.mode === 'auto') {
          pushSolidRoad(legPath, amberColor, 30);
        }
      }
    } else if (activeRoute) {
      const resolvedFirstMileRoad = resolveSnappedPath(pathSpec.firstMileRoad, 'DRIVING');
      const resolvedFirstMileWalk = resolveSnappedPath(pathSpec.firstMileWalk, 'WALKING');
      if (resolvedFirstMileRoad) {
        pushSolidRoad(resolvedFirstMileRoad, navBlueColor, 30);
      } else if (resolvedFirstMileWalk) {
        pushDottedWalk(resolvedFirstMileWalk, 30);
      }
      for (const wPath of pathSpec.firstMileWalkPaths ?? []) {
        const snapped = resolveSnappedPath(wPath, 'WALKING');
        if (snapped) pushDottedWalk(snapped, 30);
      }

      for (const seg of pathSpec.metroSegments) {
        if (seg.path.length < 2) continue;
        created.push(
          new google.maps.Polyline({
            map,
            path: seg.path,
            strokeColor: whiteColor,
            strokeWeight: 12,
            strokeOpacity: 0.95,
            zIndex: 31,
          })
        );
        created.push(
          new google.maps.Polyline({
            map,
            path: seg.path,
            strokeColor: lineActiveColorFor(seg.lineId),
            strokeWeight: 8,
            strokeOpacity: 1,
            zIndex: 32,
          })
        );
      }

      for (const busPath of pathSpec.busCorridorPaths) {
        const snappedBus = resolveSnappedPath(busPath, 'DRIVING');
        if (snappedBus) pushSolidRoad(snappedBus, navBlueColor, 31);
      }

      const resolvedFinalRoad = resolveSnappedPath(pathSpec.finalRoad, 'DRIVING');
      const resolvedFinalWalk = resolveSnappedPath(pathSpec.finalWalk, 'WALKING');
      if (resolvedFinalRoad) {
        pushSolidRoad(resolvedFinalRoad, navBlueColor, 29);
      } else if (resolvedFinalWalk) {
        pushDottedWalk(resolvedFinalWalk, 33);
      }
      for (const wPath of pathSpec.finalWalkPaths ?? []) {
        const snapped = resolveSnappedPath(wPath, 'WALKING');
        if (snapped) pushDottedWalk(snapped, 33);
      }
    }

    polylinesRef.current = created;

    return () => {
      for (const pl of polylinesRef.current) {
        pl.setMap(null);
      }
      polylinesRef.current = [];
    };
  }, [map, lines, activeRoute, pathSpec, selectedBusRoute, selectedJourneyIndex, snapVersion]);

  return null;
}

function MapCameraController({
  lines,
  activeRoute,
  selectedBusRoute,
  selectedLiveBus,
  selectedStationId,
  stationFocusNonce = 0,
  recenterNonce = 0,
  focusedStreetPoint,
  isNavigating,
  userLocation,
}: {
  lines: MapLinePayload[];
  activeRoute: DoorToDoorPlan | null;
  selectedBusRoute: PmpmlRouteDetail | null;
  selectedLiveBus: LivePmpmlBus | null;
  selectedStationId?: string | null;
  stationFocusNonce?: number;
  recenterNonce?: number;
  focusedStreetPoint?: { lat: number; lng: number; label: string } | null;
  isNavigating?: boolean;
  userLocation?: LatLng | null;
}) {
  const map = useMap();
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const userLocationRef = useRef(userLocation);
  userLocationRef.current = userLocation;

  const routeKey = activeRoute
    ? `${activeRoute.origin.coords.lat.toFixed(4)},${activeRoute.origin.coords.lng.toFixed(4)}->${activeRoute.destination.coords.lat.toFixed(4)},${activeRoute.destination.coords.lng.toFixed(4)}`
    : '';
  const busRouteKey = selectedBusRoute ? `${selectedBusRoute.routeNumber}:${selectedBusRoute.polyline.length}` : '';
  const busIdKey = selectedLiveBus ? selectedLiveBus.id : '';
  const streetKey = focusedStreetPoint ? `${focusedStreetPoint.lat.toFixed(4)},${focusedStreetPoint.lng.toFixed(4)}` : '';

  // Track the exact last applied focus target so background GPS ticks, live vehicle updates,
  // or line reloads NEVER snap the camera back while the user is exploring elsewhere on the map.
  const lastAppliedTargetRef = useRef<string>('');
  const lastRecenterNonceRef = useRef<number>(recenterNonce);

  // Explicit "Center on me" button trigger
  useEffect(() => {
    if (!map || recenterNonce <= 0 || recenterNonce === lastRecenterNonceRef.current) return;
    lastRecenterNonceRef.current = recenterNonce;
    const loc = userLocationRef.current;
    if (loc) {
      map.panTo({ lat: loc.lat, lng: loc.lng });
      if ((map.getZoom() ?? 12) < 15) map.setZoom(15);
    }
  }, [map, recenterNonce]);

  // Deliberate target-change camera transitions only
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) return;

    if (isNavigating && activeRoute) {
      const targetKey = `nav:${routeKey}`;
      if (lastAppliedTargetRef.current !== targetKey) {
        lastAppliedTargetRef.current = targetKey;
        const focusOrigin = userLocationRef.current ?? activeRoute.origin.coords;
        map.panTo(focusOrigin);
        map.setZoom(15);
      }
      return;
    }

    if (activeRoute) {
      const targetKey = `route:${routeKey}`;
      if (lastAppliedTargetRef.current !== targetKey) {
        lastAppliedTargetRef.current = targetKey;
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
      }
      return;
    }

    if (selectedBusRoute && selectedBusRoute.polyline.length >= 2) {
      const targetKey = `busRoute:${busRouteKey}`;
      if (lastAppliedTargetRef.current !== targetKey) {
        lastAppliedTargetRef.current = targetKey;
        const bounds = new google.maps.LatLngBounds();
        for (const pt of selectedBusRoute.polyline) {
          bounds.extend(pt);
        }
        map.fitBounds(bounds, 40);
      }
      return;
    }

    if (focusedStreetPoint) {
      const targetKey = `street:${streetKey}`;
      if (lastAppliedTargetRef.current !== targetKey) {
        lastAppliedTargetRef.current = targetKey;
        map.panTo({ lat: focusedStreetPoint.lat, lng: focusedStreetPoint.lng });
        if ((map.getZoom() ?? 12) < 14) map.setZoom(14);
      }
      return;
    }

    if (selectedLiveBus) {
      const targetKey = `bus:${busIdKey}`;
      if (lastAppliedTargetRef.current !== targetKey) {
        lastAppliedTargetRef.current = targetKey;
        map.panTo({ lat: selectedLiveBus.lat, lng: selectedLiveBus.lng });
        if ((map.getZoom() ?? 12) < 14) map.setZoom(14);
      }
      return;
    }

    if (stationFocusNonce > 0 && selectedStationId) {
      const targetKey = `station:${selectedStationId}:${stationFocusNonce}`;
      if (lastAppliedTargetRef.current !== targetKey) {
        for (const line of linesRef.current) {
          const st = line.stations.find((s) => s.id === selectedStationId);
          if (st) {
            lastAppliedTargetRef.current = targetKey;
            map.panTo({ lat: st.lat, lng: st.lng });
            if ((map.getZoom() ?? 12) < 13) map.setZoom(13);
            break;
          }
        }
      }
    }
  }, [map, routeKey, busRouteKey, busIdKey, streetKey, selectedStationId, stationFocusNonce, isNavigating]);

  return null;
}

export const TransitMap: React.FC<Props> = ({
  lines,
  lang,
  selectedStationId,
  onSelectStation,
  doorToDoorPlan,
  userLocation,
  userHeading = null,
  isNavigating = false,
  alertPins = [],
  liveTrains = [],
  selectedTopMode,
  preferredFirstMile,
  preferredLastMile,
  selectedDirectBusIndex = 0,
  selectedJourneyIndex = 0,
  liveBuses = [],
  selectedLiveBus = null,
  onSelectBus,
  selectedLiveTrain = null,
  onSelectTrain,
  selectedBusRoute = null,
  pmpmlMapStops = [],
  selectedBusStop = null,
  onSelectBusStop,
  onMapBackgroundClick,
  focusedStreetPoint = null,
  onSelectFocusedPlace,
  stationFocusNonce = 0,
  recenterNonce = 0,
  mapTypeId = 'roadmap',
  mapsQuotaExceeded = false,
  showOnlyLiveBuses = false,
  onViewportChange,
  heightClass = 'h-[420px] sm:h-[520px]',
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const rawMapId = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || '').trim();
  // Always enable a valid mapId (Cloud-styled or official 'DEMO_MAP_ID' per GMP CF9)
  // so AdvancedMarkerElement locks every Metro station dot synchronously to the GPU zoom camera.
  const effectiveMapId = rawMapId || 'DEMO_MAP_ID';
  const activeRoute = doorToDoorPlan && doorToDoorPlan.status === 'ok' ? doorToDoorPlan : null;

  const effectiveTopMode: TopRouteMode = useMemo(() => {
    if (!activeRoute) return 'metro';
    if (selectedTopMode) {
      if (selectedTopMode === 'metro' && (activeRoute.skipMetro || !activeRoute.metroLeg)) {
        return activeRoute.recommendedTopMode || 'auto_walk';
      }
      if (
        selectedTopMode === 'direct_bus' &&
        !activeRoute.directBusOption?.itineraries?.length
      ) {
        return activeRoute.skipMetro ? 'auto_walk' : 'metro';
      }
      return selectedTopMode;
    }
    if (activeRoute.recommendedTopMode) return activeRoute.recommendedTopMode;
    return activeRoute.skipMetro ? 'auto_walk' : 'metro';
  }, [activeRoute, selectedTopMode]);

  const effectiveFirstMile: 'walk' | 'bus' | 'switch_bus' | 'auto' = useMemo(() => {
    if (!activeRoute?.firstMile) return 'walk';
    if (activeRoute.firstMile.walkOnly || (activeRoute.firstMile.distanceKm ?? 0) <= 0.35) {
      return 'walk';
    }
    if (preferredFirstMile === 'auto') return 'auto';
    if (
      preferredFirstMile === 'switch_bus' &&
      (activeRoute.firstMile.transferBuses?.length ?? 0) > 0
    ) {
      return 'switch_bus';
    }
    if (preferredFirstMile === 'bus' && activeRoute.firstMile.buses.length > 0) return 'bus';
    return activeRoute.firstMile.buses.length > 0 ? 'bus' : 'auto';
  }, [activeRoute, preferredFirstMile]);

  const effectiveLastMile: 'walk' | 'bus' | 'switch_bus' | 'auto' = useMemo(() => {
    if (!activeRoute) return 'auto';
    if (effectiveTopMode === 'metro' && activeRoute.lastMileWalk?.walkOnly) {
      return 'walk';
    }
    if (preferredLastMile === 'switch_bus') {
      if ((activeRoute.pmpmlOption.transferMatches?.length ?? 0) > 0) return 'switch_bus';
      return 'auto';
    }
    if (preferredLastMile) return preferredLastMile;
    if (effectiveTopMode === 'auto_walk' && activeRoute.directAutoWalkOption?.preferWalk) {
      return 'walk';
    }
    const recMode = activeRoute.modeRecommendation?.recommendedMode;
    if (recMode === 'walk' || recMode === 'bus' || recMode === 'auto') {
      return recMode;
    }
    return (activeRoute.pmpmlOption.matches?.length ?? 0) > 0 ? 'bus' : 'auto';
  }, [activeRoute, effectiveTopMode, preferredLastMile]);

  const activeDirectBus = useMemo(() => {
    if (effectiveTopMode !== 'direct_bus' || !activeRoute?.directBusOption?.itineraries?.length) {
      return null;
    }
    const idx = Math.max(
      0,
      Math.min(selectedDirectBusIndex, activeRoute.directBusOption.itineraries.length - 1)
    );
    const candidate = activeRoute.directBusOption.itineraries[idx] ?? null;
    // GMP ToS §20.2: NEVER plot Google Transit coordinates/polylines onto Leaflet/OSM
    if (candidate?.source === 'google_transit') {
      return (
        activeRoute.directBusOption.itineraries.find((it) => it.source !== 'google_transit') ?? null
      );
    }
    return candidate;
  }, [activeRoute, effectiveTopMode, selectedDirectBusIndex]);

  const boardingId = effectiveTopMode === 'metro' ? activeRoute?.metroLeg?.boardingStation.id ?? null : null;
  const alightingId = effectiveTopMode === 'metro' ? activeRoute?.metroLeg?.alightingStation.id ?? null : null;
  const topBus =
    effectiveTopMode === 'metro' && effectiveLastMile === 'bus'
      ? activeRoute?.pmpmlOption.matches.find((m) => m.source !== 'google_transit') ?? null
      : null;
  const firstMileTopBus =
    effectiveTopMode === 'metro' && effectiveFirstMile === 'bus'
      ? activeRoute?.firstMile?.buses?.find((b) => b.source !== 'google_transit') ?? null
      : null;
  const firstMileSwitchBus =
    effectiveTopMode === 'metro' && effectiveFirstMile === 'switch_bus'
      ? activeRoute?.firstMile?.transferBuses?.find((it) => it.source !== 'google_transit') ?? null
      : null;
  const lastMileSwitchBus =
    effectiveTopMode === 'metro' && effectiveLastMile === 'switch_bus'
      ? activeRoute?.pmpmlOption.transferMatches?.find((it) => it.source !== 'google_transit') ?? null
      : null;

  const [advancedMarkersReady, setAdvancedMarkersReady] = useState<boolean>(false);
  const [mapReady, setMapReady] = useState<boolean>(false);
  const useAdvancedMarkers = advancedMarkersReady;

  const handleHitBus = useCallback(
    (bus: LivePmpmlBus) => {
      onSelectTrain?.(null);
      onSelectBus?.(bus);
    },
    [onSelectBus, onSelectTrain]
  );

  const handleHitTrain = useCallback(
    (tr: LiveTrainVehicleItem) => {
      onSelectBus?.(null);
      onSelectTrain?.(tr);
    },
    [onSelectBus, onSelectTrain]
  );

  const activeMetroSegments = useMemo<Array<{ lineId: 'pink' | 'purple' | 'aqua'; path: LatLng[] }>>(() => {
    if (!activeRoute?.metroLeg || activeRoute.skipMetro || effectiveTopMode !== 'metro') return [];
    const { boardingStation, alightingStation, trackSegments } = activeRoute.metroLeg;
    if (Array.isArray(trackSegments) && trackSegments.length > 0) {
      return trackSegments
        .filter((s) => s.points.length >= 2)
        .map((s) => ({
          lineId: s.lineId,
          path: s.points.map(([lat, lng]) => ({ lat, lng })),
        }));
    }

    const sliceStations = (lineId: 'pink' | 'purple' | 'aqua', fromId: string, toId: string): LatLng[] | null => {
      const lineObj = lines.find((l) => l.id === lineId);
      if (!lineObj) return null;
      const bIdx = lineObj.stations.findIndex((s) => s.id === fromId);
      const aIdx = lineObj.stations.findIndex((s) => s.id === toId);
      if (bIdx === -1 || aIdx === -1) return null;
      const slice =
        bIdx <= aIdx
          ? lineObj.stations.slice(bIdx, aIdx + 1)
          : lineObj.stations.slice(aIdx, bIdx + 1).reverse();
      return slice.map((s) => ({ lat: s.lat, lng: s.lng }));
    };

    if (boardingStation.line === alightingStation.line) {
      const pts = sliceStations(boardingStation.line, boardingStation.id, alightingStation.id);
      if (pts && pts.length >= 2) {
        return [{ lineId: boardingStation.line, path: pts }];
      }
    } else {
      const segs: Array<{ lineId: 'pink' | 'purple' | 'aqua'; path: LatLng[] }> = [];
      const leg1 = sliceStations(boardingStation.line, boardingStation.id, 'district-court');
      if (leg1 && leg1.length >= 2) segs.push({ lineId: boardingStation.line, path: leg1 });
      const leg2 = sliceStations(alightingStation.line, 'district-court', alightingStation.id);
      if (leg2 && leg2.length >= 2) segs.push({ lineId: alightingStation.line, path: leg2 });
      if (segs.length > 0) return segs;
    }

    return [
      {
        lineId: boardingStation.line,
        path: [
          { lat: boardingStation.lat, lng: boardingStation.lng },
          { lat: alightingStation.lat, lng: alightingStation.lng },
        ],
      },
    ];
  }, [activeRoute, lines, effectiveTopMode]);

  const toLatLngPath = (pts?: [number, number][]): LatLng[] | null =>
    pts && pts.length >= 2 ? pts.map(([lat, lng]) => ({ lat, lng })) : null;

  const anchorCurbs = (pts: LatLng[], start: LatLng, end: LatLng): LatLng[] => {
    if (pts.length < 2) return [start, end];
    const out = [...pts];
    const dStart = haversineKmFast(start, out[0]);
    if (dStart > 0.004 && dStart <= 0.18) {
      out.unshift(start);
    }
    const dEnd = haversineKmFast(out[out.length - 1], end);
    if (dEnd > 0.004 && dEnd <= 0.18) {
      out.push(end);
    }
    return out;
  };

  // Compute strictly ONE active path specification matching the user's selected mode & sub-mode
  const pathSpec = useMemo<SinglePathOverlaySpec>(() => {
    if (!activeRoute) {
      return { metroSegments: [], busCorridorPaths: [] };
    }

    // Mode 1: Direct or 1-Transfer PMPML Bus (walk dots -> solid bus road -> walk dots)
    if (effectiveTopMode === 'direct_bus' && activeDirectBus) {
      const firstLeg = activeDirectBus.legs[0];
      const lastLeg = activeDirectBus.legs[activeDirectBus.legs.length - 1];
      const walkStartRaw =
        toLatLngPath(activeDirectBus.walkToFirstStopGeometry) ??
        (firstLeg && haversineKmFast(activeRoute.origin.coords, firstLeg.boardingStopCoords) > 0.025
          ? [activeRoute.origin.coords, firstLeg.boardingStopCoords]
          : null);
      const walkStart =
        walkStartRaw && firstLeg
          ? anchorCurbs(walkStartRaw, activeRoute.origin.coords, firstLeg.boardingStopCoords)
          : walkStartRaw;
      const busPaths = activeDirectBus.legs.map((leg) =>
        anchorCurbs(
          toLatLngPath(leg.routeGeometry) ?? [leg.boardingStopCoords, leg.dropStopCoords],
          leg.boardingStopCoords,
          leg.dropStopCoords
        )
      );
      const walkEndRaw =
        toLatLngPath(activeDirectBus.walkFromLastStopGeometry) ??
        (lastLeg && haversineKmFast(lastLeg.dropStopCoords, activeRoute.destination.coords) > 0.025
          ? [lastLeg.dropStopCoords, activeRoute.destination.coords]
          : null);
      const walkEnd =
        walkEndRaw && lastLeg
          ? anchorCurbs(walkEndRaw, lastLeg.dropStopCoords, activeRoute.destination.coords)
          : walkEndRaw;

      return {
        firstMileWalk: walkStart,
        metroSegments: [],
        busCorridorPaths: busPaths,
        finalWalk: walkEnd,
      };
    }

    // Mode 2: Direct Auto / Walk (origin -> exact destination)
    if (effectiveTopMode === 'auto_walk' || activeRoute.skipMetro || !activeRoute.metroLeg) {
      const directWalkGeom = anchorCurbs(
        toLatLngPath(activeRoute.directAutoWalkOption?.walk.routeGeometry) ??
          toLatLngPath(activeRoute.lastMileWalk?.routeGeometry) ?? [
            activeRoute.origin.coords,
            activeRoute.destination.coords,
          ],
        activeRoute.origin.coords,
        activeRoute.destination.coords
      );
      const directAutoGeom = anchorCurbs(
        toLatLngPath(activeRoute.directAutoWalkOption?.auto.routeGeometry) ??
          toLatLngPath(activeRoute.autoOption.routeGeometry) ?? [
            activeRoute.origin.coords,
            activeRoute.destination.coords,
          ],
        activeRoute.origin.coords,
        activeRoute.destination.coords
      );

      if (effectiveLastMile === 'walk') {
        return {
          metroSegments: [],
          busCorridorPaths: [],
          finalWalk: directWalkGeom,
        };
      }
      return {
        metroSegments: [],
        busCorridorPaths: [],
        finalRoad: directAutoGeom,
      };
    }

    // Mode 3: Metro + interactive Step 1 (Walk / Bus / Auto) + selected Step 3 (Walk / Bus / Auto)
    const fm = activeRoute.firstMile;
    const boardingPos = {
      lat: activeRoute.metroLeg.boardingStation.lat,
      lng: activeRoute.metroLeg.boardingStation.lng,
    };
    const fmDistM = fm?.distanceMeters ?? Math.round((fm?.distanceKm ?? 0) * 1000);

    let firstMileWalk: LatLng[] | null = null;
    const firstMileWalkPaths: LatLng[][] = [];
    let firstMileRoad: LatLng[] | null = null;
    const step1BusPaths: LatLng[][] = [];

    if (effectiveFirstMile === 'walk') {
      if (fm && fmDistM > 20) {
        firstMileWalk = anchorCurbs(
          toLatLngPath(fm.walkGeometry) ?? toLatLngPath(fm.routeGeometry) ?? [activeRoute.origin.coords, boardingPos],
          activeRoute.origin.coords,
          boardingPos
        );
      }
    } else if (effectiveFirstMile === 'bus' && firstMileTopBus) {
      const bStop = firstMileTopBus.boardingStopCoords ?? activeRoute.origin.coords;
      const dStop = firstMileTopBus.dropStopCoords ?? boardingPos;
      if (haversineKmFast(activeRoute.origin.coords, bStop) > 0.025) {
        firstMileWalkPaths.push(
          anchorCurbs(
            toLatLngPath(firstMileTopBus.boardingWalkGeometry) ?? [activeRoute.origin.coords, bStop],
            activeRoute.origin.coords,
            bStop
          )
        );
      }
      step1BusPaths.push(
        anchorCurbs(
          toLatLngPath(firstMileTopBus.busRouteGeometry) ?? [bStop, dStop],
          bStop,
          dStop
        )
      );
      if (haversineKmFast(dStop, boardingPos) > 0.025) {
        firstMileWalkPaths.push(
          anchorCurbs(
            toLatLngPath(firstMileTopBus.walkGeometry) ?? [dStop, boardingPos],
            dStop,
            boardingPos
          )
        );
      }
    } else if (effectiveFirstMile === 'switch_bus' && firstMileSwitchBus) {
      const firstLeg = firstMileSwitchBus.legs[0];
      const lastLeg = firstMileSwitchBus.legs[firstMileSwitchBus.legs.length - 1];
      if (firstLeg && haversineKmFast(activeRoute.origin.coords, firstLeg.boardingStopCoords) > 0.025) {
        firstMileWalkPaths.push(
          anchorCurbs(
            toLatLngPath(firstMileSwitchBus.walkToFirstStopGeometry) ?? [
              activeRoute.origin.coords,
              firstLeg.boardingStopCoords,
            ],
            activeRoute.origin.coords,
            firstLeg.boardingStopCoords
          )
        );
      }
      for (const leg of firstMileSwitchBus.legs) {
        step1BusPaths.push(
          anchorCurbs(
            toLatLngPath(leg.routeGeometry) ?? [leg.boardingStopCoords, leg.dropStopCoords],
            leg.boardingStopCoords,
            leg.dropStopCoords
          )
        );
      }
      if (lastLeg && haversineKmFast(lastLeg.dropStopCoords, boardingPos) > 0.025) {
        firstMileWalkPaths.push(
          anchorCurbs(
            toLatLngPath(firstMileSwitchBus.walkFromLastStopGeometry) ?? [
              lastLeg.dropStopCoords,
              boardingPos,
            ],
            lastLeg.dropStopCoords,
            boardingPos
          )
        );
      }
    } else if (fm && fmDistM > 20) {
      firstMileRoad = anchorCurbs(
        toLatLngPath(fm.routeGeometry) ?? [activeRoute.origin.coords, boardingPos],
        activeRoute.origin.coords,
        boardingPos
      );
    }

    const exitPos = activeRoute.metroLeg.recommendedExit.coords;

    if (effectiveLastMile === 'walk' || activeRoute.lastMileWalk?.walkOnly) {
      const walkPath = anchorCurbs(
        toLatLngPath(activeRoute.lastMileWalk?.routeGeometry) ?? [
          exitPos,
          activeRoute.destination.coords,
        ],
        exitPos,
        activeRoute.destination.coords
      );
      return {
        firstMileRoad,
        firstMileWalk,
        firstMileWalkPaths,
        metroSegments: activeMetroSegments,
        busCorridorPaths: step1BusPaths,
        finalWalk: walkPath,
      };
    }

    if (effectiveLastMile === 'bus' && topBus) {
      const finalWalkPaths: LatLng[][] = [];
      const bStop = topBus.boardingStopCoords ?? exitPos;
      if (topBus.boardingStopCoords && haversineKmFast(exitPos, bStop) > 0.025) {
        finalWalkPaths.push([exitPos, bStop]);
      }
      const busPath = anchorCurbs(
        toLatLngPath(topBus.busRouteGeometry) ?? [bStop, topBus.dropStopCoords],
        bStop,
        topBus.dropStopCoords
      );
      const dropWalkRaw =
        toLatLngPath(topBus.walkGeometry) ??
        (haversineKmFast(topBus.dropStopCoords, activeRoute.destination.coords) > 0.025
          ? [topBus.dropStopCoords, activeRoute.destination.coords]
          : null);
      if (dropWalkRaw) {
        finalWalkPaths.push(
          anchorCurbs(dropWalkRaw, topBus.dropStopCoords, activeRoute.destination.coords)
        );
      }
      return {
        firstMileRoad,
        firstMileWalk,
        firstMileWalkPaths,
        metroSegments: activeMetroSegments,
        busCorridorPaths: [...step1BusPaths, busPath],
        finalWalkPaths,
      };
    }

    if (effectiveLastMile === 'switch_bus' && lastMileSwitchBus) {
      const finalWalkPaths: LatLng[][] = [];
      const firstLeg = lastMileSwitchBus.legs[0];
      const lastLeg = lastMileSwitchBus.legs[lastMileSwitchBus.legs.length - 1];
      if (firstLeg && haversineKmFast(exitPos, firstLeg.boardingStopCoords) > 0.025) {
        finalWalkPaths.push(
          anchorCurbs(
            toLatLngPath(lastMileSwitchBus.walkToFirstStopGeometry) ?? [
              exitPos,
              firstLeg.boardingStopCoords,
            ],
            exitPos,
            firstLeg.boardingStopCoords
          )
        );
      }
      const switchBusPaths = lastMileSwitchBus.legs.map((leg) =>
        anchorCurbs(
          toLatLngPath(leg.routeGeometry) ?? [leg.boardingStopCoords, leg.dropStopCoords],
          leg.boardingStopCoords,
          leg.dropStopCoords
        )
      );
      if (
        lastLeg &&
        haversineKmFast(lastLeg.dropStopCoords, activeRoute.destination.coords) > 0.025
      ) {
        finalWalkPaths.push(
          anchorCurbs(
            toLatLngPath(lastMileSwitchBus.walkFromLastStopGeometry) ?? [
              lastLeg.dropStopCoords,
              activeRoute.destination.coords,
            ],
            lastLeg.dropStopCoords,
            activeRoute.destination.coords
          )
        );
      }
      return {
        firstMileRoad,
        firstMileWalk,
        firstMileWalkPaths,
        metroSegments: activeMetroSegments,
        busCorridorPaths: [...step1BusPaths, ...switchBusPaths],
        finalWalkPaths,
      };
    }

    // Auto last-mile: clean solid dark-blue road path from exact Metro exit curb to destination
    const autoPath = anchorCurbs(
      toLatLngPath(activeRoute.autoOption.routeGeometry) ?? [
        exitPos,
        activeRoute.destination.coords,
      ],
      exitPos,
      activeRoute.destination.coords
    );
    return {
      firstMileRoad,
      firstMileWalk,
      firstMileWalkPaths,
      metroSegments: activeMetroSegments,
      busCorridorPaths: step1BusPaths,
      finalRoad: autoPath,
    };
  }, [
    activeRoute,
    activeDirectBus,
    activeMetroSegments,
    effectiveTopMode,
    effectiveFirstMile,
    effectiveLastMile,
    firstMileTopBus,
    firstMileSwitchBus,
    topBus,
    lastMileSwitchBus,
  ]);

  const firstMilePolyline =
    pathSpec.firstMileRoad ??
    pathSpec.firstMileWalk ??
    pathSpec.firstMileWalkPaths?.[0] ??
    null;

  const isFullBleed = heightClass.includes('h-full');

  if (!apiKey || mapsQuotaExceeded) {
    const allStations = lines.flatMap((l) => l.stations);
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
              Pune Transit Live Feed (Google Maps {mapsQuotaExceeded ? 'Quota Reached' : 'Key Pending'})
            </div>
            <div className="text-[11px] font-semibold text-[var(--muted)] gt-num">
              {liveTrains.length} moving trains · {liveBuses.length} live PMPML buses · {alertPins.length} exit alerts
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
            Pune Metro Stations (Blue · Purple · Pink)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allStations.slice(0, 18).map((st) => (
              <button
                key={`${st.lineId}-${st.id}`}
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
        isFullBleed && isNavigating
          ? 'rounded-none border-y border-[var(--line)]'
          : isFullBleed
            ? 'rounded-[18px] border border-[var(--line)] shadow-[var(--shadow-sm)]'
            : 'rounded-[var(--radius-lg)] border border-[var(--line)] shadow-[var(--shadow-sm)]'
      }`}
    >
      <APIProvider
        apiKey={apiKey}
        libraries={['marker', 'routes']}
        language={lang}
        region="IN"
      >
        <GoogleMap
          mapId={effectiveMapId}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={PUNE_CENTER}
          defaultZoom={12}
          minZoom={10}
          maxZoom={18}
          mapTypeId={mapTypeId}
          clickableIcons={false}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          onTilesLoaded={() => setMapReady(true)}
          onIdle={() => setMapReady(true)}
          onMapCapabilitiesChanged={(ev) => {
            const caps = ev.map.getMapCapabilities();
            setAdvancedMarkersReady(Boolean(caps?.isAdvancedMarkersAvailable));
          }}
          className="w-full h-full"
        >
          <MapViewportListener onViewportChange={onViewportChange} />

          <RoutePolylinesLayer
            lines={lines}
            activeRoute={activeRoute}
            pathSpec={pathSpec}
            selectedBusRoute={selectedBusRoute}
            selectedJourneyIndex={selectedJourneyIndex}
          />

          <MapCameraController
            lines={lines}
            activeRoute={activeRoute}
            selectedBusRoute={selectedBusRoute}
            selectedLiveBus={selectedLiveBus}
            selectedStationId={selectedStationId}
            stationFocusNonce={stationFocusNonce}
            recenterNonce={recenterNonce}
            focusedStreetPoint={focusedStreetPoint}
            isNavigating={isNavigating}
            userLocation={userLocation}
          />

          {/* 1. Pune Metro Stations across Blue (Aqua), Purple & Pink */}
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
                    onClickWithAnchor={() => {
                      onSelectStation?.(station.id, line.id);
                    }}
                  >
                    <div
                      data-gt-marker="true"
                      className={`rounded-full transition-transform ${
                        isRouteStop
                          ? `w-5 h-5 ${bgClass} border-[3px] border-[var(--white)] ring-2 ring-[var(--ink)] shadow-md`
                          : selected
                            ? `w-4 h-4 ${bgClass} border-2 border-[var(--white)] ring-2 ring-[var(--pink)] shadow-sm`
                            : closed
                              ? 'w-3 h-3 bg-[var(--white)] border-2 border-dashed border-[var(--muted)]'
                              : `w-3.5 h-3.5 ${bgClass} border-2 border-[var(--white)] shadow-sm`
                      }`}
                    />
                  </TransitMapMarker>
                );
              })
            )}

          {/* 1b. Zoomed-In Official PMPML Bus Stops (Google Maps Slate Squircle Badge) */}
          {pmpmlMapStops.length > 0 &&
            pmpmlMapStops.map((stop) => {
              const isSelectedStop = selectedBusStop?.id === stop.id;
              return (
                <TransitMapMarker
                  key={`pmpml-stop-${stop.id}`}
                  position={{ lat: stop.lat, lng: stop.lng }}
                  zIndex={isSelectedStop ? 48 : 20}
                  title={stop.name}
                  useAdvancedMarker={useAdvancedMarkers}
                  onClickWithAnchor={() => {
                    onSelectBusStop?.(isSelectedStop ? null : stop);
                  }}
                >
                  <div
                    data-gt-marker="true"
                    className="w-7 h-7 flex items-center justify-center cursor-pointer"
                  >
                    <div
                      className={`rounded-[6px] flex items-center justify-center transition-transform ${
                        isSelectedStop
                          ? 'w-6 h-6 bg-[var(--ink)] border-2 border-[var(--white)] ring-2 ring-[var(--nav-blue)] shadow-[0_2px_6px_rgba(15,23,42,0.42)] scale-110'
                          : 'w-[22px] h-[22px] bg-[var(--bus-stop-slate)] border-[2px] border-[var(--white)] shadow-[0_1.5px_4px_rgba(15,23,42,0.38)] hover:scale-110'
                      }`}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className={isSelectedStop ? 'w-3.5 h-3.5' : 'w-[13px] h-[13px]'}
                        aria-hidden="true"
                      >
                        <path
                          fill="var(--white)"
                          d="M6 3.5C6 2.67 8.4 2 12 2s6 .67 6 1.5V16c0 .88-.56 1.63-1.35 1.9V19.5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V18H10.35v1.5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V17.9A2 2 0 0 1 6 16V3.5Z"
                        />
                        <rect
                          x="8"
                          y="4.5"
                          width="8"
                          height="4.5"
                          rx="1"
                          fill={isSelectedStop ? 'var(--ink)' : 'var(--bus-stop-slate)'}
                        />
                        <circle
                          cx="8.7"
                          cy="14"
                          r="1.2"
                          fill={isSelectedStop ? 'var(--ink)' : 'var(--bus-stop-slate)'}
                        />
                        <circle
                          cx="15.3"
                          cy="14"
                          r="1.2"
                          fill={isSelectedStop ? 'var(--ink)' : 'var(--bus-stop-slate)'}
                        />
                      </svg>
                    </div>
                  </div>
                </TransitMapMarker>
              );
            })}

          {/* 2. Single 60fps Canvas Layer in floatPane (ABOVE all polylines) for Isometric 3D Buses & Metro Trains */}
          <CanvasVehiclesOverlay
            lines={lines}
            lang={lang}
            liveBuses={liveBuses}
            liveTrains={liveTrains}
            selectedLiveBus={selectedLiveBus}
            selectedLiveTrain={selectedLiveTrain}
            showOnlyLiveBuses={showOnlyLiveBuses}
            onHitBus={handleHitBus}
            onHitTrain={handleHitTrain}
            onBackgroundClick={onMapBackgroundClick}
          />

          {/* 3. Selected PMPML Bus Route Stops */}
          {selectedBusRoute &&
            selectedBusRoute.stops.map((stop, idx) => (
              <TransitMapMarker
                key={`bus-stop-${stop.id}-${idx}`}
                position={{ lat: stop.lat, lng: stop.lng }}
                zIndex={27}
                title={stop.name}
                useAdvancedMarker={useAdvancedMarkers}
                onClickWithAnchor={() => {
                  onSelectBusStop?.({
                    id: stop.id,
                    name: stop.name,
                    lat: stop.lat,
                    lng: stop.lng,
                  });
                }}
              >
                <div
                  data-gt-marker="true"
                  className="w-3 h-3 rounded-full bg-[var(--white)] border-2 border-[var(--nav-blue)] shadow-sm"
                />
              </TransitMapMarker>
            ))}

          {/* 4. Google-Style Blue Live GPS Location Marker with Directional Heading Arrow */}
          {(userLocation || activeRoute?.origin.coords) && (() => {
            const livePos = userLocation ?? activeRoute!.origin.coords;
            let arrowBearing: number | null =
              typeof userHeading === 'number' && Number.isFinite(userHeading) ? userHeading : null;
            if (arrowBearing === null && activeRoute) {
              const nextTarget =
                firstMilePolyline && firstMilePolyline.length >= 2
                  ? firstMilePolyline[1]
                  : activeRoute.metroLeg
                    ? {
                        lat: activeRoute.metroLeg.boardingStation.lat,
                        lng: activeRoute.metroLeg.boardingStation.lng,
                      }
                    : activeRoute.destination.coords;
              arrowBearing = segmentBearingDeg(livePos, nextTarget);
            }
            return (
              <TransitMapMarker
                position={livePos}
                zIndex={64}
                title={activeRoute?.origin.label || 'Your current location'}
                useAdvancedMarker={useAdvancedMarkers}
              >
                <div className="relative flex items-center justify-center w-14 h-14 pointer-events-none">
                  {/* Soft Google-style live blue accuracy halo */}
                  <span className="absolute w-10 h-10 rounded-full bg-[var(--nav-blue)] opacity-20 animate-ping" />
                  {/* Directional blue heading cone rotated to live bearing */}
                  {arrowBearing !== null && (
                    <svg
                      width="56"
                      height="56"
                      viewBox="0 0 56 56"
                      className="absolute inset-0 transition-transform duration-300"
                      style={{ transform: `rotate(${Math.round(arrowBearing)}deg)` }}
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id="gt-nav-beam" x1="28" y1="28" x2="28" y2="2" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="var(--nav-blue)" stopOpacity="0.48" />
                          <stop offset="100%" stopColor="var(--nav-blue)" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <path d="M28 28 L14 6 A24 24 0 0 1 42 6 Z" fill="url(#gt-nav-beam)" />
                    </svg>
                  )}
                  {/* Crisp Google Maps blue core marker (navigation chevron when active, blue dot otherwise) */}
                  {isNavigating && arrowBearing !== null ? (
                    <div
                      className="relative w-7 h-7 rounded-full bg-[var(--nav-blue)] border-[2.5px] border-[var(--white)] shadow-md flex items-center justify-center transition-transform duration-300"
                      style={{ transform: `rotate(${Math.round(arrowBearing)}deg)` }}
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M8 2L13 13L8 10.4L3 13L8 2Z" fill="var(--white)" />
                      </svg>
                    </div>
                  ) : (
                    <span className="relative w-4 h-4 rounded-full bg-[var(--nav-blue)] border-[2.5px] border-[var(--white)] shadow-md" />
                  )}
                </div>
              </TransitMapMarker>
            );
          })()}

          {/* 5. Focused Street or Landmark Pin */}
          {focusedStreetPoint && (
            <TransitMapMarker
              position={{ lat: focusedStreetPoint.lat, lng: focusedStreetPoint.lng }}
              zIndex={58}
              title={focusedStreetPoint.label}
              useAdvancedMarker={useAdvancedMarkers}
              onClickWithAnchor={() => onSelectFocusedPlace?.()}
            >
              <div className="px-2 py-1 rounded-full bg-[var(--pink)] text-[var(--white)] border-2 border-[var(--white)] shadow-md inline-flex items-center gap-1 text-[10px] font-extrabold whitespace-nowrap">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="max-w-[110px] truncate">{focusedStreetPoint.label}</span>
              </div>
            </TransitMapMarker>
          )}

          {/* 6. Active Bus Stop Markers (Unified dark blue pins for Bus mode or Direct Bus tab) */}
          {effectiveTopMode === 'direct_bus' && activeDirectBus && (
            <>
              <TransitMapMarker
                position={activeDirectBus.legs[0].boardingStopCoords}
                zIndex={52}
                title={activeDirectBus.legs[0].boardingStopName}
                useAdvancedMarker={useAdvancedMarkers}
              >
                <div
                  data-gt-marker="true"
                  className="px-2 py-0.5 rounded-full bg-[var(--nav-blue)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm text-[9.5px] font-extrabold whitespace-nowrap"
                >
                  {activeDirectBus.allRouteNumbers && activeDirectBus.allRouteNumbers.length > 1
                    ? `Bus ${activeDirectBus.allRouteNumbers[0]} +${activeDirectBus.allRouteNumbers.length - 1}`
                    : `Bus ${activeDirectBus.legs[0].routeNumber}`}
                </div>
              </TransitMapMarker>

              {activeDirectBus.kind === 'one_transfer' && activeDirectBus.transferStopCoords && (
                <TransitMapMarker
                  position={activeDirectBus.transferStopCoords}
                  zIndex={54}
                  title={activeDirectBus.transferStopName}
                  useAdvancedMarker={useAdvancedMarkers}
                >
                  <div
                    data-gt-marker="true"
                    className="px-1.5 py-0.5 rounded-full bg-[var(--yellow)] text-[var(--ink)] border-2 border-[var(--ink)] shadow-sm text-[9.5px] font-extrabold whitespace-nowrap"
                  >
                    Switch → {activeDirectBus.legs[1]?.routeNumber}
                  </div>
                </TransitMapMarker>
              )}

              {activeRoute &&
                haversineKmFast(
                  activeDirectBus.legs[activeDirectBus.legs.length - 1].dropStopCoords,
                  activeRoute.destination.coords
                ) > 0.08 && (
                  <TransitMapMarker
                    position={activeDirectBus.legs[activeDirectBus.legs.length - 1].dropStopCoords}
                    zIndex={52}
                    title={activeDirectBus.legs[activeDirectBus.legs.length - 1].dropStopName}
                    useAdvancedMarker={useAdvancedMarkers}
                  >
                    <div
                      data-gt-marker="true"
                      className="w-3.5 h-3.5 rounded-full bg-[var(--nav-blue)] border-2 border-[var(--white)] shadow-sm"
                    />
                  </TransitMapMarker>
                )}
            </>
          )}

          {effectiveTopMode === 'metro' &&
            effectiveFirstMile === 'bus' &&
            firstMileTopBus?.boardingStopCoords && (
              <TransitMapMarker
                position={firstMileTopBus.boardingStopCoords}
                zIndex={52}
                title={firstMileTopBus.boardingStopName}
                useAdvancedMarker={useAdvancedMarkers}
              >
                <div
                  data-gt-marker="true"
                  className="px-2 py-0.5 rounded-full bg-[var(--nav-blue)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm text-[9.5px] font-extrabold whitespace-nowrap"
                >
                  Bus {firstMileTopBus.routeNumber}
                </div>
              </TransitMapMarker>
            )}

          {effectiveTopMode === 'metro' &&
            effectiveFirstMile === 'switch_bus' &&
            firstMileSwitchBus && (
              <>
                <TransitMapMarker
                  position={firstMileSwitchBus.legs[0].boardingStopCoords}
                  zIndex={52}
                  title={firstMileSwitchBus.legs[0].boardingStopName}
                  useAdvancedMarker={useAdvancedMarkers}
                >
                  <div
                    data-gt-marker="true"
                    className="px-2 py-0.5 rounded-full bg-[var(--nav-blue)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm text-[9.5px] font-extrabold whitespace-nowrap"
                  >
                    Bus {firstMileSwitchBus.legs[0].routeNumber}
                  </div>
                </TransitMapMarker>
                {firstMileSwitchBus.transferStopCoords && (
                  <TransitMapMarker
                    position={firstMileSwitchBus.transferStopCoords}
                    zIndex={54}
                    title={firstMileSwitchBus.transferStopName}
                    useAdvancedMarker={useAdvancedMarkers}
                  >
                    <div
                      data-gt-marker="true"
                      className="px-1.5 py-0.5 rounded-full bg-[var(--yellow)] text-[var(--ink)] border-2 border-[var(--ink)] shadow-sm text-[9.5px] font-extrabold whitespace-nowrap"
                    >
                      Switch → {firstMileSwitchBus.legs[1]?.routeNumber}
                    </div>
                  </TransitMapMarker>
                )}
              </>
            )}

          {effectiveTopMode === 'metro' &&
            effectiveLastMile === 'bus' &&
            topBus &&
            activeRoute &&
            haversineKmFast(topBus.dropStopCoords, activeRoute.destination.coords) > 0.08 && (
              <TransitMapMarker
                position={topBus.dropStopCoords}
                zIndex={52}
                title={topBus.dropStopName}
                useAdvancedMarker={useAdvancedMarkers}
              >
                <div
                  data-gt-marker="true"
                  className="w-3.5 h-3.5 rounded-full bg-[var(--nav-blue)] border-2 border-[var(--white)] shadow-sm"
                />
              </TransitMapMarker>
            )}

          {effectiveTopMode === 'metro' &&
            effectiveLastMile === 'switch_bus' &&
            lastMileSwitchBus &&
            activeRoute && (
              <>
                <TransitMapMarker
                  position={lastMileSwitchBus.legs[0].boardingStopCoords}
                  zIndex={52}
                  title={lastMileSwitchBus.legs[0].boardingStopName}
                  useAdvancedMarker={useAdvancedMarkers}
                >
                  <div
                    data-gt-marker="true"
                    className="px-2 py-0.5 rounded-full bg-[var(--nav-blue)] text-[var(--white)] border-2 border-[var(--white)] shadow-sm text-[9.5px] font-extrabold whitespace-nowrap"
                  >
                    Bus {lastMileSwitchBus.legs[0].routeNumber}
                  </div>
                </TransitMapMarker>
                {lastMileSwitchBus.transferStopCoords && (
                  <TransitMapMarker
                    position={lastMileSwitchBus.transferStopCoords}
                    zIndex={54}
                    title={lastMileSwitchBus.transferStopName}
                    useAdvancedMarker={useAdvancedMarkers}
                  >
                    <div
                      data-gt-marker="true"
                      className="px-1.5 py-0.5 rounded-full bg-[var(--yellow)] text-[var(--ink)] border-2 border-[var(--ink)] shadow-sm text-[9.5px] font-extrabold whitespace-nowrap"
                    >
                      Switch → {lastMileSwitchBus.legs[1]?.routeNumber}
                    </div>
                  </TransitMapMarker>
                )}
                {haversineKmFast(
                  lastMileSwitchBus.legs[lastMileSwitchBus.legs.length - 1].dropStopCoords,
                  activeRoute.destination.coords
                ) > 0.08 && (
                  <TransitMapMarker
                    position={
                      lastMileSwitchBus.legs[lastMileSwitchBus.legs.length - 1].dropStopCoords
                    }
                    zIndex={52}
                    title={lastMileSwitchBus.legs[lastMileSwitchBus.legs.length - 1].dropStopName}
                    useAdvancedMarker={useAdvancedMarkers}
                  >
                    <div
                      data-gt-marker="true"
                      className="w-3.5 h-3.5 rounded-full bg-[var(--nav-blue)] border-2 border-[var(--white)] shadow-sm"
                    />
                  </TransitMapMarker>
                )}
              </>
            )}

          {/* 7. Live 30-Minute Crowd Alert Pins */}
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
                  onClickWithAnchor={() => {
                    onSelectStation?.(pin.stationId, 'pink');
                  }}
                >
                  <div
                    className={`px-1.5 py-0.5 rounded-full border-2 border-[var(--white)] shadow-md inline-flex items-center gap-0.5 text-[10px] font-extrabold whitespace-nowrap ${
                      pin.problemType === 'LIFT_BROKEN'
                        ? 'bg-[var(--orange)] text-[var(--ink)]'
                        : pin.problemType === 'BUS_LATE'
                          ? 'bg-[var(--pink)] text-[var(--white)]'
                          : 'bg-[var(--red)] text-[var(--white)]'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>{pin.confirmations}</span>
                  </div>
                </TransitMapMarker>
              );
            })}

          {/* 8. Active Plan Final Destination Pin */}
          {activeRoute && (
            <TransitMapMarker
              position={activeRoute.destination.coords}
              zIndex={62}
              title={activeRoute.destination.name}
              useAdvancedMarker={useAdvancedMarkers}
            >
              <div className="px-2 py-0.5 rounded-full bg-[var(--pink)] text-[var(--white)] border-2 border-[var(--white)] shadow-md inline-flex items-center gap-1 text-[10px] font-extrabold whitespace-nowrap">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="max-w-[100px] truncate">{activeRoute.destination.name}</span>
              </div>
            </TransitMapMarker>
          )}
        </GoogleMap>
      </APIProvider>
      {(!mapReady || lines.length === 0) && (
        <div className="absolute inset-0 z-30 pointer-events-none">
          <MapSkeleton />
        </div>
      )}
    </div>
  );
};
