import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPmpmlRouteDetail,
  projectBusForwardOnRoute,
  projectCachedBusToNow,
  samplePolylineAtProgressM,
  type LivePmpmlBus,
} from './pmpmlLive';

test('samplePolylineAtProgressM interpolates coordinates and bearing monotonically', () => {
  const shape: [number, number][] = [
    [18.52, 73.85],
    [18.5209, 73.85],
  ];
  const cumDistM = [0, 100.188];
  const mid = samplePolylineAtProgressM(shape, cumDistM, 50.094);
  assert.ok(mid.lat > 18.5204 && mid.lat < 18.5205);
  assert.equal(mid.lng, 73.85);
  assert.ok(mid.bearingDeg >= 0 && mid.bearingDeg <= 360);
});

test('projectBusForwardOnRoute advances along route shape proportional to GPS age and speed', () => {
  const route = getPmpmlRouteDetail('324');
  assert.ok(route && route.stops.length >= 3, 'expected route 324 with >= 3 stops');
  const firstStop = route.stops[0];
  const fixEpochSec = 1_765_000_000;
  const nowMs = (fixEpochSec + 10) * 1000;

  const base = projectBusForwardOnRoute({
    routeId: route.routeId,
    rawLat: firstStop.lat,
    rawLng: firstStop.lng,
    fixEpochSec,
    nowMs: fixEpochSec * 1000,
    speedKmh: 21.6,
    isStationary: false,
    rawBearingDeg: 0,
  });
  assert.ok(base, 'expected base route snap');
  assert.equal(base.projectedMeters, 0);

  const projected = projectBusForwardOnRoute({
    routeId: route.routeId,
    rawLat: firstStop.lat,
    rawLng: firstStop.lng,
    fixEpochSec,
    nowMs,
    speedKmh: 21.6, // 6 m/s -> 10s * 6 = 60 m
    isStationary: false,
    rawBearingDeg: 0,
  });
  assert.ok(projected, 'expected forward projection');
  assert.ok(
    projected.projectedMeters >= 50 && projected.projectedMeters <= 70,
    `expected ~60m advance over 10s at 21.6 km/h, got ${projected.projectedMeters}m`
  );
  assert.ok(projected.progressMeters > base.progressMeters);
});

test('projectBusForwardOnRoute enforces signal-stop stationary guard (0m advance)', () => {
  const route = getPmpmlRouteDetail('324');
  assert.ok(route && route.stops.length >= 2);
  const stop0 = route.stops[0];
  const fixEpochSec = 1_765_000_000;

  const stationary = projectBusForwardOnRoute({
    routeId: route.routeId,
    rawLat: stop0.lat,
    rawLng: stop0.lng,
    fixEpochSec,
    nowMs: (fixEpochSec + 18) * 1000,
    speedKmh: 0,
    isStationary: true,
    rawBearingDeg: 15,
  });
  assert.ok(stationary);
  assert.equal(stationary.projectedMeters, 0);
  assert.equal(stationary.lat, stop0.lat);
  assert.equal(stationary.lng, stop0.lng);
});

test('projectBusForwardOnRoute enforces bus-stop arrival guard and stale-beacon cap', () => {
  const route = getPmpmlRouteDetail('324');
  assert.ok(route && route.stops.length >= 3);
  const stop1 = route.stops[1];
  const stop2 = route.stops[2];
  const nearStop2Lat = stop1.lat * 0.15 + stop2.lat * 0.85;
  const nearStop2Lng = stop1.lng * 0.15 + stop2.lng * 0.85;
  const fixEpochSec = 1_765_000_000;

  // High speed + 20s age should still stop cleanly before stop2 instead of overshooting
  const beforeStop = projectBusForwardOnRoute({
    routeId: route.routeId,
    rawLat: nearStop2Lat,
    rawLng: nearStop2Lng,
    fixEpochSec,
    nowMs: (fixEpochSec + 20) * 1000,
    speedKmh: 45,
    isStationary: false,
    rawBearingDeg: 45,
  });
  assert.ok(beforeStop);
  assert.equal(beforeStop.nextStopName, stop2.name);

  // Stale 10-minute beacon must stay bounded <= 220m from raw GPS fix
  const stale = projectBusForwardOnRoute({
    routeId: route.routeId,
    rawLat: route.stops[0].lat,
    rawLng: route.stops[0].lng,
    fixEpochSec,
    nowMs: (fixEpochSec + 600) * 1000,
    speedKmh: 45,
    isStationary: false,
    rawBearingDeg: 0,
  });
  assert.ok(stale);
  assert.ok(
    stale.projectedMeters <= 220,
    `expected stale beacon projection <= 220m, got ${stale.projectedMeters}m`
  );
});

test('projectCachedBusToNow preserves rawLat/rawLng and advances smoothly without compounding drift', () => {
  const route = getPmpmlRouteDetail('324');
  assert.ok(route && route.stops.length >= 3);
  const stop0 = route.stops[0];
  const fixEpochSec = 1_765_000_000;

  const baseBus: LivePmpmlBus = {
    id: 'live-TEST-324',
    registration: 'MH12TEST324',
    routeId: route.routeId,
    routeNumber: route.routeNumber,
    routeName: route.routeName,
    headsign: route.headsign,
    direction: route.direction,
    lat: stop0.lat,
    lng: stop0.lng,
    rawLat: stop0.lat,
    rawLng: stop0.lng,
    bearingDeg: 0,
    isAc: true,
    isMetroFeeder: true,
    serviceCategory: 'REGULAR',
    nextStopName: route.stops[1].name,
    etaNextStopSec: 60,
    speedKmh: 24,
    isStationary: false,
    fareMinInr: 15,
    fareMaxInr: 30,
    frequencyMin: 15,
    fixEpochSec,
    source: 'reclaim_live',
    updatedAtIso: new Date(fixEpochSec * 1000).toISOString(),
  };

  const t1 = projectCachedBusToNow(baseBus, (fixEpochSec + 4) * 1000);
  const t2 = projectCachedBusToNow(baseBus, (fixEpochSec + 8) * 1000);
  // Projecting from already-projected t1 at same t2 timestamp must produce identical progress (no compounding)
  const t2FromT1 = projectCachedBusToNow(t1, (fixEpochSec + 8) * 1000);

  assert.equal(t2.rawLat, stop0.lat);
  assert.equal(t2.rawLng, stop0.lng);
  assert.equal(t2.serverNowMs, (fixEpochSec + 8) * 1000);
  assert.ok((t2.projectedMeters ?? 0) > (t1.projectedMeters ?? 0));
  assert.equal(t2.projectedMeters, t2FromT1.projectedMeters);
  assert.equal(t2.lat, t2FromT1.lat);
  assert.equal(t2.lng, t2FromT1.lng);
});
