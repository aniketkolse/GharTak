import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTimetableProjectedTrains } from './liveTrains';
import { getLivePmpmlBuses, getPmpmlRouteDetail } from './pmpmlLive';

test('computeTimetableProjectedTrains emits labeled timetable-projected trains with km telemetry across all 3 lines', () => {
  const peakResult = computeTimetableProjectedTrains({ timeIST: '09:00' });
  assert.equal(peakResult.source, 'timetable-projected');
  assert.equal(peakResult.serviceActive, true);
  assert.ok(peakResult.trains.length >= 6, `expected active trains across lines at 09:00 IST, got ${peakResult.trains.length}`);

  const pinkTrains = peakResult.trains.filter((t) => t.lineId === 'pink');
  const purpleTrains = peakResult.trains.filter((t) => t.lineId === 'purple');
  const aquaTrains = peakResult.trains.filter((t) => t.lineId === 'aqua');

  assert.ok(pinkTrains.length >= 2, 'expected Pink Line trains at 09:00 IST');
  assert.ok(purpleTrains.length >= 2, 'expected Purple Line trains at 09:00 IST');
  assert.ok(aquaTrains.length >= 2, 'expected Blue Line (Aqua) trains at 09:00 IST');

  for (const train of [...pinkTrains, ...purpleTrains, ...aquaTrains]) {
    assert.equal(train.source, 'timetable-projected');
    assert.ok(train.lat >= 18.3 && train.lat <= 18.8);
    assert.ok(train.lng >= 73.5 && train.lng <= 74.2);
    assert.equal(typeof train.distanceToNextKm, 'number');
    assert.equal(typeof train.distanceTraveledKm, 'number');
    assert.equal(typeof train.remainingRouteKm, 'number');
    assert.equal(typeof train.totalRouteKm, 'number');
    assert.ok((train.totalRouteKm ?? 0) > 0);
  }

  assert.ok(aquaTrains.every((t) => t.lineLabel === 'Blue Line (Aqua)'));
  assert.ok(purpleTrains.every((t) => t.lineLabel === 'Purple Line'));
  assert.ok(pinkTrains.every((t) => t.lineLabel === 'Pink Line'));
});

test('computeTimetableProjectedTrains filters strictly by lineId and respects night closed window', () => {
  const pinkOnly = computeTimetableProjectedTrains({ timeIST: '18:30', lineId: 'pink' });
  assert.ok(pinkOnly.trains.every((t) => t.lineId === 'pink'));

  const nightResult = computeTimetableProjectedTrains({ timeIST: '02:15' });
  assert.equal(nightResult.serviceActive, false);
  assert.equal(nightResult.trains.length, 6);
  assert.ok(
    nightResult.trains.every((t) => t.speedKmh === 0 && t.status === 'STOPPED_AT'),
    'expected all night trains to be stationary parked at terminal ends'
  );
});

test('getLivePmpmlBuses synthesizes active Ring Road and Pune city buses without missing compiled JSON', async () => {
  const feed = await getLivePmpmlBuses({ limit: 80 });
  assert.ok(feed.buses.length > 0, 'expected synthesized live PMPML buses across Pune');

  const ringRoute = await getPmpmlRouteDetail('RING-S1');
  assert.ok(ringRoute, 'expected Small Ring Road RING-S1 route detail');
  assert.ok((ringRoute?.shape.length ?? 0) >= 6);
  assert.ok((ringRoute?.stops.length ?? 0) >= 6);
});
