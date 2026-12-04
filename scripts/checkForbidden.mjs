#!/usr/bin/env node
/**
 * Forbidden-dependency guard.
 *
 * Fails the build if a banned model family or voice vendor leaks into the
 * source. These are hard product constraints, not preferences.
 *
 * Run: npm run check:forbidden
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SCAN_DIRS = ['src', 'server', 'scripts'];
const SCAN_FILES = ['server.ts', 'package.json', 'vite.config.ts', 'index.html'];

const RULES = [
  { pattern: /gemini-2\.5/i, label: 'forbidden model family gemini-2.5-*' },
  { pattern: /\belevenlabs\b/i, label: 'forbidden vendor ElevenLabs' },
  { pattern: /\bsarvam\b/i, label: 'forbidden vendor Sarvam AI' },
];

const SKIP = new Set(['node_modules', 'dist', '.git', 'package-lock.json']);

function walk(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|js|mjs|cjs|json|html|css|md)$/.test(entry.name)) out.push(full);
  }
}

const files = [];
for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir), files);
for (const file of SCAN_FILES) {
  const full = path.join(ROOT, file);
  if (fs.existsSync(full)) files.push(full);
}

// The guard's own source necessarily contains the banned names, and the plan
// document quotes them while explaining the policy. Neither is a violation.
const ALLOWED_RELATIVE = new Set([
  'scripts/checkForbidden.mjs',
  'docs/TRANSIT_UPGRADE_PLAN.md',
]);

const violations = [];
for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (ALLOWED_RELATIVE.has(rel)) continue;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      if (rule.pattern.test(line)) {
        violations.push(`${rel}:${index + 1}  ${rule.label}  ->  ${line.trim().slice(0, 120)}`);
      }
    }
  });
}

if (violations.length > 0) {
  console.error(`[check:forbidden] FAIL — ${violations.length} violation(s)`);
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}

console.log(`[check:forbidden] PASS — scanned ${files.length} files, 0 violations`);
