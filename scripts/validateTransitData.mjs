#!/usr/bin/env node
/**
 * Sensor 2A — verify the bundled transit dataset is internally consistent and
 * matches the published facts it claims to encode.
 *
 * Run: node scripts/validateTransitData.mjs
 * Exit: 0 pass, 1 fail (prints every failed assertion literally)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NETWORK_PATH = path.join(ROOT, 'server', 'data', 'pune_metro_network.json');
const PMPML_PATH = path.join(ROOT, 'server', 'data', 'pmpml_routes.json');
const LEGACY_PATHS = [path.join(ROOT, 'server', 'stations.json'), path.join(ROOT, 'public', 'stations.json')];

const failures = [];
let checks = 0;

function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}

function readJson(p) {
  if (!fs.existsSync(p)) {
    failures.push(`missing file: ${path.relative(ROOT, p)}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (err) {
    failures.push(`invalid JSON: ${path.relative(ROOT, p)} — ${err.message}`);
    return null;
  }
}

const network = readJson(NETWORK_PATH);
const pmpml = readJson(PMPML_PATH);

if (network) {
  const expected = { pink: 23, purple: 14, aqua: 16 };
  for (const [lineId, count] of Object.entries(expected)) {
    const line = network.lines.find((l) => l.id === lineId);
    check(Boolean(line), `line "${lineId}" missing`);
    if (!line) continue;
    check(
      line.membership.length === count,
      `line "${lineId}" has ${line.membership.length} stations, expected ${count}`
    );

    const sequences = line.membership.map((m) => m.sequence).sort((a, b) => a - b);
    check(
      sequences.every((seq, i) => seq === i + 1),
      `line "${lineId}" sequences are not 1..${count}: ${sequences.join(',')}`
    );

    const codes = line.membership.map((m) => m.code);
    check(new Set(codes).size === codes.length, `line "${lineId}" has duplicate station codes`);

    for (const member of line.membership) {
      const physical = network.stations[member.stationId];
      check(Boolean(physical), `line "${lineId}" references unknown stationId "${member.stationId}"`);
      if (!physical) continue;
      check(
        Number.isFinite(physical.lat) && physical.lat > 18.3 && physical.lat < 18.8,
        `station "${member.stationId}" lat out of Pune bbox: ${physical.lat}`
      );
      check(
        Number.isFinite(physical.lng) && physical.lng > 73.5 && physical.lng < 74.1,
        `station "${member.stationId}" lng out of Pune bbox: ${physical.lng}`
      );
      check(
        ['OPEN', 'CLOSED'].includes(member.status),
        `station "${member.stationId}" has invalid status "${member.status}"`
      );
      if (member.status === 'CLOSED') {
        check(
          typeof member.redirectStationId === 'string' && member.redirectStationId.length > 0,
          `closed station "${member.stationId}" has no redirectStationId`
        );
        const target = line.membership.find((m) => m.stationId === member.redirectStationId);
        check(Boolean(target), `closed station "${member.stationId}" redirects to unknown "${member.redirectStationId}"`);
        if (target) {
          check(
            target.status === 'OPEN',
            `closed station "${member.stationId}" redirects to closed station "${target.stationId}"`
          );
        }
      }
    }
  }

  const pink = network.lines.find((l) => l.id === 'pink');
  if (pink) {
    const statusOf = (id) => pink.membership.find((m) => m.stationId === id)?.status;
    // Verified 2026-12-02: these four remain closed.
    for (const id of ['baner-gaon', 'baner-pashan-link-road', 'bhosalenagar-rbi', 'shivajinagar']) {
      check(statusOf(id) === 'CLOSED', `expected "${id}" to be CLOSED`);
    }
    // Verified opened 2026-11-25.
    for (const id of ['balewadi-high-street', 'balewadi-phata']) {
      check(statusOf(id) === 'OPEN', `expected "${id}" to be OPEN (opened 2026-11-25)`);
    }

    // Acyclic redirect graph.
    const visited = new Set();
    for (const member of pink.membership) {
      if (member.status !== 'CLOSED') continue;
      let cursor = member;
      const chain = [];
      while (cursor && cursor.status === 'CLOSED') {
        if (visited.has(cursor.stationId)) break;
        if (chain.includes(cursor.stationId)) {
          failures.push(`redirect cycle detected: ${[...chain, cursor.stationId].join(' -> ')}`);
          break;
        }
        chain.push(cursor.stationId);
        const nextId = cursor.redirectStationId;
        cursor = pink.membership.find((m) => m.stationId === nextId);
      }
      chain.forEach((id) => visited.add(id));
    }
  }

  // Fare slabs must be ascending in both distance and price.
  for (const [lineId, fare] of Object.entries(network.metroFare ?? {})) {
    let prevKm = 0;
    let prevFare = 0;
    for (const slab of fare.slabs ?? []) {
      const km = slab.maxKm === null ? Infinity : slab.maxKm;
      check(km > prevKm, `fare "${lineId}" slab maxKm not ascending at ${slab.maxKm}`);
      check(slab.fareInr >= prevFare, `fare "${lineId}" slab fare not ascending at ${slab.fareInr}`);
      prevKm = km;
      prevFare = slab.fareInr;
    }
    check(
      (fare.slabs ?? []).some((s) => s.maxKm === null),
      `fare "${lineId}" has no open-ended final slab`
    );
  }

  check(
    network.autoFare?.baseFareInr === 30 &&
      network.autoFare?.baseDistanceKm === 1.5 &&
      network.autoFare?.perKmInr === 20 &&
      network.autoFare?.nightSurchargePercent === 25 &&
      network.autoFare?.nightWindow === '00:00-05:00',
    'RTA auto fare rules do not match the verified ₹30/1.5km + ₹20/km + 25% 00:00-05:00 contract'
  );
}

if (pmpml) {
  const routes = pmpml.routes ?? [];
  check(routes.length > 0, 'pmpml_routes.json has no routes');
  const numbers = new Set(routes.map((r) => r.routeNumber));
  check(numbers.size === routes.length, 'pmpml_routes.json has duplicate route numbers');
  for (const required of ['MS-31', 'MS-41', 'MS-50', 'MS-52', 'MS-53', 'MS-54', 'MS-55', 'MS-56']) {
    check(numbers.has(required), `pmpml_routes.json missing verified route ${required}`);
  }
  for (const route of routes) {
    check(
      route.connectedStationIds.length > 0,
      `route ${route.routeNumber} has no connectedStationIds`
    );
    check(
      typeof route.frequency === 'string' && route.frequency.length > 0,
      `route ${route.routeNumber} has no frequency`
    );
    check(
      /^\d{2}:\d{2}$/.test(route.operatingWindow?.first ?? '') &&
        /^\d{2}:\d{2}$/.test(route.operatingWindow?.last ?? ''),
      `route ${route.routeNumber} has invalid operatingWindow`
    );
  }
}

for (const legacyPath of LEGACY_PATHS) {
  const legacy = readJson(legacyPath);
  if (!legacy) continue;
  check(legacy.stations?.length === 23, `${path.relative(ROOT, legacyPath)} has ${legacy.stations?.length} stations, expected 23`);
  check(
    legacy.stations?.every((s) => s.code?.startsWith('PMR-')),
    `${path.relative(ROOT, legacyPath)} has a station code outside the PMR- series`
  );
  check(
    legacy.stations?.filter((s) => s.status === 'CLOSED').every((s) => typeof s.redirectStationId === 'string'),
    `${path.relative(ROOT, legacyPath)} has a closed station without redirectStationId`
  );
}

if (failures.length > 0) {
  console.error(`[validate:transit] FAIL — ${failures.length} of ${checks} checks failed`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}

console.log(`[validate:transit] PASS — ${checks} checks`);
console.log('  lines: pink=23, purple=14, aqua=16');
console.log('  closed pink: baner-gaon, baner-pashan-link-road, bhosalenagar-rbi, shivajinagar');
console.log('  reopened pink: balewadi-high-street, balewadi-phata (2026-11-25)');
console.log(`  pmpml routes: ${pmpml?.routes?.length ?? 0}`);
process.exit(0);
