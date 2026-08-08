/**
 * FocusStake — src/client.js
 * =============================================================================
 * Midnight Network SDK integration layer.
 *
 * This file provides clean, beginner-friendly wrappers around the Midnight
 * SDK.  Every function is currently a STUB that simulates success so the
 * front-end demo runs without a real wallet.
 *
 * WHEN YOU ARE READY TO INTEGRATE THE REAL SDK:
 *   1. Install the Midnight packages (see TODO comments below).
 *   2. Replace the stub implementations with real SDK calls.
 *   3. The function signatures stay the same — app.js does not need to change.
 *
 * MIDNIGHT LOCAL STACK (running in Docker):
 *   Midnight Node  : http://localhost:9944  (WebSocket RPC)
 *   Indexer        : http://localhost:8088  (GraphQL)
 *   Proof Server   : http://localhost:6300  (HTTP REST)
 *
 * REFERENCE DOCS:
 *   https://docs.midnight.network/develop/tutorial/
 * =============================================================================
 */

'use strict';

// ─── SDK Imports (commented out until you install the packages) ───────────────
//
// TODO: Run the following to install Midnight SDK packages:
//   npm install @midnight-ntwrk/midnight-js-contracts \
//               @midnight-ntwrk/midnight-js-network-id \
//               @midnight-ntwrk/midnight-js-types \
//               @midnight-ntwrk/lace-wallet-provider
//
// Then uncomment these imports:
//
// import { createMidnightLaceProvider }
//   from '@midnight-ntwrk/lace-wallet-provider';
// import { MidnightProvider }
//   from '@midnight-ntwrk/midnight-js-types';
// import { deployContract, findDeployedContract }
//   from '@midnight-ntwrk/midnight-js-contracts';
//
// ---------------------------------------------------------------------------

// ─── Configuration ───────────────────────────────────────────────────────────

/** Midnight local development endpoints (matching docker-compose.yml). */
const MIDNIGHT_CONFIG = {
  nodeUrl:        'ws://localhost:9944',    // Midnight node WebSocket
  indexerUrl:     'http://localhost:8088',  // Indexer GraphQL endpoint
  proofServerUrl: 'http://localhost:6300',  // Proof server REST endpoint
  networkId:      'undeployed',             // local dev network identifier
};

/**
 * Contract deployment address — populated after deploy() or loaded from
 * local storage for persistence across page reloads.
 * @type {string|null}
 */
let contractAddress = localStorage.getItem('focusstake_contract_address') || null;

/**
 * Connected wallet provider instance.
 * @type {object|null}
 */
let walletProvider = null;

// ─── Wallet ──────────────────────────────────────────────────────────────────

/**
 * Connects to the user's Midnight Lace wallet.
 *
 * @returns {Promise<{ address: string, publicKey: string }>}
 *   The connected wallet's display address and coin public key.
 *
 * TODO: Replace stub with real SDK call:
 * ```js
 * const laceProvider = await createMidnightLaceProvider(window.midnight);
 * walletProvider = laceProvider;
 * const state = await laceProvider.state();
 * return { address: state.address, publicKey: state.coinPublicKey };
 * ```
 */
async function connectWallet() {
  console.log('[client] connectWallet() called');

  // STUB: simulate a 1.2 s wallet handshake
  await delay(1200);

  // STUB: return a fake wallet address
  const fakeAddress = 'mnx1' + randomHex(4) + '…' + randomHex(4);
  console.log('[client] STUB wallet connected:', fakeAddress);
  return { address: fakeAddress, publicKey: '0x' + randomHex(32) };
}

/**
 * Disconnects the active wallet provider.
 *
 * TODO: Replace stub with real SDK call:
 * ```js
 * await walletProvider?.disconnect();
 * walletProvider = null;
 * ```
 */
async function disconnectWallet() {
  console.log('[client] disconnectWallet() called');

  // STUB
  walletProvider = null;
  await delay(300);
}

// ─── Contract Deployment ─────────────────────────────────────────────────────

