import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLiveBusScheduleForCandidates,
  getPmpmlRouteDetail,
  projectBusForwardOnRoute,
  projectCachedBusToNow,
  samplePolylineAtProgressM,
  setLivePmpmlBusesForTests,
  type LivePmpmlBus,
} from './pmpmlLive';
import { loadPmpmlIndex } from './doorToDoorEngine';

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

test('getLiveBusScheduleForCandidates orders repeated arrivals chronologically (64 -> 144 -> 64) and flags Live GPS unavailable routes', () => {
  const index = loadPmpmlIndex();
  const r64 = index.routes.find((r) => r.routeNumber === '64' && r.routeId && r.stopIds.length >= 12);
  const r144 = index.routes.find(
    (r) => r.routeNumber === '144' && r.routeId && r.stopIds.length >= 12
  );
  assert.ok(r64 && r64.routeId, 'Expected GTFS route 64 with >= 12 stops');
  assert.ok(r144 && r144.routeId, 'Expected GTFS route 144 with >= 12 stops');

  const board64Idx = 7;
  const drop64Idx = r64.stopIds.length - 1;
  const board144Idx = 7;
  const drop144Idx = r144.stopIds.length - 1;

  const stop64Early = index.stops[r64.stopIds[0]];
  const stop64Mid = index.stops[r64.stopIds[5]];
  const stop64Past = index.stops[r64.stopIds[r64.stopIds.length - 1]];
  const stop144Mid = index.stops[r144.stopIds[3]];
  assert.ok(stop64Early && stop64Mid && stop64Past && stop144Mid);

  const nowMs = Date.parse('2026-12-08T05:50:00Z'); // 11:20 AM IST
  const fixEpochSec = Math.floor(nowMs / 1000) - 8;

  const mkBus = (
    id: string,
    routeId: string,
    routeNumber: string,
    lat: number,
    lng: number,
    source: 'reclaim_live' | 'gtfs_schedule_realtime' = 'reclaim_live'
  ): LivePmpmlBus => ({
    id,
    registration: `MH12${id.toUpperCase()}`,
    routeId,
    routeNumber,
    routeName: `Route ${routeNumber}`,
    headsign: `To Drop`,
    direction: 'UP',
    lat,
    lng,
    rawLat: lat,
    rawLng: lng,
    bearingDeg: 0,
    isAc: false,
    isMetroFeeder: false,
    serviceCategory: 'REGULAR',
    nextStopName: 'Stop',
    etaNextStopSec: 60,
    speedKmh: 20,
    isStationary: false,
    fareMinInr: 10,
    fareMaxInr: 30,
    frequencyMin: 15,
    fixEpochSec,
    source,
    updatedAtIso: new Date(fixEpochSec * 1000).toISOString(),
  });

  try {
    setLivePmpmlBusesForTests({
      fetchedAtMs: nowMs,
      buses: [
        // Closest: Bus 64 just 2 stops before boarding
        mkBus('b64-first', r64.routeId, '64', stop64Mid.lat, stop64Mid.lng),
        // Second: Bus 144 4 stops before boarding
        mkBus('b144-second', r144.routeId, '144', stop144Mid.lat, stop144Mid.lng),
        // Third: Another Bus 64 much farther back at stop 0 (repeats route 64!)
        mkBus('b64-third', r64.routeId, '64', stop64Early.lat, stop64Early.lng),
        // Must be excluded: already passed the boarding stop
        mkBus('b64-past', r64.routeId, '64', stop64Past.lat, stop64Past.lng),
        // Must be excluded: synthetic non-live bus
        mkBus('b64-fake', r64.routeId, '64', stop64Mid.lat, stop64Mid.lng, 'gtfs_schedule_realtime'),
      ],
    });

    const sched = getLiveBusScheduleForCandidates({
      candidates: [
        {
          routeId: r64.routeId,
          routeNumber: '64',
          boardingStopId: r64.stopIds[board64Idx],
          dropStopId: r64.stopIds[drop64Idx],
        },
        {
          routeId: r144.routeId,
          routeNumber: '144',
          boardingStopId: r144.stopIds[board144Idx],
          dropStopId: r144.stopIds[drop144Idx],
        },
      ],
      allVerifiedRouteNumbers: ['64', '144', '999-TEST'],
      nowMs,
    });

    assert.equal(sched.liveFeedAvailable, true);
    assert.deepEqual(
      sched.liveArrivals.map((a) => a.routeNumber),
      ['64', '144', '64'],
      'Chronological queue must preserve repeated route numbers like 64 -> 144 -> 64'
    );
    assert.ok(sched.nextBus);
    assert.equal(sched.nextBus.routeNumber, '64');
    assert.match(sched.nextBus.arrivalTimeText, /^\d{1,2}:\d{2}\s(AM|PM)$/);
    assert.ok(sched.secondBus);
    assert.equal(sched.secondBus.arrival.routeNumber, '144');
    assert.equal(
      sched.secondBus.afterFirstMin,
      Math.max(0, sched.secondBus.arrival.etaMin - sched.nextBus.etaMin)
    );
    assert.deepEqual(sched.liveRouteNumbers, ['64', '144']);
    assert.deepEqual(sched.routesWithoutLiveGps, ['999-TEST']);

    // Synthetic-only feed must report liveFeedAvailable: false with zero fake arrivals
    setLivePmpmlBusesForTests({
      fetchedAtMs: nowMs,
      buses: [
        mkBus('b64-only-fake', r64.routeId, '64', stop64Mid.lat, stop64Mid.lng, 'gtfs_schedule_realtime'),
      ],
    });
    const noLive = getLiveBusScheduleForCandidates({
      candidates: [
        {
          routeId: r64.routeId,
          routeNumber: '64',
          boardingStopId: r64.stopIds[board64Idx],
          dropStopId: r64.stopIds[drop64Idx],
        },
      ],
      allVerifiedRouteNumbers: ['64', '999-TEST'],
      nowMs,
    });
    assert.equal(noLive.liveArrivals.length, 0);
    assert.equal(noLive.nextBus, null);
    assert.equal(noLive.secondBus, null);
    assert.deepEqual(noLive.routesWithoutLiveGps, ['64', '999-TEST']);
  } finally {
    setLivePmpmlBusesForTests(null);
  }
});

