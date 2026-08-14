#!/usr/bin/env node
/**
 * FocusStake — frontend/scripts/copy-managed.mjs
 * =============================================================================
 * Copies the compiled proof artifacts from the repo's managed/ directory into
 * frontend/managed/ so the front-end folder stays self-contained (which is what
 * makes the Netlify drag-and-drop deployment work).
 *
 * The Midnight `fetch-zk-config-provider` resolves files relative to the
 * configured base URL (default: <origin>/managed):
 *   {base}/keys/{id}.prover
 *   {base}/keys/{id}.verifier
 *   {base}/zkir/{id}.bzkir
 * =============================================================================
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(here, '..');
const managedSrc = join(frontendRoot, '..', 'managed');
const managedDst = join(frontendRoot, 'managed');

const subdirs = ['keys', 'zkir'];

for (const sub of subdirs) {
  const src = join(managedSrc, sub);
  const dst = join(managedDst, sub);
  if (!existsSync(src)) {
    console.warn(`[copy-managed] source missing, skipping: ${src}`);
    continue;
  }
  rmSync(dst, { recursive: true, force: true });
  mkdirSync(dst, { recursive: true });
  cpSync(src, dst, { recursive: true });
  console.log(`[copy-managed] ${src} -> ${dst}`);
}