/**
 * Deploys the FocusStake staking contract to the local Midnight network.
 *
 * @param {number} initialRateBps  - Initial annual reward rate in basis points.
 *                                   e.g. 500 = 5.00%
 * @returns {Promise<string>}        The deployed contract address.
 *
 * TODO: Replace stub with real SDK call:
 * ```js
 * const providers = buildMidnightProviders(MIDNIGHT_CONFIG, walletProvider);
 * const contract  = await deployContract(providers, 'staking', { initialRateBps });
 * contractAddress = contract.deployTxData.public.contractAddress;
 * localStorage.setItem('focusstake_contract_address', contractAddress);
 * return contractAddress;
 * ```
 */
async function deployContract(initialRateBps = 500) {
  console.log('[client] deployContract() called, rateBps =', initialRateBps);

  // STUB: simulate proof + tx time
  await delay(2000);

  contractAddress = '0x' + randomHex(32);
  localStorage.setItem('focusstake_contract_address', contractAddress);

  console.log('[client] STUB contract deployed at:', contractAddress);
  return contractAddress;
}

// ─── Circuit Wrappers ─────────────────────────────────────────────────────────

/**
 * Calls the `stake` circuit on the FocusStake contract.
 *
 * Locks `principal` NIGHT tokens for `durationSeconds` seconds.
 * Ownership is bound to the private `stakeSecret` via a ZK commitment.
 *
 * @param {object} params
 * @param {number}  params.positionId        - Unique position identifier.
 * @param {bigint}  params.principal         - Amount to stake in NIGHT (as BigInt).
 * @param {number}  params.durationSeconds   - Lock duration in seconds.
 * @param {string}  params.stakeSecret       - 0x-prefixed 32-byte hex secret.
 *
 * @returns {Promise<{ txHash: string, newTotalStaked: bigint }>}
 *
 * TODO: Replace stub with real SDK call:
 * ```js
 * const providers  = buildMidnightProviders(MIDNIGHT_CONFIG, walletProvider);
 * const contract   = await findDeployedContract(providers, contractAddress, 'staking');
 * const now        = BigInt(Math.floor(Date.now() / 1000));
 * const result     = await contract.callTx.stake(
 *   BigInt(params.positionId),
 *   params.principal,
 *   BigInt(params.durationSeconds),
 *   now,
 * );
 * return {
 *   txHash: result.txHash,
 *   newTotalStaked: result.public.totalStaked,
 * };
 * ```
 */
async function stake({ positionId, principal, durationSeconds, stakeSecret }) {
  console.log('[client] stake() called', { positionId, principal, durationSeconds });

  // STUB: simulate proof generation + tx
  await delay(2500);

  const fakeTxHash = '0x' + randomHex(32);
  console.log('[client] STUB stake tx:', fakeTxHash);

  return { txHash: fakeTxHash, newTotalStaked: BigInt(principal) };
}

/**
 * Calls the `withdraw` circuit on the FocusStake contract.
 *
 * Proves ownership in zero knowledge using the private stakeSecret,
 * then withdraws principal + computed reward.
 *
 * @param {object} params
 * @param {number}  params.positionId        - Position to withdraw.
 * @param {bigint}  params.principal         - Staked principal (must match commitment).
 * @param {string}  params.stakeSecret       - 0x-prefixed 32-byte hex secret.
 *
 * @returns {Promise<{ txHash: string, payout: bigint, newTotalStaked: bigint }>}
 *
 * TODO: Replace stub with real SDK call:
 * ```js
 * // Compute reward quotient + remainder (no division in Compact)
 * const now      = BigInt(Math.floor(Date.now() / 1000));
 * const rateBps  = await contract.query.rewardRateBps();
 * const pos      = await contract.query.positions(positionKey);
 * const elapsed  = now - pos.startTime;
 * const divisor  = 315360000000n;
 * const dividend = params.principal * rateBps * elapsed;
 * const quotient = dividend / divisor;
 * const remainder = dividend % divisor;
 *
 * const result = await contract.callTx.withdraw(
 *   BigInt(params.positionId),
 *   params.principal,
 *   now,
 *   quotient,
 *   remainder,
 * );
 * return {
 *   txHash: result.txHash,
 *   payout: params.principal + quotient,
 *   newTotalStaked: result.public.totalStaked,
 * };
 * ```
 */
