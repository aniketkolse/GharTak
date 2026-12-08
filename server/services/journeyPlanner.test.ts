import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planJourneys,
  resolveRoute,
  polylineLengthKm,
} from './journeyPlanner';
import {
  loadGtfsMetroData,
  type GtfsBusDataset,
  type GtfsMetroDataset,
  type GtfsStationLinksDataset,
  type MetroOperationalOverlay,
} from './gtfsData';
import {
  haversineMeters,
  type LatLng,
  type WalkLeg,
  type WalkTableEntry,
} from './walkingNetwork';
import { snapVehicleToRouteShape, getPmpmlRouteDetail } from './pmpmlLive';

function istDate(hour: number, minute: number): Date {
  // Thursday 2026-12-10 in Asia/Kolkata (+05:30)
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return new Date(`2026-12-10T${hh}:${mm}:00+05:30`);
}

function makeFakeWalkTable(): (
  from: LatLng,
  to: LatLng[],
  opts?: { maxMinutes?: number }
) => Promise<WalkTableEntry[]> {
  return async (from, to, opts) => {
    const out: WalkTableEntry[] = to.map((pt, index) => {
      const meters = haversineMeters(from, pt) * 1.2;
      const distanceKm = Math.round((meters / 1000) * 1000) / 1000;
      const durationMin = meters < 10 ? 0 : Math.max(1, Math.round((distanceKm / 4.8) * 60));
      return { index, distanceKm, durationMin, source: 'osrm' };
    });
    if (typeof opts?.maxMinutes === 'number') {
      return out.filter((e) => e.durationMin <= opts.maxMinutes!);
    }
    return out;
  };
}

function makeFakeWalkRoute(): (from: LatLng, to: LatLng) => Promise<WalkLeg> {
  return async (from, to) => {
    const meters = haversineMeters(from, to) * 1.2;
    const distanceKm = Math.round((meters / 1000) * 1000) / 1000;
    const durationMin = meters < 10 ? 0 : Math.max(1, Math.round((distanceKm / 4.8) * 60));
    const midLat = (from.lat + to.lat) / 2 + 0.0002;
    const midLng = (from.lng + to.lng) / 2 + 0.0002;
    return {
      distanceKm,
      durationMin,
      geometry: [
        [from.lat, from.lng],
        [midLat, midLng],
        [to.lat, to.lng],
      ],
      source: 'osrm',
    };
  };
}

function makeEmptyLinks(): GtfsStationLinksDataset {
  return { schemaVersion: '3.0.0', generatedAtIso: '2026-12-07T00:00:00Z', links: [] };
}

function makeEmptyMetroDataset(): GtfsMetroDataset {
  return {
    schemaVersion: '3.0.0',
    generatedAtIso: '2026-12-07T00:00:00Z',
    source: 'test',
    synthetic: false,
    lines: [],
    stops: [],
    routes: [],
    transfers: [],
    fares: { pink: {}, purple: {}, aqua: {} },
    services: {
      MF: {
        days: [true, true, true, true, true, false, false],
        start: '20260101',
        end: '20271231',
      },
    },
  };
}

function makeEmptyBusDataset(): GtfsBusDataset {
  return {
    schemaVersion: '3.0.0',
    generatedAtIso: '2026-12-07T00:00:00Z',
    source: 'test',
    stopsCount: 0,
    routesCount: 0,
    totalDepartures: 0,
    stops: {},
    routesById: {},
    routeNumberIndex: {},
    stopRouteIndex: {},
  };
}

function makeBusDataset(
  stops: GtfsBusDataset['stops'],
  routesById: GtfsBusDataset['routesById']
): GtfsBusDataset {
  const routeNumberIndex: Record<string, string[]> = {};
  const stopRouteIndex: Record<string, Array<[string, number]>> = {};
  let totalDepartures = 0;

  for (const r of Object.values(routesById)) {
    if (!routeNumberIndex[r.routeNumber]) routeNumberIndex[r.routeNumber] = [];
    routeNumberIndex[r.routeNumber].push(r.routeId);
    totalDepartures += r.departuresMin.length;
    r.stopIds.forEach((sid, pos) => {
      if (!stopRouteIndex[sid]) stopRouteIndex[sid] = [];
      stopRouteIndex[sid].push([r.routeId, pos]);
    });
  }

  return {
    schemaVersion: '3.0.0',
    generatedAtIso: '2026-12-07T00:00:00Z',
    source: 'test',
    stopsCount: Object.keys(stops).length,
    routesCount: Object.keys(routesById).length,
    totalDepartures,
    stops,
    routesById,
    routeNumberIndex,
    stopRouteIndex,
  };
}

