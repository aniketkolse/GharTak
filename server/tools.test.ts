import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stationLookup,
  getStationById,
  fareCalc,
  feederRoutes,
  filterActiveReports,
  createSeedDemandSignals,
  createSeedOfficialReplies,
  createSeedReports,
  buildWeeklyDeskSummary,
  computeHelperStats,
  updateStationVerifiedInfo,
  mapProblemToAgency,
  loadStationsDataset,
  THIRTY_MINUTES_MS,
} from './tools';
import {
  parseOverpassMetroNodes,
  parseGtfsRoutesCsv,
  reconcileStationsWithOsm,
} from './transitSync';

test('stationLookup detects closed Baner Gaon and redirects to Aundh', () => {
  const res = stationLookup('Baner Gaon');
  assert.equal(res.found, true);
  assert.equal(res.station?.id, 'baner-gaon');
  assert.equal(res.station?.status, 'CLOSED');
  assert.equal(res.redirectStation?.id, 'aundh');
  assert.ok(res.warning && res.warning.includes('Aundh'));
});

test('stationLookup finds District Court with separate-ticket interchange warning', () => {
  const res = stationLookup('District Court');
  assert.equal(res.found, true);
  assert.equal(res.station?.id, 'district-court');
  assert.ok(res.warning && res.warning.includes('Separate ticket'));
});

test('stationLookup handles Marathi station query', () => {
  const res = stationLookup('वाकड चौक');
  assert.equal(res.found, true);
  assert.equal(res.station?.id, 'wakad-chowk');
});

test('fareCalc enforces Pune RTA rules accurately (day & midnight night surcharge)', () => {
  const minDay = fareCalc(1.2, false);
  assert.equal(minDay.estimatedInr, 30);
  assert.equal(minDay.nightSurchargeInr, 0);

  const threeKmDay = fareCalc(3.0, false);
  assert.equal(threeKmDay.estimatedInr, 60);
  assert.equal(threeKmDay.extraFareInr, 30);

  const threeKmNight = fareCalc(3.0, true);
  assert.equal(threeKmNight.estimatedInr, 75);
  assert.equal(threeKmNight.nightSurchargeInr, 15);
});

test('feederRoutes returns verified feeder buses and single-staircase warning for Balewadi Phata', () => {
  const info = feederRoutes('balewadi-phata');
  assert.equal(info.found, true);
  assert.equal(info.singleStaircaseWarning, true);
  assert.ok(info.lifts.includes('Gate A'));
  assert.ok(info.feederBuses.length >= 1);
  assert.equal(info.frequencyEstimate, 'About every 5–8 min');
});

test('filterActiveReports strictly removes reports older than 30 minutes', () => {
  const now = 1_700_000_000_000;
  const items = [
    { id: 'active', expiresAtMs: now + THIRTY_MINUTES_MS },
    { id: 'expired', expiresAtMs: now - 1_000 },
    { id: 'boundary', expiresAtMs: now },
  ];
  const active = filterActiveReports(items, now);
  assert.deepEqual(
    active.map((x) => x.id),
    ['active']
  );
});

test('seed helpers return empty arrays so no fake/demo data is shown', () => {
  assert.deepEqual(createSeedDemandSignals(), []);
  assert.deepEqual(createSeedReports(), []);
  assert.deepEqual(createSeedOfficialReplies(), []);
});

test('mapProblemToAgency routes issues cleanly across the four civic agencies (including CROWDED & SIGN_UNCLEAR)', () => {
  assert.equal(mapProblemToAgency('BUS_LATE', 'wakad-chowk'), 'PMPML Feeder Buses');
  assert.equal(mapProblemToAgency('NO_AUTOS', 'hinjawadi-ph2'), 'Hinjawadi Companies');
  assert.equal(mapProblemToAgency('LIFT_BROKEN', 'balewadi-phata'), 'Pune IT City Metro Line 3');
  assert.equal(mapProblemToAgency('DARK_EXIT', 'hinjawadi-ph2-circle2'), 'PMC / PMRDA');
  assert.equal(mapProblemToAgency('SIGN_UNCLEAR', 'balewadi-phata'), 'PMC / PMRDA');
});

