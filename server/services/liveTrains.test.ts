import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTimetableProjectedTrains } from './liveTrains';

test('computeTimetableProjectedTrains emits labeled timetable-projected trains during peak IST hours', () => {
  const peakResult = computeTimetableProjectedTrains({ timeIST: '09:00' });
  assert.equal(peakResult.source, 'timetable-projected');
  assert.equal(peakResult.serviceActive, true);
  assert.ok(peakResult.trains.length >= 6, `expected active trains across lines at 09:00 IST, got ${peakResult.trains.length}`);

  const pinkTrains = peakResult.trains.filter((t) => t.lineId === 'pink');
  assert.ok(pinkTrains.length >= 2, 'expected Pink Line trains at 09:00 IST');
  for (const train of pinkTrains) {
    assert.equal(train.source, 'timetable-projected');
    assert.ok(train.lat >= 18.4 && train.lat <= 18.7);
    assert.ok(train.lng >= 73.6 && train.lng <= 74.0);
  }
});

test('computeTimetableProjectedTrains filters strictly by lineId and respects night closed window', () => {
  const pinkOnly = computeTimetableProjectedTrains({ timeIST: '18:30', lineId: 'pink' });
  assert.ok(pinkOnly.trains.every((t) => t.lineId === 'pink'));

  const nightResult = computeTimetableProjectedTrains({ timeIST: '02:15' });
  assert.equal(nightResult.serviceActive, false);
  assert.equal(nightResult.trains.length, 0);
});
