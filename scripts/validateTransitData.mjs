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
const GTFS_BUS_PATH = path.join(ROOT, 'server', 'data', 'gtfs_bus.json');
const GTFS_METRO_PATH = path.join(ROOT, 'server', 'data', 'gtfs_metro.json');
const GTFS_STATION_LINKS_PATH = path.join(ROOT, 'server', 'data', 'gtfs_station_links.json');
const PUBLIC_DIR = path.join(ROOT, 'public');
const LEGACY_PATHS = [path.join(ROOT, 'server', 'stations.json'), path.join(ROOT, 'public', 'stations.json')];

const failures = [];
const warnings = [];
let checks = 0;

function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findTxtFilesUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.txt')) {
        results.push(path.relative(ROOT, fullPath));
      }
    }
  }
  return results;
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
const gtfsBus = readJson(GTFS_BUS_PATH);
const gtfsMetro = readJson(GTFS_METRO_PATH);
const gtfsStationLinks = readJson(GTFS_STATION_LINKS_PATH);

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
    // Verified 2026-12-02: these four remain closed (§7.8 #14).
    for (const id of ['baner-gaon', 'baner-pashan-link-road', 'bhosalenagar-rbi', 'shivajinagar']) {
      check(statusOf(id) === 'CLOSED', `expected "${id}" to be CLOSED`);
      const member = pink.membership.find((m) => m.stationId === id);
      const redirect = member?.redirectStationId
        ? pink.membership.find((m) => m.stationId === member.redirectStationId)
        : null;
      check(
        Boolean(redirect && redirect.status === 'OPEN'),
        `closed Pink station "${id}" does not resolve to a valid open redirectStationId (got "${member?.redirectStationId ?? null}")`
      );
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

// ---------------------------------------------------------------------------
// Phase 1 (§7.8) — Compiled GTFS Bus, Metro, Station Links & public/ hygiene
// ---------------------------------------------------------------------------
let busStopsCount = 0;
let busRoutesCount = 0;
let busTotalDepartures = 0;

if (gtfsBus) {
  const stops = gtfsBus.stops ?? {};
  const routesById = gtfsBus.routesById ?? {};
  const routeNumberIndex = gtfsBus.routeNumberIndex ?? {};
  const stopRouteIndex = gtfsBus.stopRouteIndex ?? {};

  busStopsCount = Object.keys(stops).length;
  busRoutesCount = Object.keys(routesById).length;

  // §7.8 #1: gtfs_bus.stops count > 5,000
  check(busStopsCount > 5000, `gtfs_bus.stops count is ${busStopsCount}, expected > 5000`);

  // §7.8 #2: Object.keys(gtfs_bus.routesById).length >= 600
  check(busRoutesCount >= 600, `gtfs_bus.routesById count is ${busRoutesCount}, expected >= 600`);

  // §7.8 #3, #7, #8, #9, #10 across all bus routes
  let offsetLenViolations = 0;
  let offsetOrderViolations = 0;
  let depViolations = 0;
  let shapeViolations = 0;

  for (const [routeId, route] of Object.entries(routesById)) {
    const stopIds = Array.isArray(route.stopIds) ? route.stopIds : [];
    const offsets = Array.isArray(route.stopOffsetsMin) ? route.stopOffsetsMin : [];
    const deps = Array.isArray(route.departuresMin) ? route.departuresMin : [];
    const shape = Array.isArray(route.shape) ? route.shape : [];

    busTotalDepartures += deps.length;

    // §7.8 #7: stopOffsetsMin.length === stopIds.length
    if (offsets.length !== stopIds.length) {
      offsetLenViolations += 1;
      if (offsetLenViolations <= 10) {
        failures.push(
          `gtfs_bus route "${routeId}" (${route.routeNumber}) stopOffsetsMin.length (${offsets.length}) !== stopIds.length (${stopIds.length})`
        );
      }
    }

    // §7.8 #8: stopOffsetsMin is non-decreasing
    for (let i = 1; i < offsets.length; i += 1) {
      if (!Number.isFinite(offsets[i]) || !Number.isFinite(offsets[i - 1]) || offsets[i] < offsets[i - 1]) {
        offsetOrderViolations += 1;
        if (offsetOrderViolations <= 10) {
          failures.push(
            `gtfs_bus route "${routeId}" (${route.routeNumber}) stopOffsetsMin decreases at index ${i}: ${offsets[i - 1]} -> ${offsets[i]}`
          );
        }
        break;
      }
    }

    // §7.8 #9: departuresMin sorted ascending and every value within 0..1800
    for (let i = 0; i < deps.length; i += 1) {
      const val = deps[i];
      if (!Number.isFinite(val) || val < 0 || val > 1800) {
        depViolations += 1;
        if (depViolations <= 10) {
          failures.push(
            `gtfs_bus route "${routeId}" (${route.routeNumber}) departure out of 0..1800 range at index ${i}: ${val}`
          );
        }
        break;
      }
      if (i > 0 && val < deps[i - 1]) {
        depViolations += 1;
        if (depViolations <= 10) {
          failures.push(
            `gtfs_bus route "${routeId}" (${route.routeNumber}) departuresMin not sorted ascending at index ${i}: ${deps[i - 1]} -> ${val}`
          );
        }
        break;
      }
    }

    // §7.8 #10: shape has >= 2 points and shape[0] is within 1 km of stops[stopIds[0]]
    const firstStop = stops[stopIds[0]];
    if (shape.length < 2) {
      shapeViolations += 1;
      if (shapeViolations <= 10) {
        failures.push(
          `gtfs_bus route "${routeId}" (${route.routeNumber}) shape has ${shape.length} points, expected >= 2`
        );
      }
    } else if (!firstStop) {
      shapeViolations += 1;
      if (shapeViolations <= 10) {
        failures.push(
          `gtfs_bus route "${routeId}" (${route.routeNumber}) first stop "${stopIds[0]}" missing from gtfs_bus.stops`
        );
      }
    } else {
      const distM = haversineMeters(shape[0][0], shape[0][1], firstStop.lat, firstStop.lng);
      if (!Number.isFinite(distM) || distM > 1000) {
        shapeViolations += 1;
        if (shapeViolations <= 10) {
          failures.push(
            `gtfs_bus route "${routeId}" (${route.routeNumber}) shape[0] is ${Math.round(distM)}m from stops[${stopIds[0]}] (${firstStop.name}), expected <= 1000m`
          );
        }
      }
    }
  }

  check(busTotalDepartures >= 9000, `gtfs_bus total departuresMin entries is ${busTotalDepartures}, expected >= 9000`);
  check(offsetLenViolations === 0, `gtfs_bus had ${offsetLenViolations} route(s) with stopOffsetsMin length mismatch`);
  check(offsetOrderViolations === 0, `gtfs_bus had ${offsetOrderViolations} route(s) with non-monotonic stopOffsetsMin`);
  check(depViolations === 0, `gtfs_bus had ${depViolations} route(s) with invalid or unsorted departuresMin`);
  check(shapeViolations === 0, `gtfs_bus had ${shapeViolations} route(s) violating shape length/proximity rules`);

  // §7.8 #4: Every routeNumberIndex[n] is a non-empty array of existing route IDs
  let rniViolations = 0;
  for (const [routeNum, ids] of Object.entries(routeNumberIndex)) {
    if (!Array.isArray(ids) || ids.length === 0) {
      rniViolations += 1;
      if (rniViolations <= 10) {
        failures.push(`gtfs_bus routeNumberIndex["${routeNum}"] is empty or not an array`);
      }
      continue;
    }
    for (const rid of ids) {
      if (!routesById[rid]) {
        rniViolations += 1;
        if (rniViolations <= 10) {
          failures.push(`gtfs_bus routeNumberIndex["${routeNum}"] references missing routeId "${rid}"`);
        }
      }
    }
  }
  check(
    Object.keys(routeNumberIndex).length > 0 && rniViolations === 0,
    `gtfs_bus routeNumberIndex had ${rniViolations} invalid entries`
  );

  // §7.8 #5: Route number "324" maps to exactly 2 route IDs, and neither has routeNumber === "189"
  const ids324 = routeNumberIndex['324'];
  check(
    Array.isArray(ids324) && ids324.length === 2,
    `gtfs_bus routeNumberIndex["324"] has length ${Array.isArray(ids324) ? ids324.length : 'missing'}, expected 2`
  );
  if (Array.isArray(ids324)) {
    const has189 = ids324.some((rid) => routesById[rid]?.routeNumber === '189');
    const all324 = ids324.every((rid) => routesById[rid]?.routeNumber === '324');
    check(
      !has189 && all324,
      `gtfs_bus routeNumberIndex["324"] resolves to routeNumbers [${ids324.map((rid) => routesById[rid]?.routeNumber).join(', ')}], expected ["324", "324"] and never "189"`
    );
  }

  // §7.8 #6: Every stopRouteIndex entry references an existing route and a valid position within stopIds
  let sriViolations = 0;
  for (const [stopId, entries] of Object.entries(stopRouteIndex)) {
    if (!Array.isArray(entries)) {
      sriViolations += 1;
      continue;
    }
    for (const tuple of entries) {
      const [rid, pos] = Array.isArray(tuple) ? tuple : [null, -1];
      const route = rid ? routesById[rid] : null;
      if (
        !route ||
        !Number.isInteger(pos) ||
        pos < 0 ||
        pos >= route.stopIds.length ||
        route.stopIds[pos] !== stopId
      ) {
        sriViolations += 1;
        if (sriViolations <= 10) {
          failures.push(
            `gtfs_bus stopRouteIndex["${stopId}"] has invalid entry [${rid}, ${pos}]`
          );
        }
      }
    }
  }
  check(
    Object.keys(stopRouteIndex).length > 0 && sriViolations === 0,
    `gtfs_bus stopRouteIndex had ${sriViolations} invalid entries`
  );
}

if (gtfsMetro) {
  // §7.8 #11: gtfs_metro.lines has exactly 3 entries with IDs pink, purple, aqua
  const metroLines = Array.isArray(gtfsMetro.lines) ? gtfsMetro.lines : [];
  const metroLineIds = metroLines.map((l) => l.id).sort();
  check(
    metroLines.length === 3 &&
      metroLineIds[0] === 'aqua' &&
      metroLineIds[1] === 'pink' &&
      metroLineIds[2] === 'purple',
    `gtfs_metro.lines has [${metroLines.map((l) => l.id).join(', ')}], expected exactly 3 entries: pink, purple, aqua`
  );

  // §7.8 #12: Every metro route's offsetsSec is non-decreasing and matches stopIds.length
  const metroRoutes = Array.isArray(gtfsMetro.routes) ? gtfsMetro.routes : [];
  check(metroRoutes.length > 0, 'gtfs_metro.routes is empty');
  let metroOffsetViolations = 0;
  let missingOdFaresCount = 0;
  const missingOdSample = [];

  for (const route of metroRoutes) {
    const stopIds = Array.isArray(route.stopIds) ? route.stopIds : [];
    const offsetsSec = Array.isArray(route.offsetsSec) ? route.offsetsSec : [];
    if (offsetsSec.length !== stopIds.length) {
      metroOffsetViolations += 1;
      failures.push(
        `gtfs_metro route "${route.id}" offsetsSec.length (${offsetsSec.length}) !== stopIds.length (${stopIds.length})`
      );
    } else {
      for (let i = 1; i < offsetsSec.length; i += 1) {
        if (!Number.isFinite(offsetsSec[i]) || offsetsSec[i] < offsetsSec[i - 1]) {
          metroOffsetViolations += 1;
          failures.push(
            `gtfs_metro route "${route.id}" offsetsSec decreases at index ${i}: ${offsetsSec[i - 1]} -> ${offsetsSec[i]}`
          );
          break;
        }
      }
    }

    // §7.8 #13: Every metro OD pair reachable on one line has a fare entry (warn, do not fail)
    const lineId = route.lineId ?? String(route.id).split(':')[0];
    const lineFares = gtfsMetro.fares?.[lineId] ?? {};
    for (let i = 0; i < stopIds.length; i += 1) {
      for (let j = i + 1; j < stopIds.length; j += 1) {
        const key = `${stopIds[i]}|${stopIds[j]}`;
        if (!Number.isFinite(lineFares[key])) {
          missingOdFaresCount += 1;
          if (missingOdSample.length < 5) {
            missingOdSample.push(`${lineId}:${key}`);
          }
        }
      }
    }
  }

  check(metroOffsetViolations === 0, `gtfs_metro had ${metroOffsetViolations} route(s) with invalid offsetsSec`);
  if (missingOdFaresCount > 0) {
    warn(
      `gtfs_metro missing ${missingOdFaresCount} single-line OD fare entries (sample: ${missingOdSample.join(', ')})`
    );
  }
}

if (gtfsStationLinks && gtfsMetro) {
  // §7.8 #15: Every gtfs_station_links entry with a non-null gtfsStopId references an existing metro stop
  const metroStopIdSet = new Set((gtfsMetro.stops ?? []).map((s) => s.id));
  const links = Array.isArray(gtfsStationLinks.links) ? gtfsStationLinks.links : [];
  check(links.length > 0, 'gtfs_station_links.links is empty');
  let badLinkCount = 0;
  for (const link of links) {
    if (link.gtfsStopId === null) {
      // §7.4: Print warning with station name for any null gtfsStopId
      const stationName = network?.stations?.[link.appStationId]?.name?.en ?? link.appStationId;
      warn(`unlinked metro station (${link.line}): ${stationName} [${link.appStationId}] -> gtfsStopId: null`);
    } else if (!metroStopIdSet.has(link.gtfsStopId)) {
      badLinkCount += 1;
      failures.push(
        `gtfs_station_links entry (${link.line}:${link.appStationId}) references missing metro stop "${link.gtfsStopId}"`
      );
    }
  }
  check(badLinkCount === 0, `gtfs_station_links had ${badLinkCount} broken metro stop reference(s)`);
}

// §7.8 #16: No .txt GTFS source file exists under public/
const publicTxtFiles = findTxtFilesUnder(PUBLIC_DIR);
check(
  publicTxtFiles.length === 0,
  `found ${publicTxtFiles.length} .txt file(s) under public/ (must be 0): ${publicTxtFiles.join(', ')}`
);

if (warnings.length > 0) {
  console.warn(`[validate:transit] WARN — ${warnings.length} warning(s)`);
  for (const w of warnings) console.warn(`  ! ${w}`);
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
console.log(`  gtfs_bus: ${busStopsCount} stops, ${busRoutesCount} routes, ${busTotalDepartures} departures`);
console.log(`  gtfs_metro: ${gtfsMetro?.stops?.length ?? 0} stops, ${gtfsMetro?.routes?.length ?? 0} directed routes (synthetic=${Boolean(gtfsMetro?.synthetic)})`);
console.log(`  gtfs_station_links: ${gtfsStationLinks?.links?.length ?? 0} links (${warnings.filter((w) => w.startsWith('unlinked metro station')).length} unlinked warnings)`);
process.exit(0);