test('buildWeeklyDeskSummary and computeHelperStats produce accurate live KPIs and progression', () => {
  const emptySummary = buildWeeklyDeskSummary([], [], []);
  assert.equal(emptySummary.totalReports, 0);
  assert.equal(emptySummary.heatmap.length, 5);
  assert.equal(emptySummary.hourlyDistribution.length, 6);

  const now = Date.now();
  const liveSummary = buildWeeklyDeskSummary(
    [
      {
        id: 'rep-1',
        stationId: 'wakad-chowk',
        stationName: 'Wakad Chowk',
        exit: 'Exit 2',
        problemType: 'NO_AUTOS',
        summary: 'No autos at Exit 2',
        confirmations: 3,
        createdAtMs: now,
        expiresAtMs: now + THIRTY_MINUTES_MS,
        lat: 18.598,
        lng: 73.762,
        verifiedProximity: true,
      },
    ],
    [],
    []
  );
  assert.equal(liveSummary.totalReports, 1);
  assert.equal(liveSummary.ridersWarned, 3);
  assert.equal(liveSummary.topProblemType, 'NO_AUTOS');

  const buddy = computeHelperStats(12);
  assert.equal(buddy.level, 'Commute Buddy');
  assert.equal(buddy.points, 120);

  const exitHero = computeHelperStats(26);
  assert.equal(exitHero.level, 'Exit Hero');
  assert.equal(exitHero.points, 260);

  const legend = computeHelperStats(45);
  assert.equal(legend.level, 'Line Legend');
  assert.equal(legend.pointsToNextLevel, 0);
});

test('parseOverpassMetroNodes, parseGtfsRoutesCsv, reconcileStationsWithOsm, and updateStationVerifiedInfo work cleanly', () => {
  const st = getStationById('hinjawadi-ph1');
  assert.ok(st);
  const osmNodes = parseOverpassMetroNodes({
    elements: [
      { id: 101, lat: st.lat, lon: st.lng, tags: { name: 'Hinjawadi Phase I', railway: 'station' } },
      { id: 102, lat: 'invalid', lon: 73.75, tags: {} },
    ],
  });
  assert.equal(osmNodes.length, 1);
  assert.equal(osmNodes[0].name, 'Hinjawadi Phase I');

  const gtfsRoutes = parseGtfsRoutesCsv(
    'route_id,route_short_name,route_long_name\nR1,H1-F1,Hinjawadi Phase 1 to Wipro Circle\n',
    'croyla/pmpml-gtfs'
  );
  assert.equal(gtfsRoutes.length, 1);
  assert.equal(gtfsRoutes[0].shortName, 'H1-F1');

  const reconciled = reconcileStationsWithOsm([st], osmNodes);
  assert.equal(reconciled[0].matchedOsmName, 'Hinjawadi Phase I');
  assert.equal(reconciled[0].distanceMeters, 0);

  const prevFreq = st.frequencyEstimate;
  const updated = updateStationVerifiedInfo('hinjawadi-ph1', { frequencyEstimate: 'About every 5–8 min' });
  assert.equal(updated?.frequencyEstimate, 'About every 5–8 min');
  updateStationVerifiedInfo('hinjawadi-ph1', { frequencyEstimate: prevFreq });
});

test('loadStationsDataset merges all Pune Metro Blue Line (Aqua), Purple Line, and Pink Line stations', () => {
  const dataset = loadStationsDataset();
  assert.ok(dataset.stations.length >= 48, `expected >= 48 unified Pune Metro stations, got ${dataset.stations.length}`);

  const pcmc = getStationById('pcmc');
  const swargate = getStationById('swargate');
  const vanaz = getStationById('vanaz');
  const ramwadi = getStationById('ramwadi');
  const shivajinagar = getStationById('shivajinagar');

  assert.equal(pcmc?.lineId, 'purple');
  assert.equal(swargate?.lineId, 'purple');
  assert.equal(vanaz?.lineId, 'aqua');
  assert.equal(ramwadi?.lineId, 'aqua');
  assert.equal(shivajinagar?.status, 'OPEN');
  assert.ok(shivajinagar?.lines?.includes('purple'));
});

