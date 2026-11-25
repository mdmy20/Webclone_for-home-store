'use strict';

/**
 * Cloudflare Workers & Production Asset Build Script
 *
 * Verifies that:
 *  1. Cloudflare Edge Worker entry point (cf-worker.mjs) is present and non-empty.
 *  2. Public frontend assets (index.html, styles.css, app.js) are present and ready for Cloudflare Assets.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

const requiredFiles = [
  'cf-worker.mjs',
  'src/cf-worker.mjs',
  'public/index.html',
  'public/styles.css',
  'public/css/watercolor-theme.css',
  'public/css/tiksavegram-brand.css',
  'public/app.js',
  'public/js/tiksavegram-brand.js',
  'public/assets/tiksavegram-icon.svg',
  'public/assets/tiksavegram-favicon.svg',
  'public/assets/tiksavegram-icon-192.png',
  'public/assets/tiksavegram-icon-512.png',
  'public/manifest.webmanifest',
  'public/js/ai-clip-studio/vault.js',
  'public/js/ai-clip-studio/project-store.js',
  'public/js/ai-clip-studio/subtitles.js',
  'public/js/ai-clip-studio/ai-engine.js',
  'public/js/ai-clip-studio/settings-ui.js',
  'public/js/ai-clip-studio/studio-ui.js',
  'public/js/studio-core.js',
  'public/js/video-studio.js',
  'public/js/audio-studio.js',
  'public/js/image-studio.js',
  'public/js/media-tools.js',
  'public/js/pdf-documents.js',
  'public/js/file-tools.js',
  'public/js/workspace.js',
  'public/js/router.js',
  'public/assets/tiksavegram-logo.webp',
  'public/assets/tiksavegram-logo.gif',
];

for (const rel of requiredFiles) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
    console.error(`[BUILD FAIL] Missing or empty required file: ${rel}`);
    process.exit(1);
  }
}

console.log('[BUILD OK] Cloudflare Worker bundle and static assets are verified and ready for deployment.');
process.exit(0);