function makeOverlay(closedLineGtfsStops: string[] = []): MetroOperationalOverlay {
  const closedStopIds = new Set(
    closedLineGtfsStops.map((k) => k.split(':').slice(1).join(':'))
  );
  return {
    closedLineAppStations: new Set(),
    closedLineGtfsStops: new Set(closedLineGtfsStops),
    closedStopIds,
    redirectByLineStation: new Map(),
  };
}

test('1. Direction correctness — only the forward direction serving A -> B is chosen', async () => {
  const stops = {
    A: { id: 'A', name: 'Stop A', lat: 18.52, lng: 73.85 },
    B: { id: 'B', name: 'Stop B', lat: 18.545, lng: 73.85 },
  };
  const busData = makeBusDataset(stops, {
    r_wrong: {
      routeId: 'r_wrong',
      routeNumber: '101',
      longName: 'B to A',
      headsign: 'Stop A',
      direction: 'DOWN',
      isMetroFeeder: false,
      frequencyMin: 10,
      durationMin: 12,
      departuresMin: [570, 580, 590],
      stopIds: ['B', 'A'],
      stopOffsetsMin: [0, 12],
      shape: [
        [18.545, 73.85],
        [18.532, 73.854],
        [18.52, 73.85],
      ],
    },
    r_right: {
      routeId: 'r_right',
      routeNumber: '101',
      longName: 'A to B',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 10,
      durationMin: 12,
      departuresMin: [575, 585, 595],
      stopIds: ['A', 'B'],
      stopOffsetsMin: [0, 12],
      shape: [
        [18.52, 73.85],
        [18.532, 73.854],
        [18.545, 73.85],
      ],
    },
  });

  const res = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.545, lng: 73.85 },
    istDate(9, 30),
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  const busLeg = res.journeys[0]?.legs.find((l) => l.mode === 'bus');
  assert.ok(busLeg);
  assert.equal(busLeg.headsign, 'Stop B');
  assert.equal(busLeg.from.stopId, 'A');
  assert.equal(busLeg.to.stopId, 'B');
});

test('2. Cannot board a departed trip — past last departure excludes the route', async () => {
  const stops = {
    A: { id: 'A', name: 'Stop A', lat: 18.52, lng: 73.85 },
    B: { id: 'B', name: 'Stop B', lat: 18.545, lng: 73.85 },
  };
  const busData = makeBusDataset(stops, {
    r1: {
      routeId: 'r1',
      routeNumber: '55',
      longName: 'A to B',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 30,
      durationMin: 10,
      departuresMin: [480, 510], // last trip 08:30
      stopIds: ['A', 'B'],
      stopOffsetsMin: [0, 10],
      shape: [
        [18.52, 73.85],
        [18.533, 73.854],
        [18.545, 73.85],
      ],
    },
  });

  const res = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.545, lng: 73.85 },
    istDate(10, 0), // 10:00 — all buses already departed
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  const busLeg = res.journeys[0]?.legs.find((l) => l.mode === 'bus');
  assert.equal(busLeg, undefined, 'departed bus must not be boarded');
});

test('3. First catchable departure — departures [600, 620, 640] with tau=615 catches 620', async () => {
  const stops = {
    A: { id: 'A', name: 'Stop A', lat: 18.52, lng: 73.85 },
    B: { id: 'B', name: 'Stop B', lat: 18.545, lng: 73.85 },
  };
  const busData = makeBusDataset(stops, {
    r1: {
      routeId: 'r1',
      routeNumber: '77',
      longName: 'A to B',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 20,
      durationMin: 10,
      departuresMin: [600, 620, 640],
      stopIds: ['A', 'B'],
      stopOffsetsMin: [0, 10],
      shape: [
        [18.52, 73.85],
        [18.532, 73.854],
        [18.545, 73.85],
      ],
    },
  });

  const res = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.545, lng: 73.85 },
    istDate(10, 15), // 615 min
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  const busLeg = res.journeys[0]?.legs.find((l) => l.mode === 'bus');
  assert.ok(busLeg);
  assert.equal(busLeg.departSec, 620 * 60);
});

