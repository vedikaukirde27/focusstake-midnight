/**
 * FocusStake — frontend/config.js
 * =============================================================================
 * Runtime configuration for the FocusStake front-end.
 *
 * Loaded as a plain <script> BEFORE the Vite bundle so the bundled app can
 * read these values without baking environment-specific secrets into dist/.
 *
 * The zkConfigBaseURL points at the copied proof artifacts
 * (managed/keys + managed/zkir) served from the same origin as the front-end.
 * =============================================================================
 */
window.FOCUSSTAKE_CONFIG = {
  // Deployed FocusStake contract on Midnight Preprod.
  contractAddress: 'd4e314e2dac3ddd4600c752858739a0ba7ff4f9224e84c2e31f78906fe87a464',
  networkId: 'preprod',
  // Base URL for .prover / .verifier / .bzkir files (must end without slash).
  zkConfigBaseURL: location.origin + '/managed',
  // Optional overrides from the page URL (?proverServerUri=...)
  proverServerUri: new URLSearchParams(location.search).get('proverServerUri') || 'https://api-preprod.1am.xyz',
};
