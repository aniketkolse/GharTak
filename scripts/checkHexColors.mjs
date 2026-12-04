#!/usr/bin/env node
/**
 * Raw-hex guard for the frontend.
 *
 * Every colour must come from a semantic CSS custom property declared in
 * src/styles/tokens.css. Raw hex in JSX/TSX is a theme-drift bug.
 *
 * Allowed: src/styles/tokens.css, src/index.css (the token definitions).
 * Run: npm run check:hex
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');

const HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const ALLOWED_FILES = new Set(['tokens.css', 'index.css']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'assets']);

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(full);
  }
}

const files = [];
walk(SRC, files);

const violations = [];
for (const file of files) {
  if (ALLOWED_FILES.has(path.basename(file))) continue;
  const rel = path.relative(ROOT, file);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    // Ignore comments that document a colour, and anchor hrefs (#section).
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (/href=["']#/.test(line)) return;
    const matches = line.match(HEX);
    if (matches) {
      violations.push(`${rel}:${index + 1}  ${matches.join(', ')}  ->  ${line.trim().slice(0, 120)}`);
    }
  });
}

if (violations.length > 0) {
  console.error(`[check:hex] FAIL — ${violations.length} raw hex colour(s) in TSX/TS`);
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}

console.log(`[check:hex] PASS — scanned ${files.length} files, 0 raw hex colours`);
