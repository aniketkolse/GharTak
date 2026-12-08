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
  fetchGoogleTransitBusItinerary,
  planDoorToDoorTrip,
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
