'use strict';

/**
 * Production build & readiness verification script.
 * Verifies:
 *  1. Frontend assets (index.html, styles.css, app.js) exist and are non-empty.
 *  2. SQLite schema migrations apply cleanly.
 *  3. Source adapters and toolchain detection initialize properly.
 */

const fs = require('node:fs');
const path = require('node:path');
const { detectToolchain } = require('../src/tooling');
const { sourceDetector } = require('../src/adapters');
const { getDb, closeDb } = require('../src/db');

const ROOT = path.resolve(__dirname, '..');

const requiredAssets = [
  'public/index.html',
  'public/styles.css',
  'public/app.js',
  'src/migrations/001_init.sql',
  '.env.example',
];

for (const rel of requiredAssets) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
    console.error(`[BUILD FAIL] Missing or empty required asset: ${rel}`);
    process.exit(1);
  }
}

const db = getDb();
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
  .all()
  .map(r => r.name);

for (const requiredTable of ['media_metadata', 'download_jobs', 'schema_migrations']) {
  if (!tables.includes(requiredTable)) {
    console.error(`[BUILD FAIL] Missing database table: ${requiredTable}`);
    process.exit(1);
  }
}
closeDb();

const sources = sourceDetector.listSupportedSources();
const tools = detectToolchain();

console.log(
  JSON.stringify(
    {
      build: 'ok',
      assetsVerified: requiredAssets.length,
      tablesVerified: tables,
      adaptersRegistered: sources.map(s => s.id),
      ffmpegReady: Boolean(tools.ffmpeg),
      ytDlpReady: Boolean(tools.ytDlp),
    },
    null,
    2
  )
);
