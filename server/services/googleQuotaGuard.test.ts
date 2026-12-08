import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  GOOGLE_ROUTES_DAILY_CAP,
  GOOGLE_ROUTES_ESSENTIALS_FIELD_MASK,
  consumeGoogleRoutesTransitQuota,
  getGoogleRoutesQuotaStatus,
  getPacificDateKey,
  resetGoogleRoutesQuotaForTests,
} from './googleQuotaGuard';
import {
  GOOGLE_TRANSIT_FINAL_WALK_TRIGGER_KM,
  evaluateHardTripForGoogleTransit,
  fetchGoogleTransitBusItinerary,
  planDoorToDoorTrip,
  shouldAcceptGoogleTransitItinerary,
  shouldTriggerGoogleTransit,
} from './doorToDoorEngine';

function createMockGoogleTransitResponse(): Response {
  const payload = {
    routes: [
      {
        distanceMeters: 4200,
        duration: '1080s',
        legs: [
          {
            steps: [
              { distanceMeters: 180 },
              {
                distanceMeters: 3750,
                transitDetails: {
                  stopDetails: {
                    departureStop: {
                      name: 'Shivajinagar Bus Stand',
                      location: { latLng: { latitude: 18.5308, longitude: 73.8475 } },
                    },
                    arrivalStop: {
                      name: 'Fergusson College Gate',
                      location: { latLng: { latitude: 18.5229, longitude: 73.8396 } },
                    },
                    departureTime: '2026-12-08T09:00:00Z',
                    arrivalTime: '2026-12-08T09:12:00Z',
                  },
                  transitLine: {
                    name: 'PMPML 113',
                    nameShort: '113',
                    vehicle: { type: 'BUS' },
                  },
                  stopCount: 5,
                },
              },
              { distanceMeters: 220 },
            ],
          },
        ],
      },
    ],
  };

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('getPacificDateKey strictly tracks America/Los_Angeles midnight boundary', () => {
  // 2026-12-09T04:00:00Z is 2026-12-08 20:00 PST in America/Los_Angeles
  const beforePacificMidnight = Date.parse('2026-12-09T04:00:00Z');
  // 2026-12-09T08:05:00Z is 2026-12-09 00:05 PST in America/Los_Angeles
  const afterPacificMidnight = Date.parse('2026-12-09T08:05:00Z');

  assert.equal(getPacificDateKey(beforePacificMidnight), '2026-12-08');
  assert.equal(getPacificDateKey(afterPacificMidnight), '2026-12-09');
});

test('shouldTriggerGoogleTransit fires only when 0 direct buses or final walk > 1.2 km', () => {
  assert.equal(GOOGLE_TRANSIT_FINAL_WALK_TRIGGER_KM, 1.2);
  assert.equal(shouldTriggerGoogleTransit({ directCount: 0, bestFinalWalkKm: null }), true);
  assert.equal(shouldTriggerGoogleTransit({ directCount: 2, bestFinalWalkKm: 0.45 }), false);
  assert.equal(shouldTriggerGoogleTransit({ directCount: 1, bestFinalWalkKm: 1.2 }), false);
  assert.equal(shouldTriggerGoogleTransit({ directCount: 1, bestFinalWalkKm: 1.21 }), true);
});

test('call #276 on same America/Los_Angeles date is blocked before hitting routes.googleapis.com and falls back cleanly', async () => {
  resetGoogleRoutesQuotaForTests({ persistPath: null });
  const fixedNowMs = Date.parse('2026-12-08T18:00:00Z'); // 10:00 AM PST on 2026-12-08
  let fetchCallCount = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    fetchCallCount += 1;
    assert.equal(String(input), 'https://routes.googleapis.com/directions/v2:computeRoutes');
    const headers = init?.headers as Record<string, string>;
    assert.equal(headers['X-Goog-FieldMask'], GOOGLE_ROUTES_ESSENTIALS_FIELD_MASK);

    const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    assert.equal(parsedBody.travelMode, 'TRANSIT');
    // Strictly locked to Essentials SKU — no TRAFFIC_AWARE or Pro/Enterprise routingPreference
    assert.equal('routingPreference' in parsedBody, false);

    return createMockGoogleTransitResponse();
  };

  for (let i = 0; i < GOOGLE_ROUTES_DAILY_CAP; i += 1) {
    const result = await fetchGoogleTransitBusItinerary(
      { lat: 18.53 + i * 0.0001, lng: 73.84 },
      { lat: 18.52, lng: 73.83 },
      { apiKey: 'test-key-for-unit-test', nowMs: fixedNowMs, fetchImpl: mockFetch }
    );
    assert.ok(result, `Expected call #${i + 1} to succeed`);
    assert.equal(result.source, 'google_transit');
    assert.equal(result.legs[0].routeNumber, '113');
  }

  assert.equal(fetchCallCount, 275);
  const statusAtCap = getGoogleRoutesQuotaStatus(fixedNowMs);
  assert.deepEqual(statusAtCap, {
    pacificDate: '2026-12-08',
    usedToday: 275,
    dailyCap: 275,
    remaining: 0,
  });

  // Call #276 on the SAME America/Los_Angeles date MUST be blocked BEFORE invoking fetch
  const blocked276 = await fetchGoogleTransitBusItinerary(
    { lat: 18.591, lng: 73.738 },
    { lat: 18.522, lng: 73.839 },
    { apiKey: 'test-key-for-unit-test', nowMs: fixedNowMs, fetchImpl: mockFetch }
  );
  assert.equal(blocked276, null);
  assert.equal(fetchCallCount, 275, 'Call #276 must never hit routes.googleapis.com');

  // Verify full door-to-door planner still seamlessly returns GharTak local route at cap
  const localFallbackPlan = await planDoorToDoorTrip({
    destinationQuery: 'Fergusson College',
    userCoords: { lat: 18.5912, lng: 73.7389 },
    currentTimeIST: new Date(fixedNowMs),
  });
  assert.equal(localFallbackPlan.status, 'ok');
  assert.ok(localFallbackPlan.autoOption.finalFareInr >= 30);

  // Next America/Los_Angeles calendar day resets daily quota cleanly
  const nextPacificDayMs = Date.parse('2026-12-09T08:05:00Z');
  const nextDayStatus = getGoogleRoutesQuotaStatus(nextPacificDayMs);
  assert.deepEqual(nextDayStatus, {
    pacificDate: '2026-12-09',
    usedToday: 0,
    dailyCap: 275,
    remaining: 275,
  });

  const allowedNextDay = await fetchGoogleTransitBusItinerary(
    { lat: 18.591, lng: 73.738 },
    { lat: 18.522, lng: 73.839 },
    { apiKey: 'test-key-for-unit-test', nowMs: nextPacificDayMs, fetchImpl: mockFetch }
  );
  assert.ok(allowedNextDay);
  assert.equal(fetchCallCount, 276);
});

