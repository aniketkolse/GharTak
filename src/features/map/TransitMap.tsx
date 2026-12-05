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
  selectedLiveTrain?: LiveTrainVehicleItem | null;
  onSelectTrain?: (train: LiveTrainVehicleItem | null) => void;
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
    aqua: readTokenColor('--aqua-line') || 'rgb(14, 116, 144)',
    blue: readTokenColor('--blue') || 'rgb(29, 99, 216)',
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

/**
 * Draw sleek luxury double-chevron directional pointer ahead of vehicle nose (North = 0 deg)
 */
function drawDirectionChevron(
  ctx: CanvasRenderingContext2D,
  cx: number,
  tipY: number,
  fill: string,
  outline: string,
  selected: boolean
) {
  // Subtle forward glow halo when moving/selected
  const glow = ctx.createRadialGradient(cx, tipY + 4, 1, cx, tipY + 4, selected ? 11 : 7.5);
  glow.addColorStop(0, selected ? 'rgba(247, 201, 72, 0.55)' : 'rgba(255, 255, 255, 0.35)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, tipY + 4, selected ? 11 : 7.5, 0, Math.PI * 2);
  ctx.fill();

  // Leading chevron arrow
  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  ctx.lineTo(cx + 6.2, tipY + 6.2);
  ctx.lineTo(cx + 3.6, tipY + 7.4);
  ctx.lineTo(cx, tipY + 3.8);
  ctx.lineTo(cx - 3.6, tipY + 7.4);
  ctx.lineTo(cx - 6.2, tipY + 6.2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = outline;
  ctx.stroke();

  // Secondary micro chevron right behind it for playful motion clarity
  ctx.beginPath();
  ctx.moveTo(cx, tipY + 5.2);
  ctx.lineTo(cx + 4.0, tipY + 9.2);
  ctx.lineTo(cx + 2.2, tipY + 10.0);
  ctx.lineTo(cx, tipY + 7.6);
  ctx.lineTo(cx - 2.2, tipY + 10.0);
  ctx.lineTo(cx - 4.0, tipY + 9.2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.globalAlpha = 0.78;
  ctx.fill();
  ctx.globalAlpha = 1;
}

/**
 * Offscreen 2x-DPR Luxury 3D-shaded PMPML Bus Sprite (facing North = 0 deg)
 * - variant === 'normal': Iconic Bright Green PMPML CNG Bus (Ashok Leyland livery: bright green body,
 *   dark side windows, thin yellow beltline, black brow & amber LED route strip, white lower bumper trim).
 * - variant === 'ac': Iconic Pearl-White PMPML Olectra AC e-Bus (sleek pearl white body, curved green
 *   front smile accent, black panoramic windshield, signature white+green aerodynamic roof AC/battery pod).
 */
function buildBusSprite(
  variant: 'normal' | 'ac',
  selected: boolean,
  p: CanvasPalette
): HTMLCanvasElement {
  const scale = 2;
  const w = 44;
  const h = 62;
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);

  const cx = w / 2;
  const isAc = variant === 'ac';

  // 1. Sleek directional double-chevron ahead of bus nose
  drawDirectionChevron(
    ctx,
    cx,
    1.5,
    selected ? p.yellow : isAc ? p.greenHalo : 'rgb(52, 211, 88)',
    selected ? p.ink : p.navyDeep,
    selected
  );

  // 2. Soft elevated 3D ground drop shadow (offset down-right for sculptural depth)
  ctx.fillStyle = 'rgba(9, 18, 36, 0.30)';
  drawRoundedRectPath(ctx, 11.5, 16, 23, 41.5, 6);
  ctx.fill();

  // 3. Wing mirrors protruding cleanly from front A-pillars
  ctx.fillStyle = p.navyDeep;
  drawRoundedRectPath(ctx, 7.2, 16.5, 3.2, 4.2, 1.2);
  ctx.fill();
  drawRoundedRectPath(ctx, 33.6, 16.5, 3.2, 4.2, 1.2);
  ctx.fill();

  // 4. Lower 3D chassis skirt / extruded bevel
  ctx.fillStyle = isAc ? 'rgb(148, 163, 184)' : 'rgb(16, 102, 44)';
  drawRoundedRectPath(ctx, 10, 14.5, 24, 41.5, 5.5);
  ctx.fill();

  // 5. Main Coach Body with luxury 3D lighting gradient
  const bodyGrad = ctx.createLinearGradient(10, 13, 34, 53);
  if (isAc) {
    bodyGrad.addColorStop(0, 'rgb(255, 255, 255)');
    bodyGrad.addColorStop(0.55, 'rgb(245, 248, 252)');
    bodyGrad.addColorStop(1, 'rgb(218, 226, 236)');
  } else {
    // Vibrant PMPML Ashok Leyland CNG leaf green (matching reference photo)
    bodyGrad.addColorStop(0, 'rgb(98, 212, 58)');
    bodyGrad.addColorStop(0.48, 'rgb(46, 174, 48)');
    bodyGrad.addColorStop(1, 'rgb(22, 128, 46)');
  }
  ctx.fillStyle = bodyGrad;
  drawRoundedRectPath(ctx, 10.5, 13, 23, 40.5, 5.2);
  ctx.fill();

  // Crisp exterior rim (gold when selected, obsidian/white otherwise)
  ctx.lineWidth = selected ? 2.1 : 1.15;
  ctx.strokeStyle = selected ? p.yellow : isAc ? p.navy : 'rgb(255, 255, 255)';
  ctx.stroke();

  // 6. Dark side panoramic window strips along left & right coach flanks
  ctx.fillStyle = 'rgb(20, 28, 44)';
  drawRoundedRectPath(ctx, 10.8, 21, 2.3, 28.5, 1);
  ctx.fill();
  drawRoundedRectPath(ctx, 30.9, 21, 2.3, 28.5, 1);
  ctx.fill();

  // Iconic thin yellow PMPML side beltline accent along both flanks
  ctx.fillStyle = p.yellow;
  ctx.fillRect(10.6, 22, 0.85, 26.5);
  ctx.fillRect(32.55, 22, 0.85, 26.5);

  // 7. Glossy Panoramic Front Windshield (top/North face)
  const glassGrad = ctx.createLinearGradient(12, 14, 32, 22);
  glassGrad.addColorStop(0, 'rgb(15, 23, 42)');
  glassGrad.addColorStop(0.5, 'rgb(30, 41, 66)');
  glassGrad.addColorStop(1, 'rgb(15, 23, 42)');
  ctx.fillStyle = glassGrad;
  drawRoundedRectPath(ctx, 12, 14.3, 20, 6.2, 2.4);
  ctx.fill();

  // Diagonal luxury windshield glass gleam
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.moveTo(14, 15.1);
  ctx.lineTo(19.5, 15.1);
  ctx.lineTo(16.8, 19.7);
  ctx.lineTo(12.8, 19.7);
  ctx.closePath();
  ctx.fill();

  // Amber LED destination strip inside top windshield (normal bus) OR curved green Olectra smile (AC e-Bus)
  if (isAc) {
    ctx.strokeStyle = 'rgb(34, 197, 94)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(12.8, 14.3);
    ctx.quadraticCurveTo(cx, 12.6, 31.2, 14.3);
    ctx.stroke();

    // Signature Green EV numberplate dot at front bumper
    ctx.fillStyle = 'rgb(22, 163, 74)';
    drawRoundedRectPath(ctx, cx - 3.2, 12.6, 6.4, 1.8, 0.7);
    ctx.fill();
  } else {
    // Warm amber LED route matrix bar inside windshield
    ctx.fillStyle = 'rgba(251, 191, 36, 0.92)';
    drawRoundedRectPath(ctx, cx - 5.5, 15.1, 11, 1.3, 0.5);
    ctx.fill();

    // Crisp silver-white front bumper stripe (as seen in Ashok Leyland photo)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    drawRoundedRectPath(ctx, 13.5, 12.8, 17, 1.2, 0.6);
    ctx.fill();
  }

  // 8. Sculpted 3D Roof Deck
  if (isAc) {
    // Pearl-white upper roof crown
    const acRoof = ctx.createLinearGradient(13.5, 22, 30.5, 50);
    acRoof.addColorStop(0, 'rgb(255, 255, 255)');
    acRoof.addColorStop(1, 'rgb(232, 238, 246)');
    ctx.fillStyle = acRoof;
    drawRoundedRectPath(ctx, 13.5, 22, 17, 29, 3.2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 27, 51, 0.14)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Signature Olectra raised aerodynamic battery/AC cowling pod with GREEN curved side flanks!
    ctx.fillStyle = 'rgba(15, 27, 51, 0.16)';
    drawRoundedRectPath(ctx, 15.4, 25.4, 14.2, 16.5, 4);
    ctx.fill();

    // Green flanks of the Olectra roof cowling (exact match to photo 2)
    ctx.fillStyle = 'rgb(34, 177, 76)';
    drawRoundedRectPath(ctx, 14.8, 24.5, 14.4, 16.2, 4);
    ctx.fill();

    // Pearl-white sculpted dome center of the Olectra roof pod
    const podGrad = ctx.createLinearGradient(16.5, 25, 27.5, 40);
    podGrad.addColorStop(0, 'rgb(255, 255, 255)');
    podGrad.addColorStop(1, 'rgb(226, 232, 240)');
    ctx.fillStyle = podGrad;
    drawRoundedRectPath(ctx, 16.8, 25.3, 10.4, 14.6, 3.2);
    ctx.fill();

    // Sleek rooftop AC condenser grilles
    ctx.fillStyle = 'rgba(15, 27, 51, 0.28)';
    drawRoundedRectPath(ctx, 18.6, 29.2, 6.8, 2.2, 0.8);
    ctx.fill();
    drawRoundedRectPath(ctx, 18.6, 33.4, 6.8, 2.2, 0.8);
    ctx.fill();

    // Rear e-Bus vent hatch
    ctx.fillStyle = 'rgba(34, 177, 76, 0.25)';
    drawRoundedRectPath(ctx, 16.5, 43.2, 11, 5, 1.8);
    ctx.fill();
  } else {
    // Normal CNG Green Bus beveled roof deck with sunlit highlight
    const greenRoof = ctx.createLinearGradient(13.5, 22, 30.5, 50);
    greenRoof.addColorStop(0, 'rgb(122, 224, 78)');
    greenRoof.addColorStop(0.55, 'rgb(56, 184, 54)');
    greenRoof.addColorStop(1, 'rgb(32, 142, 48)');
    ctx.fillStyle = greenRoof;
    drawRoundedRectPath(ctx, 13.6, 22, 16.8, 28.5, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // CNG cylinder roof fairings & twin escape hatches
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    drawRoundedRectPath(ctx, 16, 25, 12, 8.5, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 27, 51, 0.22)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    drawRoundedRectPath(ctx, 16.5, 37.5, 11, 7.5, 1.8);
    ctx.fill();

    // Subtle longitudinal roof ribs
    ctx.fillStyle = 'rgba(15, 27, 51, 0.16)';
    ctx.fillRect(19, 27.2, 6, 1.3);
    ctx.fillRect(19, 30.2, 6, 1.3);
  }

  // 9. Twin warm LED headlights + soft forward beam cones
  ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
  ctx.beginPath();
  ctx.moveTo(13.8, 13.6);
  ctx.lineTo(10.8, 7.5);
  ctx.lineTo(17.0, 7.5);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(30.2, 13.6);
  ctx.lineTo(27.0, 7.5);
  ctx.lineTo(33.2, 7.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = p.yellow;
  ctx.beginPath();
  ctx.arc(13.8, 13.8, 1.5, 0, Math.PI * 2);
  ctx.arc(30.2, 13.8, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Subtle crimson rear brake/tail lights for clear back-to-front orientation
  ctx.fillStyle = p.red;
  ctx.fillRect(12.5, 52.3, 3.4, 1.2);
  ctx.fillRect(28.1, 52.3, 3.4, 1.2);

  return c;
}

/**
 * Offscreen 2x-DPR Luxury 3-Car Articulated Pune Metro Trainset Sprite (facing North = 0 deg)
 * Inspired directly by the attached Pune Metro / Maha Metro train photos:
 * - Aerodynamic tapered glossy-black wrap-around nose cabs at front & rear
 * - Pearlescent metallic silver-white sculpted roof with 3D HVAC pods & center pantograph
 * - Authentic corridor livery flanks + curved cheek accents:
 *   - Purple Line: Maha Metro vibrant purple + diagonal orange swoosh accent
 *   - Pink Line: Magenta-pink body flanks + cyan-aqua angled nose cheek accents
 *   - Blue Line (Aqua): Vibrant cyan-aqua body flanks + deep blue-slate accents
 * - Illuminated twin LED headlights at leading nose + crimson tail lamps + directional double-chevron
 */
function buildTrainSprite(
  lineId: LiveTrainVehicleItem['lineId'],
  selected: boolean,
  p: CanvasPalette
): HTMLCanvasElement {
  const scale = 2;
  const w = 40;
  const h = 76;
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);

  const cx = w / 2;
  const primaryAccent =
    lineId === 'purple'
      ? 'rgb(147, 51, 234)'
      : lineId === 'aqua'
        ? 'rgb(6, 182, 212)'
        : 'rgb(219, 39, 119)';
  const secondaryTrim =
    lineId === 'purple'
      ? p.orange
      : lineId === 'aqua'
        ? p.blue
        : 'rgb(6, 182, 212)';

  // 1. Directional double-chevron pointer ahead of aerodynamic nose
  drawDirectionChevron(
    ctx,
    cx,
    1.2,
    selected ? p.yellow : primaryAccent,
    p.white,
    selected
  );

  // 2. Elevated viaduct soft ground shadow
  ctx.fillStyle = 'rgba(9, 18, 36, 0.34)';
  drawRoundedRectPath(ctx, 11.8, 15.5, 18.6, 57, 8.5);
  ctx.fill();

  // 3. Lower dark bogie/skirt extrusion for crisp 3D elevation
  ctx.fillStyle = p.navyDeep;
  drawRoundedRectPath(ctx, 10.6, 14, 18.8, 57.5, 8.5);
  ctx.fill();

  // Helper to render each sleek articulated coach
  const drawCoach = (y: number, ch: number, roundTop: boolean, roundBottom: boolean) => {
    const x = 11.2;
    const cw = 17.6;
    const rTop = roundTop ? 8 : 2.2;
    const rBot = roundBottom ? 8 : 2.2;

    ctx.beginPath();
    ctx.moveTo(x + rTop, y);
    ctx.lineTo(x + cw - rTop, y);
    ctx.quadraticCurveTo(x + cw, y, x + cw, y + rTop);
    ctx.lineTo(x + cw, y + ch - rBot);
    ctx.quadraticCurveTo(x + cw, y + ch, x + cw - rBot, y + ch);
    ctx.lineTo(x + rBot, y + ch);
    ctx.quadraticCurveTo(x, y + ch, x, y + ch - rBot);
    ctx.lineTo(x, y + rTop);
    ctx.quadraticCurveTo(x, y, x + rTop, y);
    ctx.closePath();

    // Vibrant side corridor livery base
    ctx.fillStyle = primaryAccent;
    ctx.fill();

    // Pearlescent silver-white metallic sculpted roof crown (center of coach, leaving colorful side flanks visible!)
    const roofGrad = ctx.createLinearGradient(x + 2.4, y, x + cw - 2.4, y);
    roofGrad.addColorStop(0, 'rgb(218, 224, 234)');
    roofGrad.addColorStop(0.38, 'rgb(255, 255, 255)');
    roofGrad.addColorStop(0.75, 'rgb(238, 242, 248)');
    roofGrad.addColorStop(1, 'rgb(198, 206, 218)');
    ctx.fillStyle = roofGrad;
    drawRoundedRectPath(
      ctx,
      x + 2.5,
      y + (roundTop ? 4.8 : 1.0),
      cw - 5.0,
      ch - (roundTop ? 5.8 : 2.0) - (roundBottom ? 4.2 : 0),
      2.6
    );
    ctx.fill();

    // Dark side window slits along flanks
    ctx.fillStyle = 'rgb(18, 24, 38)';
    const winStart = y + (roundTop ? 7.5 : 3.2);
    const winH = Math.max(4, ch - (roundTop ? 10 : 6.4) - (roundBottom ? 4 : 0));
    ctx.fillRect(x + 0.55, winStart, 1.35, winH);
    ctx.fillRect(x + cw - 1.9, winStart, 1.35, winH);

    // Secondary livery swoosh/cheek trim (orange for Maha Metro Purple, cyan-aqua for Pink Line!)
    ctx.fillStyle = secondaryTrim;
    if (roundTop) {
      ctx.fillRect(x + 0.7, y + 6.4, 2.0, 3.6);
      ctx.fillRect(x + cw - 2.7, y + 6.4, 2.0, 3.6);
    } else if (roundBottom) {
      ctx.fillRect(x + 0.7, y + ch - 10, 2.0, 3.2);
      ctx.fillRect(x + cw - 2.7, y + ch - 10, 2.0, 3.2);
    }

    // Raised 3D rooftop HVAC module
    ctx.fillStyle = 'rgba(15, 27, 51, 0.16)';
    drawRoundedRectPath(ctx, cx - 3.4, y + ch / 2 - 2.4, 6.8, 5.4, 1.3);
    ctx.fill();
    ctx.fillStyle = 'rgb(248, 250, 252)';
    drawRoundedRectPath(ctx, cx - 3.6, y + ch / 2 - 2.8, 6.8, 5.2, 1.3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 27, 51, 0.25)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  };

  // Coach 1 (Leading Cab), Coach 2 (Center + Pantograph), Coach 3 (Trailing Cab)
  drawCoach(13.2, 19.6, true, false);
  drawCoach(34.4, 16.4, false, false);
  drawCoach(52.4, 17.8, false, true);

  // Articulated ribbed dark gangway bellows between cars
  ctx.fillStyle = 'rgb(24, 30, 44)';
  ctx.fillRect(12.6, 32.5, 14.8, 2.2);
  ctx.fillRect(12.6, 50.5, 14.8, 2.2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(13.2, 33.4, 13.6, 0.55);
  ctx.fillRect(13.2, 51.4, 13.6, 0.55);

  // Sleek metallic pantograph frame on center coach
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.65)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(cx - 3.8, 41.2);
  ctx.lineTo(cx + 3.8, 41.2);
  ctx.moveTo(cx - 3.8, 44.0);
  ctx.lineTo(cx + 3.8, 44.0);
  ctx.moveTo(cx, 39.8);
  ctx.lineTo(cx, 45.2);
  ctx.stroke();

  // Leading glossy-black aerodynamic wrap-around cab glass
  const noseGrad = ctx.createLinearGradient(13, 14, 27, 21);
  noseGrad.addColorStop(0, 'rgb(10, 14, 26)');
  noseGrad.addColorStop(0.55, 'rgb(30, 41, 64)');
  noseGrad.addColorStop(1, 'rgb(10, 14, 26)');
  ctx.fillStyle = noseGrad;
  drawRoundedRectPath(ctx, 13.0, 14.0, 14.0, 6.2, 4.4);
  ctx.fill();

  // Curved corridor bezel framing leading nose (matching Maha Metro photo!)
  ctx.strokeStyle = primaryAccent;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, 18.8, 7.2, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  // Windshield gleam on front cab
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.beginPath();
  ctx.moveTo(15.2, 15.2);
  ctx.lineTo(19.6, 15.2);
  ctx.lineTo(17.5, 19.2);
  ctx.lineTo(14.5, 19.2);
  ctx.closePath();
  ctx.fill();

  // Trailing rear cab glass (darker, smaller)
  ctx.fillStyle = 'rgb(15, 23, 42)';
  drawRoundedRectPath(ctx, 13.8, 64.8, 12.4, 4.4, 3.2);
  ctx.fill();

  // Twin bright warm LED headlights + soft beam cones at leading nose
  ctx.fillStyle = 'rgba(254, 240, 138, 0.42)';
  ctx.beginPath();
  ctx.moveTo(15.4, 13.8);
  ctx.lineTo(12.4, 7.2);
  ctx.lineTo(18.4, 7.2);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(24.6, 13.8);
  ctx.lineTo(21.6, 7.2);
  ctx.lineTo(27.6, 7.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = p.yellow;
  ctx.beginPath();
  ctx.arc(15.4, 14.2, 1.45, 0, Math.PI * 2);
  ctx.arc(24.6, 14.2, 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Subtle crimson rear tail lights at trailing end
  ctx.fillStyle = p.red;
  ctx.beginPath();
  ctx.arc(15.8, 69.2, 1.1, 0, Math.PI * 2);
  ctx.arc(24.2, 69.2, 1.1, 0, Math.PI * 2);
  ctx.fill();

  // Selection luxury gold ring around full 3-car trainset
  if (selected) {
    ctx.strokeStyle = p.yellow;
    ctx.lineWidth = 2.0;
    drawRoundedRectPath(ctx, 10.2, 12.2, 19.6, 59.0, 9);
    ctx.stroke();
  }

  return c;
}

interface VehicleMotion {
  fromLat: number;
  fromLng: number;
  fromBearing: number;
  toLat: number;
  toLng: number;
  toBearing: number;
  curLat: number;
  curLng: number;
  curBearing: number;
  speedKmh: number;
  changedAtMs: number;
}

interface RenderedScreenHit {
  kind: 'bus' | 'train';
  x: number;
  y: number;
  bus?: LivePmpmlBus;
  train?: LiveTrainVehicleItem;
}

/**
 * High-performance single-canvas Google Maps OverlayView rendering ALL 3D PMPML buses
 * and 3D Metro trains at 60fps without per-vehicle DOM portals or pan choppiness.
 */
const CanvasVehiclesOverlay: React.FC<{
  liveBuses: LivePmpmlBus[];
  liveTrains: LiveTrainVehicleItem[];
  selectedLiveBus: LivePmpmlBus | null;
  selectedLiveTrain: LiveTrainVehicleItem | null;
  showOnlyLiveBuses: boolean;
  onHitBus: (bus: LivePmpmlBus) => void;
  onHitTrain: (train: LiveTrainVehicleItem) => void;
}> = ({
  liveBuses,
  liveTrains,
  selectedLiveBus,
  selectedLiveTrain,
  showOnlyLiveBuses,
  onHitBus,
  onHitTrain,
}) => {
  const map = useMap();
  const dataRef = useRef({
    liveBuses,
    liveTrains,
    selectedLiveBus,
    selectedLiveTrain,
    showOnlyLiveBuses,
    onHitBus,
    onHitTrain,
  });
  dataRef.current = {
    liveBuses,
    liveTrains,
    selectedLiveBus,
    selectedLiveTrain,
    showOnlyLiveBuses,
    onHitBus,
    onHitTrain,
  };

  const motionMapRef = useRef<Map<string, VehicleMotion>>(new Map());
  const hitsRef = useRef<RenderedScreenHit[]>([]);

  // Update motion targets whenever new snapshots arrive
  useEffect(() => {
    const now = performance.now();
    const mapStore = motionMapRef.current;
    const seenKeys = new Set<string>();

    const updateTarget = (key: string, lat: number, lng: number, bearing: number, speedKmh: number) => {
      seenKeys.add(key);
      const prev = mapStore.get(key);
      if (!prev) {
        mapStore.set(key, {
          fromLat: lat,
          fromLng: lng,
          fromBearing: bearing,
          toLat: lat,
          toLng: lng,
          toBearing: bearing,
          curLat: lat,
          curLng: lng,
          curBearing: bearing,
          speedKmh,
          changedAtMs: now,
        });
        return;
      }
      const dLat = Math.abs(lat - prev.toLat);
      const dLng = Math.abs(lng - prev.toLng);
      if (dLat > 0.04 || dLng > 0.04) {
        prev.fromLat = lat;
        prev.fromLng = lng;
        prev.curLat = lat;
        prev.curLng = lng;
        prev.fromBearing = bearing;
        prev.curBearing = bearing;
      } else {
        prev.fromLat = prev.curLat;
        prev.fromLng = prev.curLng;
        prev.fromBearing = prev.curBearing;
      }
      prev.toLat = lat;
      prev.toLng = lng;
      prev.toBearing = bearing;
      prev.speedKmh = speedKmh;
      prev.changedAtMs = now;
    };

    for (const bus of liveBuses) {
      updateTarget(`bus:${bus.id}`, bus.lat, bus.lng, bus.bearingDeg, bus.speedKmh);
    }
    for (const tr of liveTrains) {
      updateTarget(`train:${tr.id}`, tr.lat, tr.lng, tr.bearingDeg, tr.speedKmh);
    }
    for (const key of mapStore.keys()) {
      if (!seenKeys.has(key)) mapStore.delete(key);
    }
  }, [liveBuses, liveTrains]);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.OverlayView) return;

    const palette = readCanvasPalette();
    const busSpriteNormal = buildBusSprite('normal', false, palette);
    const busSpriteNormalSelected = buildBusSprite('normal', true, palette);
    const busSpriteAc = buildBusSprite('ac', false, palette);
    const busSpriteAcSelected = buildBusSprite('ac', true, palette);
    const trainSprites = {
      pink: buildTrainSprite('pink', false, palette),
      purple: buildTrainSprite('purple', false, palette),
      aqua: buildTrainSprite('aqua', false, palette),
      pinkSelected: buildTrainSprite('pink', true, palette),
      purpleSelected: buildTrainSprite('purple', true, palette),
      aquaSelected: buildTrainSprite('aqua', true, palette),
    };

    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.pointerEvents = 'none';

    let overlay: google.maps.OverlayView | null = null;
    let mapDivWidth = 0;
    let mapDivHeight = 0;

    class SingleCanvasOverlay extends google.maps.OverlayView {
      onAdd() {
        const panes = this.getPanes();
        if (panes?.overlayLayer) {
          panes.overlayLayer.appendChild(canvas);
        } else if (panes?.floatPane) {
          panes.floatPane.appendChild(canvas);
        }
      }
      draw() {
        renderFrame(performance.now());
      }
      onRemove() {
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      }
    }

    const advanceMotion = (key: string, nowMs: number): VehicleMotion | undefined => {
      const m = motionMapRef.current.get(key);
      if (!m) return undefined;
      const elapsedMs = Math.max(0, nowMs - m.changedAtMs);
      const blendMs = 1400;
      const t = Math.min(1, elapsedMs / blendMs);
      const eased = 1 - Math.pow(1 - t, 3);

      let lat = m.fromLat + (m.toLat - m.fromLat) * eased;
      let lng = m.fromLng + (m.toLng - m.fromLng) * eased;

      if (t >= 1 && m.speedKmh > 2) {
        const driftSec = Math.min(5, (elapsedMs - blendMs) / 1000);
        if (driftSec > 0) {
          const distKm = (m.speedKmh / 3600) * driftSec * 0.65;
          const rad = (m.toBearing * Math.PI) / 180;
          lat += (distKm * Math.cos(rad)) / 111.32;
          lng += (distKm * Math.sin(rad)) / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
        }
      }

      const deltaB = shortestBearingDelta(m.fromBearing, m.toBearing);
      m.curLat = lat;
      m.curLng = lng;
      m.curBearing = (m.fromBearing + deltaB * eased + 360) % 360;
      return m;
    };

    const drawPill = (
      ctx: CanvasRenderingContext2D,
      text: string,
      cx: number,
      bottomY: number,
      bg: string,
      fg: string,
      border: string
    ) => {
      ctx.font = '800 10px "Plus Jakarta Sans", system-ui, sans-serif';
      const padX = 5.5;
      const textW = ctx.measureText(text).width;
      const pillW = Math.ceil(textW + padX * 2);
      const pillH = 15;
      const px = Math.round(cx - pillW / 2);
      const py = Math.round(bottomY - pillH);

      ctx.fillStyle = bg;
      drawRoundedRectPath(ctx, px, py, pillW, pillH, 5);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = border;
      ctx.stroke();

      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, cx, py + pillH / 2 + 0.5);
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

      // Position canvas to span exact container viewport inside overlayLayer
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
      const minCellPx = zoom <= 11 ? 38 : zoom === 12 ? 30 : 22;
      const vehicleScale = zoom <= 11 ? 0.84 : zoom === 12 ? 0.94 : zoom >= 15 ? 1.12 : 1.0;
      const occupiedCells = new Set<string>();
      const hits: RenderedScreenHit[] = [];
      const snap = dataRef.current;

      // 1. Draw luxury 3D-shaded PMPML Normal (Green) & AC e-Bus (White) vehicles
      for (const bus of snap.liveBuses) {
        const m = advanceMotion(`bus:${bus.id}`, nowMs);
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

        const isAc = Boolean(bus.isAc);
        const sprite = isAc
          ? isSel
            ? busSpriteAcSelected
            : busSpriteAc
          : isSel
            ? busSpriteNormalSelected
            : busSpriteNormal;
        const spriteW = 44 * vehicleScale;
        const spriteH = 62 * vehicleScale;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate((m.curBearing * Math.PI) / 180);
        ctx.drawImage(sprite, -spriteW / 2, -spriteH / 2, spriteW, spriteH);
        ctx.restore();

        // Crisp upright Route Number plaque (differentiates Normal Green vs AC White e-Bus cleanly)
        const pillBg = isSel
          ? palette.yellow
          : isAc
            ? palette.white
            : palette.navy;
        const pillFg = isSel || isAc ? palette.ink : palette.white;
        const pillBorder = isSel
          ? palette.ink
          : isAc
            ? palette.green
            : palette.white;
        drawPill(
          ctx,
          bus.routeNumber,
          pt.x,
          pt.y - Math.round(23 * vehicleScale),
          pillBg,
          pillFg,
          pillBorder
        );

        hits.push({ kind: 'bus', x: pt.x, y: pt.y, bus });
      }

      // 2. Draw luxury 3D-shaded 3-Car Pune Metro trainsets (distances strictly in km)
      if (!snap.showOnlyLiveBuses) {
        for (const tr of snap.liveTrains) {
          const m = advanceMotion(`train:${tr.id}`, nowMs);
          if (!m) continue;
          const pt = projection.fromLatLngToContainerPixel(new google.maps.LatLng(m.curLat, m.curLng));
          if (!pt || pt.x < -56 || pt.x > w + 56 || pt.y < -56 || pt.y > h + 56) continue;

          const isSel = snap.selectedLiveTrain?.id === tr.id;
          const spriteKey = isSel ? (`${tr.lineId}Selected` as const) : tr.lineId;
          const sprite = trainSprites[spriteKey] || trainSprites.pink;
          const spriteW = 40 * vehicleScale;
          const spriteH = 76 * vehicleScale;

          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate((m.curBearing * Math.PI) / 180);
          ctx.drawImage(sprite, -spriteW / 2, -spriteH / 2, spriteW, spriteH);
          ctx.restore();

          const kmVal =
            typeof tr.distanceToNextKm === 'number'
              ? `${tr.distanceToNextKm.toFixed(1)} km`
              : `${(tr.etaMinutes * 0.55).toFixed(1)} km`;
          const badgeBg =
            isSel
              ? palette.yellow
              : tr.lineId === 'purple'
                ? palette.violet
                : tr.lineId === 'aqua'
                  ? palette.aqua
                  : palette.pink;
          drawPill(
            ctx,
            kmVal,
            pt.x,
            pt.y - Math.round(27 * vehicleScale),
            badgeBg,
            isSel ? palette.ink : palette.white,
            pOrWhite(isSel, palette)
          );

          hits.push({ kind: 'train', x: pt.x, y: pt.y, train: tr });
        }
      }

      hitsRef.current = hits;
    };

    function pOrWhite(isSel: boolean, p: CanvasPalette): string {
      return isSel ? p.ink : p.white;
    }

    overlay = new SingleCanvasOverlay();
    overlay.setMap(map);

    let rafId: number | null = null;
    const loop = (nowMs: number) => {
      renderFrame(nowMs);
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    // Hit-test clicks cleanly via Google Maps native click event (zero pan/zoom interference)
    const clickListener = map.addListener('click', (ev: google.maps.MapMouseEvent) => {
      if (!ev.latLng || !overlay) return;
      const projection = overlay.getProjection();
      if (!projection) return;
      const clickPt = projection.fromLatLngToContainerPixel(ev.latLng);
      if (!clickPt) return;

      const hits = hitsRef.current;
      let best: RenderedScreenHit | null = null;
      let bestDistSq = 28 * 28; // 56px hit diameter
      // Reverse iterate so topmost sprites (trains / latest buses) win
      for (let i = hits.length - 1; i >= 0; i -= 1) {
        const hItem = hits[i];
        const dx = clickPt.x - hItem.x;
        const dy = clickPt.y - hItem.y;
        const dSq = dx * dx + dy * dy;
        if (dSq <= bestDistSq) {
          bestDistSq = dSq;
          best = hItem;
        }
      }
      if (!best) return;
      if (best.kind === 'train' && best.train) {
        dataRef.current.onHitTrain(best.train);
      } else if (best.kind === 'bus' && best.bus) {
        dataRef.current.onHitBus(best.bus);
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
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
      debounceTimer = window.setTimeout(emitBounds, 180);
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

    // 1. Base Pune Metro lines (Blue Line (Aqua), Purple Line, Pink Line)
    for (const line of lines) {
      const path = line.stations.map((s) => ({ lat: s.lat, lng: s.lng }));
      if (path.length < 2) continue;
      const strokeColor = readTokenColor(tokenToCssVar(line.colorVar)) || pinkColor;
      created.push(
        new google.maps.Polyline({
          map,
          path,
          strokeColor,
          strokeWeight: 5,
          strokeOpacity: hasFocusOverlay ? 0.35 : 0.88,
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
  selectedLiveTrain = null,
  onSelectTrain,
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
  const configuredMapId = rawMapId && rawMapId !== 'DEMO_MAP_ID' ? rawMapId : undefined;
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

  const handleHitBus = useCallback(
    (bus: LivePmpmlBus) => {
      onSelectTrain?.(null);
      onSelectBus?.(bus);
      openInfo(null, {
        kind: 'bus',
        id: bus.id,
        title: `PMPML ${bus.routeNumber} · ${bus.vehicleNumber}`,
        subtitle: `Next: ${bus.nextStopName || 'En route'} → ${bus.destinationName}`,
        badge: bus.source === 'reclaim_live' ? 'LIVE GPS' : 'GTFS SCHEDULE',
        position: { lat: bus.lat, lng: bus.lng },
      });
    },
    [onSelectBus, onSelectTrain, openInfo]
  );

  const handleHitTrain = useCallback(
    (tr: LiveTrainVehicleItem) => {
      onSelectBus?.(null);
      onSelectTrain?.(tr);
      const nextKm = typeof tr.distanceToNextKm === 'number' ? tr.distanceToNextKm.toFixed(1) : '0.8';
      const traveledKm = typeof tr.distanceTraveledKm === 'number' ? tr.distanceTraveledKm.toFixed(1) : '4.2';
      const remKm = typeof tr.remainingRouteKm === 'number' ? tr.remainingRouteKm.toFixed(1) : '8.5';
      openInfo(null, {
        kind: 'train',
        id: tr.id,
        title: `${tr.lineLabel || 'Pune Metro'} · ${tr.directionLabel}`,
        subtitle: `Next: ${tr.nextStationName} (${nextKm} km) · ${traveledKm} km done / ${remKm} km left`,
        badge: tr.source === 'gtfs-rt' ? 'GTFS-RT LIVE' : 'METRO LIVE',
        position: { lat: tr.lat, lng: tr.lng },
      });
    },
    [onSelectBus, onSelectTrain, openInfo]
  );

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
    return [{ lat: startLat, lng: startLng }, activeRoute.destination.coords];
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
                              ? 'w-3 h-3 bg-[var(--white)] border-2 border-dashed border-[var(--muted)]'
                              : `w-3.5 h-3.5 ${bgClass} border-2 border-[var(--white)] shadow-sm`
                      }`}
                    />
                  </TransitMapMarker>
                );
              })
            )}

          {/* 2. Single 60fps Canvas Layer for ALL 3D PMPML Buses & 3D Metro Trains */}
          <CanvasVehiclesOverlay
            liveBuses={liveBuses}
            liveTrains={liveTrains}
            selectedLiveBus={selectedLiveBus}
            selectedLiveTrain={selectedLiveTrain}
            showOnlyLiveBuses={showOnlyLiveBuses}
            onHitBus={handleHitBus}
            onHitTrain={handleHitTrain}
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
              >
                <div className="w-2.5 h-2.5 rounded-full bg-[var(--white)] border-2 border-[var(--green)] shadow-sm" />
              </TransitMapMarker>
            ))}

          {/* 4. User Live GPS Blue Dot */}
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

          {/* 5. Focused Street or Landmark Pin */}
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
                  subtitle: 'Selected Pune location',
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

          {/* 6. PMPML Bus Drop Stop Marker for Active Plan */}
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

          {/* 8. Active Plan Final Destination Pin */}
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
              <div className="max-w-[220px] p-0.5 text-[var(--ink)]">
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
