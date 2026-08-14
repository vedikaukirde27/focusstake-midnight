#!/usr/bin/env node
/**
 * FocusStake — frontend/scripts/link-root-node-modules.mjs
 * =============================================================================
 * Creates a `node_modules` symlink at the repo root pointing at this
 * package's `node_modules`.
 *
 * Why: the Vite bundle imports files that live OUTSIDE the frontend/ root
 * (src/client.js and contracts/managed/.../index.js). Node's module
 * resolution walks up from those files, so they only find the SDK packages
 * if a `node_modules` exists at the repo root. This symlink makes a single
 * physical copy of the SDK resolvable from anywhere in the repo — avoiding
 * duplicate copies (different WASM/type identities) of compact-runtime.
 *
 * On Windows a directory junction is used (no admin privileges needed).
 * =============================================================================
 */
import { existsSync, lstatSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(here, '..');
const repoRoot = join(frontendRoot, '..');
const rootNodeModules = join(repoRoot, 'node_modules');
const ownNodeModules = join(frontendRoot, 'node_modules');

try {
  if (existsSync(rootNodeModules)) {
    if (lstatSync(rootNodeModules).isSymbolicLink()) {
      console.log('[link-root-node-modules] repo-root node_modules symlink already present.');
    } else {
      console.warn(
        '[link-root-node-modules] repo-root node_modules exists as a real directory; leaving it alone.',
      );
    }
    process.exit(0);
  }
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(ownNodeModules, rootNodeModules, type);
  console.log(`[link-root-node-modules] linked ${ownNodeModules} -> ${rootNodeModules}`);
} catch (err) {
  // Never break installs: Vite still works when everything is built inside
  // the frontend root; only imports from src/ and contracts/ need this link.
  console.warn('[link-root-node-modules] could not create repo-root link:', err.message);
}
