#!/usr/bin/env node
/**
 * Project the authoritative network file into the legacy flat station dataset
 * consumed by the existing Express API, the PWA mirror and the current UI.
 *
 * Source of truth: server/data/pune_metro_network.json
 * Outputs:         server/stations.json, public/stations.json
 *
 * Run: node scripts/buildTransitData.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NETWORK_PATH = path.join(ROOT, 'server', 'data', 'pune_metro_network.json');

function fail(message) {
  console.error(`[build:data] FAIL — ${message}`);
  process.exit(1);
}

if (!fs.existsSync(NETWORK_PATH)) fail(`missing ${NETWORK_PATH}`);

const network = JSON.parse(fs.readFileSync(NETWORK_PATH, 'utf8'));
const pink = network.lines.find((l) => l.id === 'pink');
if (!pink) fail('network has no pink line');

const stations = pink.membership
  .slice()
  .sort((a, b) => a.sequence - b.sequence)
  .map((member) => {
    const physical = network.stations[member.stationId];
    if (!physical) fail(`unknown stationId ${member.stationId}`);

    const record = {
      id: physical.id,
      code: member.code,
      lineId: 'line-3-pink',
      name: physical.name,
      aliases: physical.aliases ?? [],
      type: physical.type,
      status: member.status,
      lat: physical.lat,
      lng: physical.lng,
      frequencyEstimate: physical.frequencyEstimate,
      lastTrainTowardsDistrictCourt: physical.lastTrainTowardsDistrictCourt ?? pink.lastTrain,
      lastTrainTowardsMaan: physical.lastTrainTowardsMaan ?? pink.lastTrain,
      feederBusLastTime: physical.feederBusLastTime ?? pink.lastTrain,
      exits: physical.exits ?? [],
      lifts: physical.lifts ?? [],
      singleStaircaseWarning: Boolean(physical.singleStaircaseWarning),
      interchange: physical.interchange ?? [],
      feederBuses: physical.feederBuses ?? [],
      seniorNote: physical.seniorNote ?? '',
    };

    if (member.status === 'CLOSED') {
      const target = member.redirectStationId ? network.stations[member.redirectStationId] : null;
      record.redirectStationId = member.redirectStationId ?? undefined;
      record.note =
        physical.note ??
        `${physical.name.en} is not yet open for passenger service. Use ${target?.name?.en ?? 'the nearest open station'} instead.`;
    } else if (physical.note) {
      record.note = physical.note;
    }

    if (physical.interchangeNote) record.interchangeNote = physical.interchangeNote;

    return record;
  });

const output = {
  network: network.network,
  primaryLine: network.primaryLine,
  lastUpdated: network.lastUpdated,
  rtaAutoFare: network.autoFare,
  stations,
  otherLinesSummary: network.otherLinesSummary,
  weeklyHotspotsSeed: network.weeklyHotspotsSeed,
};

const json = JSON.stringify(output, null, 2) + '\n';
const targets = [path.join(ROOT, 'server', 'stations.json'), path.join(ROOT, 'public', 'stations.json')];
for (const target of targets) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, json, 'utf8');
  console.log(`[build:data] wrote ${path.relative(ROOT, target)}`);
}

const closed = stations.filter((s) => s.status === 'CLOSED');
console.log(
  `[build:data] ${stations.length} pink stations · ${closed.length} closed (${closed
    .map((s) => s.id)
    .join(', ')})`
);