test('circuit breaker halts outbound calls immediately on HTTP 429 with zero retries', async () => {
  resetGoogleRoutesQuotaForTests({ persistPath: null });
  const nowMs = Date.parse('2026-12-08T19:00:00Z');
  let fetchCalls = 0;

  const rateLimitedFetch: typeof fetch = async () => {
    fetchCalls += 1;
    return new Response('Too Many Requests', { status: 429 });
  };

  const first = await fetchGoogleTransitBusItinerary(
    { lat: 18.53, lng: 73.84 },
    { lat: 18.52, lng: 73.83 },
    { apiKey: 'test-key', nowMs, fetchImpl: rateLimitedFetch }
  );
  assert.equal(first, null);
  assert.equal(fetchCalls, 1);

  const second = await fetchGoogleTransitBusItinerary(
    { lat: 18.55, lng: 73.81 },
    { lat: 18.52, lng: 73.83 },
    { apiKey: 'test-key', nowMs: nowMs + 1000, fetchImpl: rateLimitedFetch }
  );
  assert.equal(second, null);
  assert.equal(fetchCalls, 1, 'Circuit breaker must block subsequent calls without retrying');
});

test('missing API key silently bypasses Google Routes without touching quota or network', async () => {
  resetGoogleRoutesQuotaForTests({ persistPath: null });
  const nowMs = Date.parse('2026-12-08T19:30:00Z');
  let fetchCalls = 0;

  const result = await fetchGoogleTransitBusItinerary(
    { lat: 18.53, lng: 73.84 },
    { lat: 18.52, lng: 73.83 },
    {
      apiKey: '',
      nowMs,
      fetchImpl: async () => {
        fetchCalls += 1;
        return createMockGoogleTransitResponse();
      },
    }
  );

  assert.equal(result, null);
  assert.equal(fetchCalls, 0);
  assert.equal(getGoogleRoutesQuotaStatus(nowMs).usedToday, 0);
});

test('in-flight coalescing prevents duplicate quota burn on simultaneous identical requests', async () => {
  resetGoogleRoutesQuotaForTests({ persistPath: null });
  const nowMs = Date.parse('2026-12-08T20:00:00Z');
  let fetchCalls = 0;

  const slowFetch: typeof fetch = async () => {
    fetchCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 25));
    return createMockGoogleTransitResponse();
  };

  const [a, b] = await Promise.all([
    fetchGoogleTransitBusItinerary(
      { lat: 18.5308, lng: 73.8475 },
      { lat: 18.5229, lng: 73.8396 },
      { apiKey: 'test-key', nowMs, fetchImpl: slowFetch }
    ),
    fetchGoogleTransitBusItinerary(
      { lat: 18.5308, lng: 73.8475 },
      { lat: 18.5229, lng: 73.8396 },
      { apiKey: 'test-key', nowMs, fetchImpl: slowFetch }
    ),
  ]);

  assert.ok(a && b);
  assert.equal(fetchCalls, 1);
  assert.equal(getGoogleRoutesQuotaStatus(nowMs).usedToday, 1);
});

