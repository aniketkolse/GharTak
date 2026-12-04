import test from 'node:test';
import assert from 'node:assert/strict';

// The deterministic fallback is the contract that must hold without an API key.
delete process.env.GEMINI_API_KEY;

const { answerTransitQuery } = await import('./transitAgent');

const base = { lang: 'en' as const, activeAlerts: [] };

test('deterministic agent answers a two-station route from the verified engine', async () => {
  const result = await answerTransitQuery({ ...base, query: 'Wakad Chowk to District Court' });
  assert.equal(result.source, 'deterministic');
  assert.ok(result.schedule, 'expected a schedule payload');
  assert.equal(result.schedule?.from.id, 'wakad-chowk');
  assert.equal(result.schedule?.to.id, 'district-court');
  assert.equal(result.schedule?.totalFareInr, 49);
  assert.ok(result.reply.includes('49'), `reply should quote ₹49, got: ${result.reply}`);
  assert.equal(result.usedTools[0].name, 'get_metro_schedule');
});

test('deterministic agent redirects a closed station and explains it', async () => {
  const result = await answerTransitQuery({ ...base, query: 'Baner Gaon to Maan' });
  assert.ok(result.schedule);
  assert.equal(result.schedule?.redirect.fromChanged, true);
  assert.equal(result.schedule?.from.id, 'aundh');
  assert.ok(result.reply.includes('Aundh'), `reply should name Aundh, got: ${result.reply}`);
});

test('deterministic agent resolves a PMPML bus number', async () => {
  const result = await answerTransitQuery({ ...base, query: 'where does bus MS-53 go?' });
  assert.ok(result.buses, 'expected a bus payload');
  assert.ok(result.buses?.matches.some((m) => m.routeNumber === 'MS-53'));
  assert.ok(result.reply.includes('MS-53'));
});

test('deterministic agent itemises a night auto fare', async () => {
  const result = await answerTransitQuery({
    ...base,
    query: 'auto fare to Wipro',
    fromStationId: 'wakad-chowk',
    timeIST: '01:30',
  });
  assert.ok(result.autoFare, 'expected an auto fare payload');
  assert.equal(result.autoFare?.isNightWindow, true);
  assert.ok(result.reply.includes(String(result.autoFare?.finalFareInr)));
});

test('deterministic agent returns a helpful prompt for an unrelated question', async () => {
  const result = await answerTransitQuery({ ...base, query: 'hello there' });
  assert.equal(result.schedule, null);
  assert.equal(result.buses, null);
  assert.equal(result.autoFare, null);
  assert.ok(result.reply.length > 10);
});

test('deterministic agent never invents an answer for an empty query', async () => {
  const result = await answerTransitQuery({ ...base, query: '   ' });
  assert.equal(result.fallbackReason, 'empty-query');
  assert.equal(result.usedTools.length, 0);
});