test('4. Transfer penalty — fewer transfers wins when total minutes tie', async () => {
  const stops = {
    A: { id: 'A', name: 'Stop A', lat: 18.52, lng: 73.85 },
    M: { id: 'M', name: 'Mid Hub', lat: 18.535, lng: 73.85 },
    B: { id: 'B', name: 'Stop B', lat: 18.55, lng: 73.85 },
  };
  const busData = makeBusDataset(stops, {
    direct: {
      routeId: 'direct',
      routeNumber: '10',
      longName: 'A to B Direct',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 15,
      durationMin: 20,
      departuresMin: [605],
      stopIds: ['A', 'B'],
      stopOffsetsMin: [0, 20],
      shape: [
        [18.52, 73.85],
        [18.535, 73.855],
        [18.55, 73.85],
      ],
    },
    leg1: {
      routeId: 'leg1',
      routeNumber: '20',
      longName: 'A to Mid',
      headsign: 'Mid Hub',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 15,
      durationMin: 9,
      departuresMin: [605],
      stopIds: ['A', 'M'],
      stopOffsetsMin: [0, 9],
      shape: [
        [18.52, 73.85],
        [18.527, 73.853],
        [18.535, 73.85],
      ],
    },
    leg2: {
      routeId: 'leg2',
      routeNumber: '30',
      longName: 'Mid to B',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 15,
      durationMin: 10,
      departuresMin: [615], // arrive 625 — identical totalMinutes to direct (605 + 20 = 625)
      stopIds: ['M', 'B'],
      stopOffsetsMin: [0, 10],
      shape: [
        [18.535, 73.85],
        [18.542, 73.853],
        [18.55, 73.85],
      ],
    },
  });

  const res = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.55, lng: 73.85 },
    istDate(10, 0),
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  assert.ok(res.journeys.length >= 1);
  assert.equal(res.journeys[0].transfers, 0);
  assert.equal(res.journeys[0].legs.find((l) => l.mode === 'bus')?.routeNumber, '10');
});

