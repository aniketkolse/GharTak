import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculatePuneAutoFare,
  geocodePunePlace,
  isWithinPuneBounds,
  loadMetroStations,
  loadPmpmlIndex,
  planDoorToDoorTrip,
} from './doorToDoorEngine.js';

test('calculatePuneAutoFare: 4.0 km daytime equals ₹80 (₹30 + 2.5 × ₹20)', () => {
  // 14:30 IST -> 09:00 UTC
  const daytimeDate = new Date('2026-12-05T09:00:00Z');
  const fare = calculatePuneAutoFare(4.0, { currentTimeIST: daytimeDate });
  assert.equal(fare.baseFareInr, 30);
  assert.equal(fare.extraDistanceKm, 2.5);
  assert.equal(fare.extraFareInr, 50);
  assert.equal(fare.dayFareInr, 80);
  assert.equal(fare.isNightWindow, false);
  assert.equal(fare.nightSurchargeInr, 0);
  assert.equal(fare.finalFareInr, 80);
  assert.equal(fare.approxMinInr, 60);
  assert.equal(fare.approxMaxInr, 100);
  assert.match(fare.breakdownText, /₹30.*₹50.*₹80/);
});

test('calculatePuneAutoFare: 4.0 km at 01:30 IST includes +25% night surcharge = ₹100', () => {
  // 01:30 IST -> 20:00 UTC previous day
  const nightDate = new Date('2026-12-04T20:00:00Z');
  const fare = calculatePuneAutoFare(4.0, { currentTimeIST: nightDate });
  assert.equal(fare.isNightWindow, true);
  assert.equal(fare.dayFareInr, 80);
  assert.equal(fare.nightSurchargeInr, 20);
  assert.equal(fare.finalFareInr, 100);
});

test('calculatePuneAutoFare: luggage adds ₹3 per large bag', () => {
  const daytimeDate = new Date('2026-12-05T09:00:00Z');
  const fare = calculatePuneAutoFare(1.2, { currentTimeIST: daytimeDate, luggageCount: 2 });
  assert.equal(fare.baseFareInr, 30);
  assert.equal(fare.extraFareInr, 0);
  assert.equal(fare.luggageFeeInr, 6);
  assert.equal(fare.finalFareInr, 36);
  assert.equal(fare.approxMinInr, 30);
  assert.equal(fare.approxMaxInr, 56);
});

test('calculatePuneAutoFare: minimum ₹30 fare floors approx range at ₹30–₹50', () => {
  const daytimeDate = new Date('2026-12-05T09:00:00Z');
  const fare = calculatePuneAutoFare(1.0, { currentTimeIST: daytimeDate });
  assert.equal(fare.finalFareInr, 30);
  assert.equal(fare.approxMinInr, 30);
  assert.equal(fare.approxMaxInr, 50);
});

test('loadMetroStations: 53 total stations, Pink Line has 19 OPEN and 4 CLOSED', () => {
  const stations = loadMetroStations();
  const pink = stations.filter((s) => s.line === 'pink');
  const purple = stations.filter((s) => s.line === 'purple');
  const aqua = stations.filter((s) => s.line === 'aqua');

  assert.equal(pink.length, 23);
  assert.equal(purple.length, 14);
  assert.equal(aqua.length, 16);
  assert.equal(pink.filter((s) => s.status === 'open').length, 19);
  assert.equal(pink.filter((s) => s.status === 'closed').length, 4);

  const closedIds = new Set(pink.filter((s) => s.status === 'closed').map((s) => s.id));
  assert.equal(closedIds.has('baner-gaon'), true);
  assert.equal(closedIds.has('baner-pashan-link-road'), true);
  assert.equal(closedIds.has('bhosalenagar-rbi'), true);
  assert.equal(closedIds.has('shivajinagar'), true);
  assert.equal(closedIds.has('balewadi-high-street'), false);
  assert.equal(closedIds.has('balewadi-phata'), false);
});

test('isWithinPuneBounds: accepts Pune GPS and rejects out-of-Pune coordinates', () => {
  assert.equal(isWithinPuneBounds({ lat: 18.5913, lng: 73.7389 }), true);
  assert.equal(isWithinPuneBounds({ lat: 37.7749, lng: -122.4194 }), false);
  assert.equal(isWithinPuneBounds(null), false);
});

