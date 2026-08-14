# Frontend Deployment

The frontend folder is self-contained after a build — it includes the bundled
app (`dist/`), the proof artifacts (`managed/`), `config.js`, and `index.html`.

1. Build the bundle first:
   ```bash
   cd frontend
   npm install
   npm run build
   ```
   This produces `frontend/dist/app.js` (plus WASM assets) and copies the
   `.prover` / `.verifier` / `.bzkir` files into `frontend/managed/`.

2. Open Netlify.
3. Drag the frontend folder.
4. Copy the generated URL.
5. Add the URL to README.md.

> Note: `index.html` loads the bundle from `./dist/app.js` and reads runtime
> configuration from `config.js` — both are served from the same origin, so
> the proof artifacts resolve under `<origin>/managed`.
