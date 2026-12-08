#!/usr/bin/env node
/**
 * GharTak Transit Planner Benchmark Harness (Phase 6 — §13.3 & §14.2)
 *
 * Evaluates all 10 Pune OD pairs at a fixed weekday 09:30 IST timestamp
 * (overridable via --date=YYYY-MM-DD --time=HH:MM), prints a summary table,
 * writes server/data/bench-planner.json, and checks §14.2 acceptance criteria:
 *   - Every pair returns >= 1 journey
 *   - No journey alights > 1.2 km from its destination unless explicitly warned
 */
import fs from 'node:fs';
import path from 'node:path';
import { planDoorToDoorTrip } from '../server/services/doorToDoorEngine.ts';
import { haversineMeters } from '../server/services/walkingNetwork.ts';

const OD_PAIRS = [
  { id: 1, origin: 'Hinjawadi Phase 1', destination: 'Swargate' },
  { id: 2, origin: 'Wakad Chowk', destination: 'Kothrud' },
  { id: 3, origin: 'Baner', destination: 'Kharadi' },
  { id: 4, origin: 'Pimple Saudagar', destination: 'Pune Station' },
  { id: 5, origin: 'Vanaz', destination: 'Ramwadi' },
  { id: 6, origin: 'Katraj', destination: 'Shivajinagar' },
  { id: 7, origin: 'Hadapsar', destination: 'Hinjawadi Phase 1' },
  { id: 8, origin: 'Aundh', destination: 'Camp Pune' },
  { id: 9, origin: 'PCMC', destination: 'Swargate' },
  { id: 10, origin: 'Kothrud', destination: 'Viman Nagar' },
];

function parseArgs(argv) {
  let dateStr = '2026-12-10'; // Thursday (weekday)
  let timeStr = '09:30';
  for (const arg of argv) {
    if (arg.startsWith('--date=')) dateStr = arg.slice('--date='.length).trim();
    if (arg.startsWith('--time=')) timeStr = arg.slice('--time='.length).trim();
  }
  const isoIst = `${dateStr}T${timeStr}:00+05:30`;
  const parsed = new Date(isoIst);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid --date/--time arguments: ${isoIst}`);
  }
  return { dateStr, timeStr, clock: parsed };
}

function summarizeJourney(journey, destCoords) {
  const transitLegs = journey.legs.filter((l) => l.mode === 'bus' || l.mode === 'metro');
  const lines =
    transitLegs.length === 0
      ? 'WALK'
      : transitLegs
          .map((l) =>
            l.mode === 'metro' ? `${(l.lineId ?? 'metro').toUpperCase()} Metro` : `Bus ${l.routeNumber ?? ''}`
          )
          .join(' -> ');

  const firstTransit = transitLegs[0] ?? null;
  const lastTransit = transitLegs[transitLegs.length - 1] ?? null;
  const boardStop = firstTransit ? firstTransit.from.name : journey.legs[0]?.from.name ?? '-';
  const alightStop = lastTransit
    ? lastTransit.to.name
    : journey.legs[journey.legs.length - 1]?.to.name ?? '-';
  const transferStops =
    transitLegs.length > 1
      ? transitLegs
          .slice(0, -1)
          .map((l) => l.to.name)
          .join(', ')
      : '-';

  const egressMeters = lastTransit
    ? Math.round(haversineMeters(lastTransit.to.coords, destCoords))
    : 0;

  return {
    lines,
    boardStop,
    transferStops,
    alightStop,
    totalMinutes: journey.totalMinutes,
    fareInr: journey.fareInr,
    transfers: journey.transfers,
    walkMeters: journey.walkMeters,
    egressMeters,
    warnings: journey.warnings,
    tags: journey.tags,
  };
}

async function main() {
  const { dateStr, timeStr, clock } = parseArgs(process.argv.slice(2));
  console.log(`\nGharTak Transit Planner Benchmark — ${dateStr} ${timeStr} IST\n`);

  const results = [];
  const failures = [];

  for (const pair of OD_PAIRS) {
    const t0 = Date.now();
    const plan = await planDoorToDoorTrip({
      originText: pair.origin,
      destinationQuery: pair.destination,
      currentTimeIST: clock,
    });
    const elapsedMs = Date.now() - t0;

    const journeys = plan.journeys ?? [];
    const warnings = plan.planWarnings ?? [];
    const top = journeys[0] ?? null;

    if (plan.status !== 'ok' || !top) {
      failures.push(`Pair #${pair.id} (${pair.origin} -> ${pair.destination}): status=${plan.status}, journeys=${journeys.length}`);
      results.push({
        id: pair.id,
        origin: pair.origin,
        destination: pair.destination,
        status: plan.status,
        elapsedMs,
        journeysCount: journeys.length,
        top: null,
        warnings,
      });
      continue;
    }

    const topSummary = summarizeJourney(top, plan.destination.coords);
    const hasEgressWarning =
      warnings.some((w) => /walk|far|km|nearest/i.test(w)) ||
      top.warnings.some((w) => /walk|far|km|nearest/i.test(w));

    if (topSummary.egressMeters > 1200 && !hasEgressWarning) {
      failures.push(
        `Pair #${pair.id} (${pair.origin} -> ${pair.destination}): unlabelled egress ${topSummary.egressMeters} m > 1200 m`
      );
    }

    results.push({
      id: pair.id,
      origin: pair.origin,
      destination: pair.destination,
      status: plan.status,
      elapsedMs,
      journeysCount: journeys.length,
      top: topSummary,
      allJourneys: journeys.map((j) => summarizeJourney(j, plan.destination.coords)),
      warnings,
    });
  }

  // Print clean summary table
  const header = [
    '#',
    'OD Pair',
    'Lines',
    'Board',
    'Transfer',
    'Alight',
    'Min',
    'INR',
    'Xfer',
    'Walk(m)',
    'Egress(m)',
  ];
  console.log(header.join(' | '));
  console.log(header.map(() => '---').join(' | '));
  for (const r of results) {
    const s = r.top;
    if (!s) {
      console.log(`${r.id} | ${r.origin} -> ${r.destination} | FAIL (${r.status}) | - | - | - | - | - | - | - | -`);
    } else {
      console.log(
        `${r.id} | ${r.origin} -> ${r.destination} | ${s.lines} | ${s.boardStop} | ${s.transferStops} | ${s.alightStop} | ${s.totalMinutes} | ₹${s.fareInr} | ${s.transfers} | ${s.walkMeters} | ${s.egressMeters}`
      );
    }
  }

  const outPath = path.resolve(process.cwd(), 'server', 'data', 'bench-planner.json');
  const payload = {
    generatedAtIso: new Date().toISOString(),
    benchmarkClockIst: `${dateStr} ${timeStr} IST`,
    totalPairs: OD_PAIRS.length,
    passedPairs: results.filter((r) => r.status === 'ok' && r.journeysCount >= 1).length,
    failures,
    results,
  };
  fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`\nWrote benchmark report to ${path.relative(process.cwd(), outPath)}`);

  if (failures.length > 0) {
    console.error('\nBENCHMARK FAILURES:');
    for (const f of failures) console.error(` - ${f}`);
    process.exit(1);
  }
  console.log(`\nPASS — all ${OD_PAIRS.length} OD pairs returned valid journeys.\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
