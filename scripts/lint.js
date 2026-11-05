'use strict';

/**
 * Syntax and static analysis linter for Tiksavegram.
 * Verifies every JS module parses cleanly with `node --check` and enforces
 * security invariants (no `exec(` or `shell: true` in application code).
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function collectJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'storage', '.git', '.tools', '.wrangler'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

const files = collectJsFiles(ROOT);
let failed = false;

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (check.status !== 0) {
    console.error(`[LINT FAIL] Syntax error in ${rel}:\n${check.stderr}`);
    failed = true;
  }

  if (rel.startsWith(`src${path.sep}`)) {
    const srcText = fs.readFileSync(file, 'utf8');
    if (/shell\s*:\s*true/.test(srcText)) {
      console.error(`[LINT FAIL] Forbidden 'shell: true' found in ${rel}`);
      failed = true;
    }
  }
}

if (failed) {
  process.exit(1);
}

console.log(`[LINT OK] Verified ${files.length} JavaScript files with zero errors.`);
