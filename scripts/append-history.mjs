#!/usr/bin/env node
/* Append one real observation line to data/history.jsonl from the current
   snapshot. Append-only; no backfill; skips if observed_at already last.
   Usage: node scripts/append-history.mjs [--dry-run] */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../lib/scoring.js');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tax = JSON.parse(fs.readFileSync(path.join(root, 'data/taxonomy.json'), 'utf8'));
const snap = JSON.parse(fs.readFileSync(path.join(root, 'data/snapshot.json'), 'utf8'));
const histPath = path.join(root, 'data/history.jsonl');
const priorLines = fs.existsSync(histPath)
  ? fs.readFileSync(histPath, 'utf8').split('\n').filter(Boolean) : [];
const prior = {};
for (const line of priorLines) {
  try { const h = JSON.parse(line);
    for (const [slug, v] of Object.entries(h.narratives || {}))
      if (v.score != null) (prior[slug] ||= []).push(v.score);
  } catch {}
}
const freshnessHours = Math.max(0, (Date.now() - new Date(snap.captured_at)) / 3600000);
const scored = S.scoreAllV2(tax.narratives, snap.assets, { history: prior, freshnessHours });
const entry = {
  observed_at: snap.captured_at, methodology_version: 'nr-v2',
  source: snap.source,
  narratives: Object.fromEntries(scored.map(s => [s.slug, {
    score: s.score == null ? null : +s.score.toFixed(4),
    classification: s.classification, confidence: s.confidence,
    coverage: +s.coverage.toFixed(1),
    factors: Object.fromEntries(Object.entries(s.factors)
      .map(([k, v]) => [k, v == null ? null : +v.toFixed(4)])),
  }])),
};
const line = JSON.stringify(entry);
if (process.argv.includes('--dry-run')) { console.log(line); process.exit(0); }
const last = priorLines.length ? JSON.parse(priorLines[priorLines.length - 1]) : null;
if (last && last.observed_at === entry.observed_at) {
  console.log('history: already recorded', entry.observed_at); process.exit(0);
}
fs.appendFileSync(histPath, line + '\n');
console.log('history: appended', entry.observed_at, 'total', priorLines.length + 1);