async function withdraw({ positionId, principal, stakeSecret }) {
  console.log('[client] withdraw() called', { positionId, principal });

  // STUB: simulate ZK proof + tx
  await delay(3000);

  const fakeReward  = principal / 20n;   // ~ 5% for demo
  const fakePayout  = principal + fakeReward;
  const fakeTxHash  = '0x' + randomHex(32);

  console.log('[client] STUB withdraw tx:', fakeTxHash, 'payout:', fakePayout);

  return { txHash: fakeTxHash, payout: fakePayout, newTotalStaked: 0n };
}

/**
 * Calls the `fundRewards` circuit — owner only.
 *
 * Tops up the contract's reward reserve so it can pay future withdrawals.
 *
 * @param {bigint} amount - NIGHT to add to the reserve.
 * @returns {Promise<{ txHash: string, newTotalStaked: bigint }>}
 *
 * TODO: Replace stub with real SDK call:
 * ```js
 * const result = await contract.callTx.fundRewards(amount);
 * return { txHash: result.txHash, newTotalStaked: result.public.totalStaked };
 * ```
 */
async function fundRewards(amount) {
  console.log('[client] fundRewards() called, amount =', amount);

  // STUB
  await delay(1500);

  const fakeTxHash = '0x' + randomHex(32);
  console.log('[client] STUB fundRewards tx:', fakeTxHash);

  return { txHash: fakeTxHash, newTotalStaked: amount };
}

/**
 * Calls the `setRewardRate` circuit — owner only.
 *
 * Updates the annual reward rate in basis points.
 *
 * @param {number} newRateBps - New rate, e.g. 700 = 7.00%
 * @returns {Promise<{ txHash: string }>}
 *
 * TODO: Replace stub with real SDK call:
 * ```js
 * const result = await contract.callTx.setRewardRate(newRateBps);
 * return { txHash: result.txHash };
 * ```
 */
async function setRewardRate(newRateBps) {
  console.log('[client] setRewardRate() called, newRateBps =', newRateBps);

  // STUB
  await delay(1200);

  const fakeTxHash = '0x' + randomHex(32);
  console.log('[client] STUB setRewardRate tx:', fakeTxHash);

  return { txHash: fakeTxHash };
}

// ─── Read helpers ─────────────────────────────────────────────────────────────

/**
 * Reads the current public ledger state from the indexer.
 *
 * @returns {Promise<{ totalStaked: bigint, rewardRateBps: number }>}
 *
 * TODO: Replace stub with a real GraphQL query to the indexer:
 * ```js
 * const query = `
 *   query {
 *     contractState(address: "${contractAddress}") {
 *       totalStaked
 *       rewardRateBps
 *     }
 *   }
 * `;
 * const res = await fetch(MIDNIGHT_CONFIG.indexerUrl, {
 *   method: 'POST',
 *   headers: { 'Content-Type': 'application/json' },
 *   body: JSON.stringify({ query }),
 * });
 * const { data } = await res.json();
 * return {
 *   totalStaked:  BigInt(data.contractState.totalStaked),
 *   rewardRateBps: Number(data.contractState.rewardRateBps),
 * };
 * ```
 */
async function queryContractState() {
  console.log('[client] queryContractState() called');

  // STUB
  await delay(300);
  return { totalStaked: 0n, rewardRateBps: 500 };
}

// ─── Private helpers ──────────────────────────────────────────────────────────

/**
 * Async delay.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Returns a random lowercase hex string of `byteCount` bytes.
 * @param {number} byteCount
 * @returns {string}
 */
function randomHex(byteCount) {
  const arr = new Uint8Array(byteCount);
  // In Node.js use crypto.getRandomValues; in browser also works
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    // Fallback for older environments
    for (let i = 0; i < byteCount; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ─── Exports ──────────────────────────────────────────────────────────────────
// CommonJS export so this file can be require()'d from tests or a Node script.
// The front-end (app.js) imports these via the window.MidnightClient namespace
// when loaded as a plain <script> tag.

const MidnightClient = {
  config:            MIDNIGHT_CONFIG,
  connectWallet,
  disconnectWallet,
  deployContract,
  stake,
  withdraw,
  fundRewards,
  setRewardRate,
  queryContractState,
};

// Browser global (for use from app.js without a bundler)
if (typeof window !== 'undefined') {
  window.MidnightClient = MidnightClient;
}

// Node.js / CommonJS export (for tests)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = MidnightClient;
}
