#!/usr/bin/env bash
# FocusStake — build the Vite bundle, then serve the frontend folder.
set -e
cd "$(dirname "$0")/frontend"

if [ ! -d node_modules ]; then
  echo "[run-local] Installing front-end dependencies (first run)…"
  npm install
fi

echo "[run-local] Building the Vite bundle…"
npm run build

echo "[run-local] Serving frontend/ on http://localhost:3000"
python3 -m http.server 3000
