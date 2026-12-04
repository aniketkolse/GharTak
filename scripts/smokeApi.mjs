#!/usr/bin/env node
/**
 * End-to-end API smoke test.
 *
 * Boots the real Express server on a throwaway port, then asserts that every
 * deterministic transit endpoint answers with the shape the UI expects. This is
 * the only check that proves the server routes, the bundled JSON snapshots and
 * the transit engine all agree at runtime — the unit tests only cover the engine
 * in isolation.
 *
 * Run: npm run smoke
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.SMOKE_PORT || 4187);
const BASE = `http://127.0.0.1:${PORT}`;
const BOOT_TIMEOUT_MS = 120_000;

const isWindows = process.platform === 'win32';

let child = null;
let childOutput = '';

function startServer() {
  // Run tsx's CLI directly through this Node binary: avoids `npx`/`shell: true`
  // (which mangles quoting on Windows) and keeps the child tree simple to kill.
  const tsxCli = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  child = spawn(process.execPath, [tsxCli, 'server.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const capture = (chunk) => {
    childOutput += chunk.toString();
    if (childOutput.length > 20_000) childOutput = childOutput.slice(-20_000);
  };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      childOutput += `\n[smoke] server exited with code ${code}\n`;
    }
  });
}

function stopServer() {
  if (!child || child.killed) return;
  if (isWindows) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      child.kill('SIGKILL');
    }
  } else {
    child.kill('SIGTERM');
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForHealth() {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return res.json();
    } catch {
      /* server not up yet */
    }
    await sleep(500);
  }
  throw new Error(`Server did not answer /api/health within ${BOOT_TIMEOUT_MS}ms`);
}

async function getJson(url) {
  const res = await fetch(`${BASE}${url}`);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, data, text };
}