test('atomic disk persistence preserves daily quota across in-memory restarts', () => {
  const tempFile = path.join(os.tmpdir(), `ghartak-quota-test-${process.pid}-${Date.now()}.json`);
  const nowMs = Date.parse('2026-12-08T21:00:00Z');

  try {
    resetGoogleRoutesQuotaForTests({ persistPath: tempFile });
    assert.equal(consumeGoogleRoutesTransitQuota(nowMs).allowed, true);
    assert.equal(consumeGoogleRoutesTransitQuota(nowMs).allowed, true);

    // Simulate process restart by resetting memory state while keeping same disk file
    resetGoogleRoutesQuotaForTests({ persistPath: tempFile, initialUsed: 0, pacificDate: '' });
    const restored = getGoogleRoutesQuotaStatus(nowMs);
    assert.equal(restored.pacificDate, '2026-12-08');
    assert.equal(restored.usedToday, 2);
    assert.equal(restored.remaining, 273);
  } finally {
    resetGoogleRoutesQuotaForTests({ persistPath: null });
    if (fs.existsSync(tempFile)) {
      fs.unlinkSync(tempFile);
    }
  }
});

test('evaluateHardTripForGoogleTransit & shouldAcceptGoogleTransitItinerary enforce hard-trip gate and walk reduction', () => {
  const easy = evaluateHardTripForGoogleTransit({
    skipMetro: false,
    directWalkKm: 6.2,
    metroTotalWalkKm: 0.85,
    metroDropWalkKm: 0.4,
    busItineraries: [{ walkToFirstStopKm: 0.25, walkFromLastStopKm: 0.35 }],
  });
  assert.equal(easy.isHardTrip, false);
  assert.equal(easy.reason, 'easy_local_route');

  const excessiveWalk = evaluateHardTripForGoogleTransit({
    skipMetro: false,
    directWalkKm: 8.5,
    metroTotalWalkKm: 1.65,
    metroDropWalkKm: 0.9,
    busItineraries: [{ walkToFirstStopKm: 0.8, walkFromLastStopKm: 0.85 }],
  });
  assert.equal(excessiveWalk.isHardTrip, true);
  assert.equal(excessiveWalk.reason, 'excessive_local_walk');

  const noViableDrop = evaluateHardTripForGoogleTransit({
    skipMetro: false,
    directWalkKm: 5.0,
    metroTotalWalkKm: 1.35,
    metroDropWalkKm: 1.3,
    busItineraries: [{ walkToFirstStopKm: 0.15, walkFromLastStopKm: 1.25 }],
  });
  assert.equal(noViableDrop.isHardTrip, true);
  assert.equal(noViableDrop.reason, 'no_viable_local_transit');

  // Must strictly reject Google Transit if it fails to save walking
  assert.equal(
    shouldAcceptGoogleTransitItinerary({ googleTotalWalkKm: 1.6, localBestTotalWalkKm: 1.4 }),
    false
  );
  assert.equal(
    shouldAcceptGoogleTransitItinerary({ googleTotalWalkKm: 0.7, localBestTotalWalkKm: 1.6 }),
    true
  );
});

test('easy local trip (Karve Nagar -> Fergusson College) skips Google Transit completely (0 API calls) and avoids fake Switch Bus wait', async () => {
  resetGoogleRoutesQuotaForTests({ persistPath: null });
  const nowMs = Date.parse('2026-12-08T09:00:00Z');
  let fetchCalls = 0;

  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Fergusson College',
    destinationCoords: { lat: 18.5229, lng: 73.8414 },
    userCoords: { lat: 18.4904, lng: 73.8115 },
    currentTimeIST: new Date(nowMs),
    googleTransitOptions: {
      apiKey: 'test-key-must-not-be-called',
      nowMs,
      fetchImpl: async () => {
        fetchCalls += 1;
        return createMockGoogleTransitResponse();
      },
    },
  });

  assert.equal(plan.status, 'ok');
  assert.equal(fetchCalls, 0, 'Easy trip must make 0 Google Transit calls');
  assert.equal(getGoogleRoutesQuotaStatus(nowMs).usedToday, 0);

  const switchRoutes = plan.directBusOption?.transferItineraries ?? [];
  assert.ok(switchRoutes.length >= 1);
  // Without live GPS feed, Switch Bus wait must be undefined (honest Not available), never a hardcoded 6
  assert.equal(switchRoutes[0].transferWaitMin, undefined);
});