test('planDoorToDoorTrip: Hinjawadi Phase 1 -> Savitribai Phule Udyan returns full 5-part plan', async () => {
  const daytimeDate = new Date('2026-12-05T09:00:00Z');
  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Savitribai Phule Udyan',
    userCoords: { lat: 18.5913, lng: 73.7389 },
    currentTimeIST: daytimeDate,
  });

  assert.equal(plan.status, 'ok');
  assert.equal(plan.skipMetro, false);
  assert.ok(plan.firstMile);
  assert.ok(plan.metroLeg);
  assert.equal(plan.metroLeg.boardingStation.status, 'open');
  assert.equal(plan.metroLeg.alightingStation.status, 'open');
  assert.ok(plan.metroLeg.recommendedExit.label.length > 0);
  assert.ok(plan.metroLeg.recommendedExit.side.length > 0);
  assert.ok(plan.autoOption.finalFareInr >= 30);
  assert.ok(plan.autoOption.breakdownText.includes('₹30'));

  // Verify GTFS index loaded real Pune stops & routes
  const idx = loadPmpmlIndex();
  assert.ok(Object.keys(idx.stops).length > 5000);
  assert.ok(idx.routes.length > 600);
});

test('planDoorToDoorTrip: closed Baner Gaon redirects cleanly with warning', async () => {
  const stations = loadMetroStations();
  const banerGaon = stations.find((s) => s.id === 'baner-gaon');
  assert.ok(banerGaon);

  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Hinjawadi Phase 1',
    userCoords: { lat: banerGaon.lat, lng: banerGaon.lng },
    currentTimeIST: new Date('2026-12-05T09:00:00Z'),
  });

  assert.equal(plan.status, 'ok');
  assert.equal(plan.skipMetro, false);
  assert.ok(plan.metroLeg);
  assert.equal(plan.metroLeg.boardingStation.status, 'open');
  assert.ok(plan.metroLeg.closedStationWarnings.length >= 1);
  assert.match(plan.metroLeg.closedStationWarnings[0], /CLOSED/i);
});

test('planDoorToDoorTrip: short trip <= 1.5 km skips Metro', async () => {
  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Xion Mall',
    userCoords: { lat: 18.5913, lng: 73.7389 },
    currentTimeIST: new Date('2026-12-05T09:00:00Z'),
  });

  assert.equal(plan.status, 'ok');
  assert.equal(plan.skipMetro, true);
  assert.ok(plan.skipMetroReason);
  assert.equal(plan.metroLeg, undefined);
  assert.ok(plan.autoOption.finalFareInr >= 30);
});

test('planDoorToDoorTrip: out-of-Pune coordinates without originText returns needs_origin', async () => {
  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Savitribai Phule Udyan',
    userCoords: { lat: 37.7749, lng: -122.4194 },
    currentTimeIST: new Date('2026-12-05T09:00:00Z'),
  });

  assert.equal(plan.status, 'needs_origin');
  assert.ok(plan.errorMessage);
});

