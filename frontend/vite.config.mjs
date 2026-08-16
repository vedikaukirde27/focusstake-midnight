/**
 * FocusStake — frontend/vite.config.mjs
 * =============================================================================
 * Vite configuration modelled on the Midnight bootcamp "edda" template.
 *
 * The Midnight SDK pulls in Node built-ins (e.g. `assert` via @subsquid/scale-codec)
 * and WASM runtimes, so we need:
 *   • vite-plugin-node-polyfills  — Buffer / process / node built-in polyfills
 *   • vite-plugin-wasm            — ESM WASM support for the ledger runtimes
 *   • @originjs/vite-plugin-commonjs — CommonJS packages inside the SDK graph
 *
 * Build output: dist/app.js + wasm assets; proof artifacts are copied into
 * frontend/managed/ by scripts/copy-managed.mjs before bundling.
 * =============================================================================
 */
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import wasm from 'vite-plugin-wasm';
import { viteCommonjs } from '@originjs/vite-plugin-commonjs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  define: {
    // The SDK references process.env / process at runtime; provide a shim.
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'process.env': {},
    global: 'globalThis',
  },
  plugins: [
    nodePolyfills({
      // Polyfill the full node built-in set (Buffer, process, assert, ...)
      // rather than a trimmed include list — the SDK dependency graph needs more
      // than just buffer + process.
      globals: { Buffer: true, process: true },
    }),
    wasm(),
    viteCommonjs(),
    {
      // index.html loads the bundle from ./dist/app.js, so the baked-in Midnight
      // WASM asset URLs (`/assets/<hash>.wasm` for base '/') must point at the
      // actual location `/dist/assets/<hash>.wasm`. Vite dev serves `/dist/`
      // statically and Netlify (frontend folder as site root) serves it too.
      name: 'rewrite-wasm-asset-urls',
      generateBundle(_options, bundle) {
        const wasmAssets = Object.values(bundle)
          .filter((f) => f.type === 'asset' && f.fileName.endsWith('.wasm'))
          .map((f) => f.fileName.split('/').pop());
        if (!wasmAssets.length) return;
        for (const file of Object.values(bundle)) {
          if (file.type !== 'chunk') continue;
          for (const name of wasmAssets) {
            // The hashed filename is unique, so a plain substring replace is
            // safe regardless of how the bundler quotes the URL.
            file.code = file.code
              .split(`/assets/${name}`)
              .join(`/dist/assets/${name}`);
          }
        }
      },
    },
  ],
  build: {
    target: 'esnext',
    outDir: 'dist',
    emptyOutDir: true,
    commonjsOptions: { transformMixedEsModules: true },
    rollupOptions: {
      input: fileURLToPath(new URL('./app.js', import.meta.url)),
      output: {
        entryFileNames: 'app.js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        chunkFileNames: 'assets/[name]-[hash].js',
      },
    },
  },
  optimizeDeps: {
    // Keep the SDK's WASM/commonjs dependencies out of the dev-server optimizer
    // so `vite dev` behaves like the production build.
    exclude: [
      '@midnight-ntwrk/compact-runtime',
      '@midnight-ntwrk/ledger-v8',
    ],
  },
});