test('hard trip calls Google Transit once and hides result if Google walk exceeds local walk', async () => {
  resetGoogleRoutesQuotaForTests({ persistPath: null });
  const nowMs = Date.parse('2026-12-08T09:00:00Z');
  let fetchCalls = 0;

  // Sus-Pashan interior pocket -> Fergusson College has higher local walking -> triggers hard-trip gate
  // Mock Google Transit returns 1.8km+ walking (worse than local) -> must be rejected from output
  const worseWalkGoogleResponse = () =>
    new Response(
      JSON.stringify({
        routes: [
          {
            distanceMeters: 9000,
            duration: '2400s',
            legs: [
              {
                steps: [
                  { distanceMeters: 1600 },
                  {
                    distanceMeters: 6200,
                    transitDetails: {
                      stopDetails: {
                        departureStop: {
                          name: 'Pashan Gate',
                          location: { latLng: { latitude: 18.545, longitude: 73.76 } },
                        },
                        arrivalStop: {
                          name: 'Deccan Corner',
                          location: { latLng: { latitude: 18.52, longitude: 73.84 } },
                        },
                      },
                      transitLine: { name: 'PMPML 99', nameShort: '99', vehicle: { type: 'BUS' } },
                      stopCount: 8,
                    },
                  },
                  { distanceMeters: 1200 },
                ],
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const plan = await planDoorToDoorTrip({
    destinationQuery: 'Fergusson College',
    destinationCoords: { lat: 18.5229, lng: 73.8414 },
    userCoords: { lat: 18.5455, lng: 73.752 },
    currentTimeIST: new Date(nowMs),
    googleTransitOptions: {
      apiKey: 'test-key-hard-trip',
      nowMs,
      fetchImpl: async () => {
        fetchCalls += 1;
        return worseWalkGoogleResponse();
      },
    },
  });

  assert.equal(plan.status, 'ok');
  assert.equal(fetchCalls, 1, 'Hard trip should trigger at most 1 Google Transit check');
  const hasGoogle = (plan.directBusOption?.itineraries ?? []).some(
    (it) => it.source === 'google_transit'
  );
  assert.equal(hasGoogle, false, 'Longer-walk Google Transit result must NOT be displayed');
});

test('Layer 3 per-client metadata rate limit enforces 45s same-pair cooldown and max 5 calls/hour with zero cached route content', async () => {
  resetGoogleRoutesQuotaForTests({ persistPath: null });
  const baseMs = Date.parse('2026-12-08T10:00:00Z');
  let fetchCalls = 0;

  const mockFetch: typeof fetch = async () => {
    fetchCalls += 1;
    return createMockGoogleTransitResponse();
  };

  // Call 1 succeeds
  const first = await fetchGoogleTransitBusItinerary(
    { lat: 18.4695, lng: 73.889 },
    { lat: 18.5679, lng: 73.9143 },
    { apiKey: 'test-client-limit', clientKey: 'client-A', nowMs: baseMs, fetchImpl: mockFetch }
  );
  assert.ok(first);
  assert.equal(fetchCalls, 1);

  // Repeat of identical origin+dest within 45s is blocked (0 extra API calls)
  const cooldownBlocked = await fetchGoogleTransitBusItinerary(
    { lat: 18.4695, lng: 73.889 },
    { lat: 18.5679, lng: 73.9143 },
    { apiKey: 'test-client-limit', clientKey: 'client-A', nowMs: baseMs + 10_000, fetchImpl: mockFetch }
  );
  assert.equal(cooldownBlocked, null);
  assert.equal(fetchCalls, 1);

  // 4 more distinct trips within same hour succeed (total 5/hour)
  for (let i = 1; i <= 4; i += 1) {
    const res = await fetchGoogleTransitBusItinerary(
      { lat: 18.47 + i * 0.01, lng: 73.88 },
      { lat: 18.56 + i * 0.01, lng: 73.91 },
      { apiKey: 'test-client-limit', clientKey: 'client-A', nowMs: baseMs + i * 60_000, fetchImpl: mockFetch }
    );
    assert.ok(res);
  }
  assert.equal(fetchCalls, 5);

  // 6th call within same rolling hour is blocked
  const hourlyBlocked = await fetchGoogleTransitBusItinerary(
    { lat: 18.52, lng: 73.81 },
    { lat: 18.59, lng: 73.93 },
    { apiKey: 'test-client-limit', clientKey: 'client-A', nowMs: baseMs + 300_000, fetchImpl: mockFetch }
  );
  assert.equal(hourlyBlocked, null);
  assert.equal(fetchCalls, 5);
});