test('geocodePunePlace: resolves dynamic POI inside Pune via Photon tier', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const str = String(url);
    if (str.includes('photon.komoot.io')) {
      return new Response(
        JSON.stringify({
          features: [
            {
              geometry: { coordinates: [73.83859, 18.52414] },
              properties: { name: 'Unique Botanical Spot', district: 'Deccan Gymkhana' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected external fetch ${str}`);
  }) as typeof fetch;

  try {
    const hit = await geocodePunePlace('Unique Botanical Spot XYZ');
    assert.ok(hit);
    assert.equal(hit.source, 'photon');
    assert.equal(isWithinPuneBounds({ lat: hit.lat, lng: hit.lng }), true);
    assert.match(hit.name, /Unique Botanical Spot/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('planDoorToDoorTrip: resolves real GTFS bus + drop stop + walking km across random Pune destinations', async () => {
  const daytime = new Date('2026-12-05T09:00:00Z');
  const scenarios = [
    { origin: { lat: 18.5913, lng: 73.7389 }, dest: 'Fergusson College Pune' },
    { origin: { lat: 18.5074, lng: 73.8077 }, dest: 'Shaniwar Wada' },
    { origin: { lat: 18.5308, lng: 73.8475 }, dest: 'Balewadi Stadium' },
    { origin: { lat: 18.5308, lng: 73.8475 }, dest: 'Phoenix Mall of Millennium' },
  ];

  for (const s of scenarios) {
    const plan = await planDoorToDoorTrip({
      destinationQuery: s.dest,
      userCoords: s.origin,
      currentTimeIST: daytime,
    });
    assert.equal(plan.status, 'ok', `Failed for ${s.dest}`);
    assert.ok(plan.metroLeg, `Expected metro leg for ${s.dest}`);
    assert.equal(plan.metroLeg.boardingStation.status, 'open');
    assert.equal(plan.metroLeg.alightingStation.status, 'open');
    assert.ok(plan.metroLeg.recommendedExit.label.length > 0);
    if (plan.lastMileWalk?.walkOnly) {
      assert.equal(plan.modeRecommendation?.recommendedMode, 'walk', `Expected walk mode for ${s.dest}`);
      assert.ok(plan.lastMileWalk.distanceMeters <= 350);
    } else {
      assert.ok(plan.pmpmlOption.matches.length >= 1, `Expected PMPML bus match for ${s.dest}`);
      assert.ok(plan.pmpmlOption.matches[0].dropStopName.length > 0);
      assert.ok(plan.pmpmlOption.matches[0].walkToDestinationKm >= 0);
    }
    assert.ok(plan.autoOption.finalFareInr >= 30);
    assert.ok(plan.modeRecommendation, `Expected modeRecommendation for ${s.dest}`);
  }
});

test('planDoorToDoorTrip: recommends bus under NO_AUTOS alert when walk > 1.1 km and returns multiple route numbers', async () => {
  const daytime = new Date('2026-12-05T09:00:00Z');
  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Katraj',
    userCoords: { lat: 18.5913, lng: 73.7389 },
    currentTimeIST: daytime,
    activeAlerts: [
      {
        stationId: 'swargate',
        exit: 'Exit 1',
        problemType: 'NO_AUTOS',
        summary: 'No autos at Exit 1',
        confirmations: 3,
      },
    ],
  });

  assert.equal(plan.status, 'ok');
  assert.ok(plan.pmpmlOption.matches.length >= 2, 'Expected multiple PMPML bus routes');
  assert.equal(plan.modeRecommendation?.recommendedMode, 'bus');
  assert.match(plan.modeRecommendation?.reason || '', /pmpml|bus/i);
});

test('planDoorToDoorTrip: Garware College returns walk-only <=350m exit without auto/bus clutter', async () => {
  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Garware College',
    userCoords: { lat: 18.5913, lng: 73.7389 }, // Hinjawadi Phase 1 -> Garware College
    currentTimeIST: new Date('2026-12-05T09:00:00Z'),
  });

  assert.equal(plan.status, 'ok');
  assert.equal(plan.skipMetro, false);
  assert.ok(plan.metroLeg);
  assert.equal(plan.metroLeg.alightingStation.id, 'garware-college');
  assert.ok(plan.lastMileWalk);
  assert.equal(plan.lastMileWalk.walkOnly, true);
  assert.ok(plan.lastMileWalk.distanceMeters <= 350, `Expected <=350m, got ${plan.lastMileWalk.distanceMeters}m`);
  assert.equal(plan.modeRecommendation?.recommendedMode, 'walk');
  assert.equal(plan.pmpmlOption.matches.length, 0);
});

test('planDoorToDoorTrip: Karve Nagar -> Garware College groups all direct PMPML buses at official ₹10 fare and enforces <=350m walk rule', async () => {
  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Garware College',
    userCoords: { lat: 18.4910, lng: 73.8165 }, // Karve Nagar
    currentTimeIST: new Date('2026-12-05T09:00:00Z'),
  });

  assert.equal(plan.status, 'ok');
  assert.ok(plan.directBusOption, 'Expected directBusOption to be evaluated');
  assert.equal(plan.directBusOption.available, true, 'Expected direct PMPML buses from Karve Nagar to Garware College');
  assert.ok(plan.directBusOption.itineraries.length >= 1);

  const primaryDirect = plan.directBusOption.itineraries[0];
  assert.equal(primaryDirect.kind, 'direct');
  assert.equal(primaryDirect.totalFareInr, 10, `Expected official ₹10 PMPML fare (0-5 km), got ₹${primaryDirect.totalFareInr}`);

  const groupedNumbers = primaryDirect.allRouteNumbers ?? [];
  assert.ok(groupedNumbers.length >= 10, `Expected >=10 grouped direct buses, got ${groupedNumbers.length}: ${groupedNumbers.join(', ')}`);
  for (const expectedRoute of ['64', '98', '104', '107', '202', '281', '282']) {
    assert.ok(
      groupedNumbers.includes(expectedRoute),
      `Expected Karve Nagar direct bus ${expectedRoute} in grouped list: ${groupedNumbers.join(', ')}`
    );
  }
  assert.equal(
    groupedNumbers.some((n) => n.toUpperCase().includes('RATRANI')),
    false,
    'Daytime plan should not include overnight RATRANI night buses'
  );

  // Strict <=350m walk-only rule: Karve Nagar -> Vanaz Metro (>350m) must NOT be walkOnly,
  // while Garware College Metro -> Garware College (<=350m) MUST be walkOnly.
  assert.ok(plan.firstMile);
  assert.equal(plan.firstMile.walkOnly, false);
  assert.ok(plan.lastMileWalk);
  assert.equal(plan.lastMileWalk.walkOnly, true);

  // Direct Auto/Walk option must not prefer walk at ~4-5 km and must include ±₹20 approx range
  assert.ok(plan.directAutoWalkOption);
  assert.equal(plan.directAutoWalkOption.preferWalk, false);
  assert.ok(plan.directAutoWalkOption.auto.approxMinInr >= 30);
  assert.equal(
    plan.directAutoWalkOption.auto.approxMaxInr,
    plan.directAutoWalkOption.auto.finalFareInr + 20
  );
});

test('calculatePmpmlStageFare: enforces official 11-stage uniform PMPML fare across regular and AC buses', async () => {
  const { calculatePmpmlStageFare } = await import('./pmpmlLive.js');
  assert.equal(calculatePmpmlStageFare(3.8, false), 10);
  assert.equal(calculatePmpmlStageFare(5.0, true), 10);
  assert.equal(calculatePmpmlStageFare(7.5, false), 20);
  assert.equal(calculatePmpmlStageFare(12.0, true), 30);
  assert.equal(calculatePmpmlStageFare(18.0, false), 40);
  assert.equal(calculatePmpmlStageFare(28.0, false), 60);
});

test('getPmpmlStopsInBounds: returns official left and right road-side Karve Nagar PMPML stops', async () => {
  const { getPmpmlStopsInBounds } = await import('./pmpmlLive.js');
  const stops = getPmpmlStopsInBounds({
    south: 18.486,
    west: 73.812,
    north: 18.496,
    east: 73.822,
  });
  assert.ok(stops.length >= 4, `Expected multiple official Karve Nagar stops, got ${stops.length}`);
  assert.ok(
    stops.some((s) => /karve nagar/i.test(s.name)),
    `Expected official Karve Nagar stop name in results: ${stops.map((s) => s.name).join(', ')}`
  );
});

test('getLivePmpmlBuses: filters all Pune corridors within padded viewport bounds and includes fixEpochSec', async () => {
  const { getLivePmpmlBuses } = await import('./pmpmlLive.js');
  const eastPuneBounds = {
    south: 18.48,
    west: 73.84,
    north: 18.58,
    east: 73.96,
  };
  const res = await getLivePmpmlBuses({
    bounds: eastPuneBounds,
    limit: 200,
    nowMs: new Date('2026-12-05T09:00:00Z').getTime(),
  });
  assert.ok(res.buses.length > 0, 'Expected moving buses inside East/Central Pune bounds');
  for (const bus of res.buses) {
    assert.equal(typeof bus.fixEpochSec, 'number');
    assert.ok(
      bus.lat >= eastPuneBounds.south - 0.026 &&
        bus.lat <= eastPuneBounds.north + 0.026 &&
        bus.lng >= eastPuneBounds.west - 0.026 &&
        bus.lng <= eastPuneBounds.east + 0.026,
      `Bus ${bus.routeNumber} outside padded viewport bounds: ${bus.lat}, ${bus.lng}`
    );
  }
});
