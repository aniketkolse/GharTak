import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAutoFare,
  findPmpmlBuses,
  getLiveAlerts,
  getMapPayload,
  getMetroSchedule,
  getNetwork,
  getPmpmlRoutes,
  resolveStation,
} from './transitEngine';

async function fare(distanceKm: number, timeIST?: string, luggageCount = 0) {
  const result = await calculateAutoFare({ distanceKm, timeIST, luggageCount, lang: 'en' });
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  return result.ok ? result.data : null;
}

test('RTA auto fare reproduces the verified meter exactly', async () => {
  const cases: Array<[number, number]> = [
    [1.0, 30],
    [1.5, 30],
    [2.0, 40],
    [3.0, 60],
    [5.0, 100],
    [10.0, 200],
  ];
  for (const [km, expected] of cases) {
    const data = await fare(km, '12:00');
    assert.equal(data?.finalFareInr, expected, `${km} km should be ₹${expected}`);
    assert.equal(data?.isNightWindow, false, `${km} km at 12:00 IST is not night`);
  }
});

test('RTA night surcharge applies only inside 00:00-05:00 IST', async () => {
  const night = await fare(10, '01:30');
  assert.equal(night?.isNightWindow, true);
  assert.equal(night?.nightSurchargeInr, 50);
  assert.equal(night?.finalFareInr, 250);

  const lateEvening = await fare(10, '23:15');
  assert.equal(lateEvening?.isNightWindow, false);
  assert.equal(lateEvening?.nightSurchargeInr, 0);
  assert.equal(lateEvening?.finalFareInr, 200);
  assert.ok(lateEvening?.noSurchargeNote, 'expected an explicit 21:00–23:59 no-surcharge note');

  const boundary = await fare(10, '05:00');
  assert.equal(boundary?.isNightWindow, false, '05:00 is the exclusive end of the night window');
});

test('RTA luggage fee is itemised and additive', async () => {
  const data = await fare(10, '12:00', 2);
  assert.equal(data?.luggageCount, 2);
  assert.equal(data?.luggageFeeInr, 6);
  assert.equal(data?.finalFareInr, 206);
  assert.ok(data?.luggageFeeNote);
});

test('auto fare rejects both modes at once and invalid distance', async () => {
  const both = await calculateAutoFare({
    distanceKm: 5,
    fromStationId: 'wakad-chowk',
    destinationText: 'Wipro',
  });
  assert.equal(both.ok, false);
  if (!both.ok) assert.equal(both.code, 'BAD_REQUEST');

  const tooFar = await calculateAutoFare({ distanceKm: 99 });
  assert.equal(tooFar.ok, false);
  if (!tooFar.ok) assert.equal(tooFar.code, 'BAD_REQUEST');
});

test('closed Baner Gaon redirects to an OPEN station and says so', () => {
  const result = getMetroSchedule({ from: 'Baner Gaon', to: 'District Court', lang: 'en' });
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  if (!result.ok) return;
  assert.equal(result.data.redirect.fromChanged, true);
  assert.equal(result.data.from.id, 'aundh');
  assert.equal(result.data.from.status, 'OPEN');
  assert.ok(result.data.redirect.notice && result.data.redirect.notice.includes('Aundh'));
});

test('all four verified closed Pink stations redirect to an OPEN station', () => {
  const cases: Array<[string, string]> = [
    ['baner-gaon', 'aundh'],
    ['baner-pashan-link-road', 'aundh'],
    ['bhosalenagar-rbi', 'pune-university'],
    ['PMR-22', 'district-court'],
  ];
  for (const [closed, expected] of cases) {
    const result = getMetroSchedule({ from: closed, to: 'Maan', lang: 'en' });
    assert.equal(result.ok, true, `${closed}: ${result.ok ? '' : result.error}`);
    if (!result.ok) continue;
    assert.equal(result.data.redirect.fromChanged, true, `${closed} should redirect`);
    assert.equal(result.data.from.id, expected, `${closed} should land on ${expected}`);
    assert.equal(result.data.from.status, 'OPEN', `${closed} must land on an OPEN station`);
  }
});

test('Pink Line distance and fare match the published slab chart', () => {
  const wakad = getMetroSchedule({ from: 'Wakad Chowk', to: 'District Court', lang: 'en' });
  assert.equal(wakad.ok, true, wakad.ok ? '' : wakad.error);
  if (wakad.ok) {
    assert.equal(wakad.data.legs.length, 1);
    assert.equal(wakad.data.totalFareInr, 49, '14–15 km must be ₹49');
    assert.ok(wakad.data.totalDistanceKm > 13 && wakad.data.totalDistanceKm < 16);
  }

  const endToEnd = getMetroSchedule({ from: 'Maan', to: 'District Court', lang: 'en' });
  assert.equal(endToEnd.ok, true, endToEnd.ok ? '' : endToEnd.error);
  if (endToEnd.ok) {
    assert.equal(endToEnd.data.totalFareInr, 62, 'end-to-end must be ₹62');
    assert.ok(Math.abs(endToEnd.data.totalDistanceKm - 23.2) < 0.5);
  }
});

test('Pink Line departures are timetable-derived, never live GPS', () => {
  const result = getMetroSchedule({
    from: 'Wakad Chowk',
    to: 'District Court',
    timeIST: '10:02',
    lang: 'en',
  });
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  if (!result.ok) return;
  const leg = result.data.legs[0];
  assert.ok(leg.nextDepartures.length > 0);
  assert.ok(leg.nextDepartures.every((d) => d.basis === 'timetable'));
  assert.ok(leg.nextDepartures.every((d) => d.minutesFromNow >= 0));
  assert.equal(leg.nextDepartures[0].estimatedAt, '10:06');
});