test('5. Closed stop exclusion — a closed metro stop is never boarded or alighted', async () => {
  const metroData: GtfsMetroDataset = {
    schemaVersion: '3.0.0',
    generatedAtIso: '2026-12-07T00:00:00Z',
    source: 'test',
    synthetic: false,
    lines: [{ id: 'pink', name: 'Pink Line', color: 'D6146E', operator: 'PMRDA' }],
    stops: [
      { id: 'baner_gaon', name: 'Baner Gaon', lat: 18.559, lng: 73.786 },
      { id: 'aundh', name: 'Aundh', lat: 18.564, lng: 73.802 },
      { id: 'sppu', name: 'Pune University', lat: 18.552, lng: 73.825 },
    ],
    routes: [
      {
        id: 'pink_up',
        lineId: 'pink',
        direction: 'UP',
        headsign: 'Pune University',
        stopIds: ['baner_gaon', 'aundh', 'sppu'],
        shape: [
          [18.559, 73.786],
          [18.564, 73.802],
          [18.558, 73.814],
          [18.552, 73.825],
        ],
        offsetsSec: [0, 180, 360],
        trips: [{ startSec: 9 * 3600 + 30 * 60, serviceId: 'MF' }],
      },
    ],
    transfers: [],
    fares: { pink: { 'aundh|sppu': 15, 'baner_gaon|sppu': 20 }, purple: {}, aqua: {} },
    services: {
      MF: {
        days: [true, true, true, true, true, false, false],
        start: '20260101',
        end: '20271231',
      },
    },
  };

  const res = await planJourneys(
    { lat: 18.559, lng: 73.786 }, // standing right at closed Baner Gaon
    { lat: 18.552, lng: 73.825 }, // Pune University
    istDate(9, 10),
    { maxAccessWalkMin: 30 },
    {
      deps: {
        busData: makeEmptyBusDataset(),
        metroData,
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(['pink:baner_gaon']),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  for (const j of res.journeys) {
    for (const leg of j.legs) {
      if (leg.mode === 'metro') {
        assert.notEqual(leg.from.stopId, 'baner_gaon');
        assert.notEqual(leg.to.stopId, 'baner_gaon');
      }
    }
  }
});

test('6. Fare lookup — known Purple Line OD pair returns exact GTFS table value', async () => {
  const realMetro = loadGtfsMetroData();
  const purpleRoute = realMetro.routes.find((r) => r.lineId === 'purple');
  assert.ok(purpleRoute && purpleRoute.stopIds.length >= 6);

  const fromId = purpleRoute.stopIds[0];
  const toId = purpleRoute.stopIds[5];
  const expectedFare =
    realMetro.fares.purple[`${fromId}|${toId}`] ?? realMetro.fares.purple[`${toId}|${fromId}`];
  assert.ok(typeof expectedFare === 'number' && expectedFare > 0);

  const fromStop = realMetro.stops.find((s) => s.id === fromId)!;
  const toStop = realMetro.stops.find((s) => s.id === toId)!;

  const res = await planJourneys(
    { lat: fromStop.lat, lng: fromStop.lng },
    { lat: toStop.lat, lng: toStop.lng },
    istDate(9, 30),
    {},
    {
      deps: {
        busData: makeEmptyBusDataset(),
        metroData: realMetro,
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  const metroLeg = res.journeys[0]?.legs.find((l) => l.mode === 'metro');
  assert.ok(metroLeg);
  assert.equal(metroLeg.fareSource, 'gtfs');
  assert.equal(metroLeg.fareInr, expectedFare);
});

test('7. Geometry — every ride leg has >= 2 points and length >= 1.02x straight-line distance', async () => {
  const stops = {
    A: { id: 'A', name: 'Stop A', lat: 18.52, lng: 73.85 },
    B: { id: 'B', name: 'Stop B', lat: 18.55, lng: 73.85 },
  };
  const busData = makeBusDataset(stops, {
    r1: {
      routeId: 'r1',
      routeNumber: '11',
      longName: 'A to B curved',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 15,
      durationMin: 14,
      departuresMin: [605],
      stopIds: ['A', 'B'],
      stopOffsetsMin: [0, 14],
      shape: [
        [18.52, 73.85],
        [18.535, 73.858], // curved road
        [18.55, 73.85],
      ],
    },
  });

  const res = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.55, lng: 73.85 },
    istDate(10, 0),
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  const rideLeg = res.journeys[0]?.legs.find((l) => l.mode === 'bus');
  assert.ok(rideLeg);
  assert.ok(rideLeg.geometry.length >= 2);
  const straightKm = haversineMeters(rideLeg.from.coords, rideLeg.to.coords) / 1000;
  const polyKm = polylineLengthKm(rideLeg.geometry);
  assert.ok(polyKm >= straightKm * 1.02, `expected polyKm (${polyKm}) >= 1.02 * ${straightKm}`);
});

test('8. Determinism — identical inputs at identical clock time produce identical journeys', async () => {
  const stops = {
    A: { id: 'A', name: 'Stop A', lat: 18.52, lng: 73.85 },
    B: { id: 'B', name: 'Stop B', lat: 18.545, lng: 73.86 },
  };
  const busData = makeBusDataset(stops, {
    r1: {
      routeId: 'r1',
      routeNumber: '42',
      longName: 'A to B',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 15,
      durationMin: 12,
      departuresMin: [600, 615, 630],
      stopIds: ['A', 'B'],
      stopOffsetsMin: [0, 12],
      shape: [
        [18.52, 73.85],
        [18.535, 73.856],
        [18.545, 73.86],
      ],
    },
  });
  const deps = {
    busData,
    metroData: makeEmptyMetroDataset(),
    stationLinks: makeEmptyLinks(),
    overlay: makeOverlay(),
    walkTableFn: makeFakeWalkTable(),
    walkRouteFn: makeFakeWalkRoute(),
  };

  const a = await planJourneys({ lat: 18.52, lng: 73.85 }, { lat: 18.545, lng: 73.86 }, istDate(9, 55), {}, { deps });
  const b = await planJourneys({ lat: 18.52, lng: 73.85 }, { lat: 18.545, lng: 73.86 }, istDate(9, 55), {}, { deps });
  assert.deepEqual(a.journeys, b.journeys);
});

test('9. No straight-line walking — walk leg with source !== "estimated" has >2 points when >100 m', async () => {
  const stops = {
    A: { id: 'A', name: 'Stop A', lat: 18.522, lng: 73.85 },
    B: { id: 'B', name: 'Stop B', lat: 18.545, lng: 73.85 },
  };
  const busData = makeBusDataset(stops, {
    r1: {
      routeId: 'r1',
      routeNumber: '88',
      longName: 'A to B',
      headsign: 'Stop B',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 15,
      durationMin: 10,
      departuresMin: [610],
      stopIds: ['A', 'B'],
      stopOffsetsMin: [0, 10],
      shape: [
        [18.522, 73.85],
        [18.533, 73.853],
        [18.545, 73.85],
      ],
    },
  });

  const res = await planJourneys(
    { lat: 18.52, lng: 73.85 }, // ~220 m walk to Stop A
    { lat: 18.547, lng: 73.85 }, // ~220 m walk from Stop B
    istDate(10, 0),
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  const walkLegs = res.journeys[0].legs.filter((l) => l.mode === 'walk');
  assert.ok(walkLegs.length >= 1);
  for (const w of walkLegs) {
    if (w.walkSource !== 'estimated' && (w.walkMeters ?? 0) > 100) {
      assert.ok(w.geometry.length > 2, 'non-estimated walk leg >100 m must not be 2 points');
    }
  }
});

test('10. Empty network — returns walk-only journey instead of throwing', async () => {
  const res = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.53, lng: 73.85 },
    istDate(9, 30),
    {},
    {
      deps: {
        busData: makeEmptyBusDataset(),
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
      },
    }
  );
  assert.equal(res.journeys.length, 1);
  assert.equal(res.journeys[0].legs.length, 1);
  assert.equal(res.journeys[0].legs[0].mode, 'walk');
});

test('11. Route number resolution — resolveRoute("324") returns ["635", "636"], never "324"', () => {
  const ids = resolveRoute('324');
  assert.deepEqual(ids, ['635', '636']);
  assert.ok(!ids.includes('324'));
});

test('12. Phase 5 — snapVehicleToRouteShape snaps live vehicle onto GTFS shape and computes ETA', () => {
  const detail = getPmpmlRouteDetail('324');
  assert.ok(detail && detail.shape.length > 10 && detail.stops.length > 5);
  const midPt = detail.shape[Math.floor(detail.shape.length / 3)];
  const snap = snapVehicleToRouteShape(detail.routeId, midPt[0], midPt[1], 18);
  assert.ok(snap, 'expected vehicle near route 324 shape to snap cleanly');
  assert.ok(snap.crossTrackMeters <= 50, `expected small cross-track, got ${snap.crossTrackMeters}`);
  assert.ok(snap.nextStopName.length > 0);
  assert.ok(snap.etaNextStopSec >= 15);
  assert.ok(snap.headsign.length > 0);

  const farSnap = snapVehicleToRouteShape(detail.routeId, 18.4, 73.6, 18);
  assert.equal(farSnap, null);
});

test('13. Phase 5 — live vehicle within 2x frequency sets timeSource="live", absent vehicle stays "modelled"', async () => {
  const stops = {
    s1: { id: 's1', name: 'Origin Stop', lat: 18.52, lng: 73.85 },
    s2: { id: 's2', name: 'Dest Stop', lat: 18.54, lng: 73.85 },
  };
  const busData = makeBusDataset(stops, {
    r1: {
      routeId: 'r1',
      routeNumber: '99',
      longName: 'Origin Stop to Dest Stop',
      headsign: 'Dest Stop',
      direction: 'UP',
      isMetroFeeder: false,
      frequencyMin: 15,
      durationMin: 10,
      departuresMin: [600, 615, 630],
      stopIds: ['s1', 's2'],
      stopOffsetsMin: [0, 10],
      shape: [
        [18.52, 73.85],
        [18.53, 73.852],
        [18.54, 73.85],
      ],
    },
  });

  const liveRes = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.54, lng: 73.85 },
    istDate(10, 0),
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
        liveVehicleLookup: (routeId, _stopId, nowSec) =>
          routeId === 'r1' ? { departSec: nowSec + 180, etaSec: 180, vehicleId: 'live-MH12-1' } : null,
      },
    }
  );
  const liveBusLeg = liveRes.journeys[0]?.legs.find((l) => l.mode === 'bus');
  assert.ok(liveBusLeg, 'expected a bus leg');
  assert.equal(liveBusLeg.timeSource, 'live');

  const noLiveRes = await planJourneys(
    { lat: 18.52, lng: 73.85 },
    { lat: 18.54, lng: 73.85 },
    istDate(10, 0),
    {},
    {
      deps: {
        busData,
        metroData: makeEmptyMetroDataset(),
        stationLinks: makeEmptyLinks(),
        overlay: makeOverlay(),
        walkTableFn: makeFakeWalkTable(),
        walkRouteFn: makeFakeWalkRoute(),
        liveVehicleLookup: () => null,
      },
    }
  );
  const modelledBusLeg = noLiveRes.journeys[0]?.legs.find((l) => l.mode === 'bus');
  assert.ok(modelledBusLeg, 'expected a bus leg');
  assert.equal(modelledBusLeg.timeSource, 'modelled');
});