async function postJson(url, body) {
  const res = await fetch(`${BASE}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, data, text };
}

const results = [];

function check(name, fn) {
  results.push({ name, fn });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/* ---------------------------------------------------------------- checks -- */

check('GET /api/health reports the transit engine', async () => {
  const { status, data } = await getJson('/api/health');
  assert(status === 200, `expected 200, got ${status}`);
  assert(data?.ok === true, 'ok flag missing');
  assert(data?.transitEngine?.lines === 3, 'transitEngine.lines must be 3');
  assert(data?.transitEngine?.pinkStations === 23, 'transitEngine.pinkStations must be 23');
  assert(data?.transitEngine?.pmpmlRoutes === 37, 'transitEngine.pmpmlRoutes must be 37');
  assert(data?.transitEngine?.timetableOnly === true, 'timetableOnly must be true');
  assert(data?.models?.plan === 'gemini-4-hydrogen', 'plan model drift');
  assert(data?.models?.live === 'gemini-3.8-live', 'live model drift');
});

check('GET /api/metro/map returns all three lines with stations', async () => {
  const { status, data } = await getJson('/api/metro/map');
  assert(status === 200, `expected 200, got ${status}`);
  assert(Array.isArray(data?.lines), 'lines must be an array');
  assert(data.lines.length === 3, `expected 3 lines, got ${data.lines?.length}`);
  const ids = data.lines.map((line) => line.id).sort();
  assert(
    JSON.stringify(ids) === JSON.stringify(['aqua', 'pink', 'purple']),
    `unexpected line ids: ${ids.join(', ')}`
  );
  for (const line of data.lines) {
    assert(line.stations.length > 0, `${line.id} has no stations`);
    for (const station of line.stations) {
      assert(typeof station.lat === 'number' && Number.isFinite(station.lat), `${line.id}/${station.id} bad lat`);
      assert(typeof station.lng === 'number' && Number.isFinite(station.lng), `${line.id}/${station.id} bad lng`);
      assert(station.name?.en && station.name?.mr && station.name?.hi, `${line.id}/${station.id} missing trilingual name`);
    }
  }
});

check('GET /api/metro/schedule returns a verified Pink Line journey', async () => {
  const { status, data } = await getJson(
    '/api/metro/schedule?from=hinjawadi-ph1&to=district-court&lang=en'
  );
  assert(status === 200, `expected 200, got ${status}: ${JSON.stringify(data).slice(0, 200)}`);
  assert(Array.isArray(data?.legs) && data.legs.length > 0, 'legs must be non-empty');
  assert(typeof data.totalFareInr === 'number' && data.totalFareInr > 0, 'totalFareInr must be positive');
  assert(typeof data.totalTravelMinutes === 'number' && data.totalTravelMinutes > 0, 'travel time must be positive');
  assert(data.estimated === true, 'estimated flag must be true');
  const firstLeg = data.legs[0];
  assert(firstLeg.lineId === 'pink', `expected pink first leg, got ${firstLeg.lineId}`);
  assert(Array.isArray(firstLeg.nextDepartures), 'nextDepartures must be an array');
  assert(firstLeg.fareInr > 0, 'leg fare must be positive');
});

check('GET /api/metro/schedule redirects a closed station endpoint', async () => {
  const { status, data } = await getJson(
    '/api/metro/schedule?from=baner-gaon&to=district-court&lang=en'
  );
  assert(status === 200, `expected 200, got ${status}`);
  assert(data?.from?.id === 'aundh', `baner-gaon must redirect to aundh, got ${data?.from?.id}`);
  assert(Boolean(data?.redirect?.notice), 'redirect notice must be present');
});

check('GET /api/metro/schedule handles a Purple/Aqua interchange at District Court', async () => {
  const { status, data } = await getJson(
    '/api/metro/schedule?from=swargate&to=vanaz&lang=en'
  );
  assert(status === 200, `expected 200, got ${status}`);
  assert(data.legs.length >= 2, `expected an interchange, got ${data.legs.length} leg(s)`);
  assert(data.interchange.required === true, 'interchange.required must be true');
  assert(
    data.interchange.separateTicket === false,
    'Purple/Aqua at District Court must not need a second ticket'
  );
  assert(data.tickets.length === 1, `Purple/Aqua is one Maha Metro ticket, got ${data.tickets.length}`);
  assert(data.tickets[0].operator === 'maha', `expected maha operator, got ${data.tickets[0].operator}`);
});

check('GET /api/metro/schedule gives a Pink leg its own ticket', async () => {
  const { status, data } = await getJson(
    '/api/metro/schedule?from=hinjawadi-ph1&to=vanaz&lang=en'
  );
  assert(status === 200, `expected 200, got ${status}`);
  assert(data.interchange.required === true, 'interchange.required must be true');
  assert(
    data.interchange.separateTicket === true,
    'a Pink leg must be marked as needing a separate ticket'
  );
  assert(data.tickets.length === 2, `Pink + Aqua needs 2 tickets, got ${data.tickets.length}`);
});

check('GET /api/pmpml/search returns verified routes for a station', async () => {
  const { status, data } = await getJson('/api/pmpml/search?station=hinjawadi-ph1&lang=en');
  assert(status === 200, `expected 200, got ${status}`);
  assert(Array.isArray(data?.matches), 'matches must be an array');
  assert(data.matches.length > 0, 'expected at least one PMPML route at Hinjawadi');
  for (const route of data.matches) {
    assert(typeof route.routeNumber === 'string' && route.routeNumber.length > 0, 'route number missing');
    assert(route.source === 'bundled-verified' || route.source === 'gtfs' || route.source === 'live', 'bad source');
  }
});

check('GET /api/pmpml/search resolves a free-text destination', async () => {
  const { status, data } = await getJson('/api/pmpml/search?to=Pimple%20Gurav&lang=en');
  assert(status === 200, `expected 200, got ${status}`);
  assert(Array.isArray(data?.matches), 'matches must be an array');
});

check('POST /api/fare/auto applies the verified day slab', async () => {
  const { status, data } = await postJson('/api/fare/auto', {
    distanceKm: 10,
    lang: 'en',
    timeIST: '14:00',
  });
  assert(status === 200, `expected 200, got ${status}: ${JSON.stringify(data).slice(0, 200)}`);
  assert(data.finalFareInr === 200, `10 km at 14:00 must be 200, got ${data.finalFareInr}`);
  assert(data.isNightWindow === false, 'isNightWindow must be false at 14:00');
  assert(data.distanceSource === 'user', `expected user distance source, got ${data.distanceSource}`);
});

check('POST /api/fare/auto applies the verified night surcharge', async () => {
  const { status, data } = await postJson('/api/fare/auto', {
    distanceKm: 10,
    lang: 'en',
    timeIST: '01:30',
  });
  assert(status === 200, `expected 200, got ${status}`);
  assert(data.finalFareInr === 250, `10 km at 01:30 must be 250, got ${data.finalFareInr}`);
  assert(data.isNightWindow === true, 'isNightWindow must be true at 01:30');
});

check('POST /api/fare/auto adds the verified luggage fee', async () => {
  const { status, data } = await postJson('/api/fare/auto', {
    distanceKm: 10,
    lang: 'en',
    timeIST: '14:00',
    luggageCount: 2,
  });
  assert(status === 200, `expected 200, got ${status}`);
  assert(data.finalFareInr === 206, `10 km + 2 bags must be 206, got ${data.finalFareInr}`);
});

check('POST /api/fare/auto rejects a nonsense distance', async () => {
  const { status } = await postJson('/api/fare/auto', { distanceKm: -4, lang: 'en' });
  assert(status >= 400 && status < 500, `expected 4xx, got ${status}`);
});

check('GET /api/alerts returns an empty-but-valid alert list', async () => {
  const { status, data } = await getJson('/api/alerts?lang=en');
  assert(status === 200, `expected 200, got ${status}`);
  assert(Array.isArray(data?.alerts), 'alerts must be an array');
  assert(typeof data?.ttlMinutes === 'number', 'ttlMinutes must be a number');
});

check('POST /api/voice-query answers without a server error', async () => {
  const { status, data } = await postJson('/api/voice-query', {
    query: 'Which bus goes to Pimple Gurav?',
    lang: 'en',
  });
  assert(status === 200, `expected 200, got ${status}: ${JSON.stringify(data).slice(0, 300)}`);
  assert(typeof data?.reply === 'string' && data.reply.length > 0, 'reply must be non-empty');
  assert(Array.isArray(data?.usedTools), 'usedTools must be an array');
  assert(data.source === 'gemini' || data.source === 'deterministic', `unexpected source ${data.source}`);
});

check('frontend bundle is served', async () => {
  const res = await fetch(`${BASE}/`);
  assert(res.status === 200, `expected 200 from /, got ${res.status}`);
  const html = await res.text();
  assert(html.includes('<div id="root"'), 'index.html missing #root mount point');
});

/* ----------------------------------------------------------------- runner -- */

async function main() {
  console.log(`[smoke] starting server on port ${PORT}…`);
  startServer();

  try {
    await waitForHealth();
    console.log('[smoke] server is healthy, running checks\n');
  } catch (error) {
    console.error(`[smoke] FAIL — ${error.message}`);
    console.error('\n--- server output ---');
    console.error(childOutput.slice(-4000));
    stopServer();
    process.exit(1);
  }

  let failed = 0;
  for (const { name, fn } of results) {
    try {
      await fn();
      console.log(`  PASS  ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`  FAIL  ${name}`);
      console.log(`        ${error.message}`);
    }
  }

  stopServer();

  console.log('');
  if (failed > 0) {
    console.error(`[smoke] FAIL — ${failed}/${results.length} check(s) failed`);
    if (childOutput.trim()) {
      console.error('\n--- server output (tail) ---');
      console.error(childOutput.slice(-4000));
    }
    process.exit(1);
  }

  console.log(`[smoke] PASS — ${results.length}/${results.length} checks passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error('[smoke] crashed:', error);
  stopServer();
  process.exit(1);
});