test('service-ended stations report a last-train warning instead of inventing a train', () => {
  const result = getMetroSchedule({
    from: 'Wakad Chowk',
    to: 'District Court',
    timeIST: '23:59',
    lang: 'en',
  });
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  if (!result.ok) return;
  const leg = result.data.legs[0];
  assert.equal(leg.serviceEnded, true);
  assert.equal(leg.nextDepartures.length, 0);
  assert.ok(leg.lastTrainWarning);
});

test('Pink to Maha Metro interchange is at District Court with a separate ticket', () => {
  const result = getMetroSchedule({ from: 'Wakad Chowk', to: 'Swargate', lang: 'en' });
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  if (!result.ok) return;
  assert.equal(result.data.legs.length, 2);
  assert.equal(result.data.interchange.required, true);
  assert.equal(result.data.interchange.at, 'district-court');
  assert.equal(result.data.interchange.separateTicket, true);
  assert.equal(result.data.interchange.footbridgeMeters, 150);
  assert.equal(result.data.tickets.length, 2);
  assert.ok(result.data.tickets.some((t) => t.operator === 'pink'));
  assert.ok(result.data.tickets.some((t) => t.operator === 'maha'));
});

test('Purple to Aqua is one Maha Metro ticket, not two', () => {
  const result = getMetroSchedule({ from: 'PCMC', to: 'Ramwadi', lang: 'en' });
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  if (!result.ok) return;
  assert.equal(result.data.legs.length, 2);
  assert.equal(result.data.interchange.separateTicket, false);
  assert.equal(result.data.tickets.length, 1);
  assert.equal(result.data.tickets[0].operator, 'maha');
  assert.ok(result.data.totalFareInr <= 35, 'Maha Metro caps at ₹35');
});

test('same station and unknown station are rejected with typed codes', () => {
  const same = getMetroSchedule({ from: 'Wakad Chowk', to: 'Wakad Chowk' });
  assert.equal(same.ok, false);
  if (!same.ok) assert.equal(same.code, 'BAD_REQUEST');

  const unknown = getMetroSchedule({ from: 'Atlantis', to: 'Wakad Chowk' });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.code, 'NOT_FOUND');
});

test('PMPML search returns verified Wakad → Pimple Gurav shuttles', () => {
  const result = findPmpmlBuses({
    stationId: 'wakad-chowk',
    destinationText: 'Pimple Gurav',
    lang: 'en',
  });
  assert.equal(result.ok, true, result.ok ? '' : result.error);
  if (!result.ok) return;
  const numbers = result.data.matches.map((m) => m.routeNumber);
  assert.ok(numbers.includes('MS-53'), `expected MS-53, got ${numbers.join(', ')}`);
  assert.ok(numbers.includes('MS-54'), `expected MS-54, got ${numbers.join(', ')}`);
  assert.equal(result.data.fallbackUsed, false);
});

test('PMPML bus-number lookup normalises "bus 53" and "MS 53"', () => {
  for (const query of ['53', 'bus 53', 'MS-53', 'MS 53']) {
    const result = findPmpmlBuses({ busNumber: query });
    assert.equal(result.ok, true, `${query}: ${result.ok ? '' : result.error}`);
    if (!result.ok) continue;
    assert.ok(
      result.data.matches.some((m) => m.routeNumber === 'MS-53'),
      `${query} should resolve to MS-53`
    );
  }
});

test('PMPML search requires at least one filter', () => {
  const result = findPmpmlBuses({});
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'BAD_REQUEST');
});

test('live alerts drop expired reports and filter by exit', () => {
  const now = Date.now();
  const alerts = getLiveAlerts(
    { stationId: 'wakad-chowk', exitNumber: '1', nowMs: now, lang: 'en' },
    [
      { id: 'a', stationId: 'wakad-chowk', exit: 'Exit 1', problemType: 'NO_AUTOS', expiresAtMs: now + 60_000, confirmations: 4 },
      { id: 'b', stationId: 'wakad-chowk', exit: 'Exit 2', problemType: 'LIFT_BROKEN', expiresAtMs: now + 60_000, confirmations: 9 },
      { id: 'c', stationId: 'wakad-chowk', exit: 'Exit 1', problemType: 'CROWDED', expiresAtMs: now - 1, confirmations: 20 },
    ]
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].reportId, 'a');
  assert.equal(alerts[0].summary, 'No autos at the stand');
});

test('map payload exposes all three lines with colour variables', () => {
  const payload = getMapPayload();
  assert.equal(payload.lines.length, 3);
  assert.deepEqual(
    payload.lines.map((l) => l.id),
    ['pink', 'purple', 'aqua']
  );
  assert.equal(payload.lines.find((l) => l.id === 'purple')?.colorVar, '--color-purple-line');
  assert.equal(payload.lines.find((l) => l.id === 'aqua')?.colorVar, '--color-aqua-line');
});

test('network and PMPML files stay internally consistent', () => {
  const network = getNetwork();
  assert.equal(network.lines.find((l) => l.id === 'pink')?.membership.length, 23);
  assert.equal(network.lines.find((l) => l.id === 'purple')?.membership.length, 14);
  assert.equal(network.lines.find((l) => l.id === 'aqua')?.membership.length, 16);

  const routes = getPmpmlRoutes();
  assert.ok(routes.length >= 30);
  assert.equal(new Set(routes.map((r) => r.routeNumber)).size, routes.length);

  const shivajinagar = resolveStation('Shivajinagar');
  assert.equal(shivajinagar?.member.status, 'OPEN', 'Purple Line Shivajinagar is open');
});
