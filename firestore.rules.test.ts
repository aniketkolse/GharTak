import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf-8');

test('firestore.rules includes default-deny global safety net and rules_version 2', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('firestore.rules enforces Dirty Dozen protections (hasOnly, email_verified, size caps, immutable authorId, server time)', () => {
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.authorId == request\.auth\.uid/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(\['confirmations', 'updatedAt'\]\)/);
  assert.match(rulesText, /data\.summary\.size\(\) <= 280/);
  assert.match(rulesText, /'CROWDED'/);
  assert.match(rulesText, /'SIGN_UNCLEAR'/);
  assert.match(rulesText, /match \/replies\/\{replyId\}/);
  assert.match(rulesText, /match \/verified_stations\/\{stationId\}/);
  assert.match(rulesText, /match \/users\/\{userId\}\/saved_routes\/\{routeId\}/);
  assert.match(rulesText, /match \/weekly_aggregates\/\{weekId\}/);
  assert.match(rulesText, /match \/official_allowlist\/\{emailKey\}/);
  assert.match(rulesText, /match \/push_subscriptions\/\{subId\}/);
});
