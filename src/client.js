/**
 * FocusStake — src/client.js
 * =============================================================================
 * Real Midnight Network SDK integration layer (Midnight Preprod).
 *
 * Thin, beginner-friendly wrappers around @midnight-ntwrk/midnight-js@4.x:
 *
 *   connectWallet / disconnectWallet / deployContract
 *   stake / withdraw / fundRewards / setRewardRate
 *   queryContractState / getStakeSecret / regenerateStakeSecret
 *   checkProofServerStatus
 *
 * This module is bundled into the front-end by Vite (frontend/vite.config.mjs)
 * and reads its configuration from window.FOCUSSTAKE_CONFIG (frontend/config.js).
 *
 * Privacy model:
 *   • The stake secret (private state) never leaves the browser.
 *   • Only persistentCommit(positionId, secret) appears on the public ledger.
 *   • Withdrawals prove ownership with a ZK proof — no wallet↔position link.
 * =============================================================================
 */

import { contracts, networkId } from '@midnight-ntwrk/midnight-js';
import { Transaction } from '@midnight-ntwrk/ledger-v8';
import {
  CompactTypeUnsignedInteger,
  fromHex,
  persistentCommit,
  toHex,
} from '@midnight-ntwrk/compact-runtime';
import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { CompiledContract } from '@midnight-ntwrk/compact-js';
import {
  Contract as FocusStakeContract,
  ledger as focusStakeLedger,
} from '../contracts/managed/staking/contract/index.js';

// ─── Configuration ───────────────────────────────────────────────────────────

const DEFAULT_CONFIG = {
  contractAddress: 'd4e314e2dac3ddd4600c752858739a0ba7ff4f9224e84c2e31f78906fe87a464',
  networkId: 'preprod',
  indexerUri: 'https://indexer.preprod.midnight.network/api/v4/graphql',
  indexerWsUri: 'wss://indexer-ws.preprod.midnight.network/api/v4/graphql',
  zkConfigBaseURL: 'http://localhost:3000/managed',
  proverServerUri: 'http://localhost:6300',
};

/** Reads runtime configuration, preferring window.FOCUSSTAKE_CONFIG. */
function readConfig() {
  if (typeof window !== 'undefined' && window.FOCUSSTAKE_CONFIG) {
    return { ...DEFAULT_CONFIG, ...window.FOCUSSTAKE_CONFIG };
  }
  return { ...DEFAULT_CONFIG };
}

// ─── Module state ────────────────────────────────────────────────────────────

let config = readConfig();
let connectedAPI = null;        // WalletConnectedAPI from the Lace extension
let configuration = null;       // wallet-provided { indexerUri, indexerWsUri, ... }
let providers = null;           // MidnightProviders bundle
let contract = null;            // found/deployed contract handle (callTx interface)
let currentSecret = null;       // active stake secret (hex, no 0x prefix)
let privateStateId = null;      // PS id scoped per wallet address
let publicDataProvider = null;  // lazily created indexer public data provider

// ─── Storage-backed private state provider ───────────────────────────────────

/** Simple key/value abstraction over localStorage (Map fallback outside browsers). */
function createStorage() {
  if (typeof localStorage !== 'undefined') {
    return {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: (key) => localStorage.removeItem(key),
      keys: () => Object.keys(localStorage),
    };
  }
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
    keys: () => [...map.keys()],
  };
}

const storage = createStorage();
const STORAGE_PREFIX = 'focusstake';

/**
 * localStorage-backed PrivateStateProvider implementing the full
 * @midnight-ntwrk/midnight-js-types interface. Private states are keyed by
 * contract address for namespace isolation; the stake secret is stored in
 * plain hex because compact-runtime's fromHex expects a bare hex string.
 */
class LocalStoragePrivateStateProvider {
  constructor() {
    this.contractAddress = null;
  }

  setContractAddress(address) {
    this.contractAddress = address;
  }

  #stateKey(privateStateId) {
    if (!this.contractAddress) {
      throw new Error('PrivateStateProvider.setContractAddress() must be called first.');
    }
    return `${STORAGE_PREFIX}.ps.${this.contractAddress}.${privateStateId}`;
  }

  #signingKeyKey(address) {
    return `${STORAGE_PREFIX}.sk.${address}`;
  }

  async get(privateStateId) {
    return storage.getItem(this.#stateKey(privateStateId));
  }

  async set(privateStateId, state) {
    storage.setItem(this.#stateKey(privateStateId), state);
  }

  async remove(privateStateId) {
    storage.removeItem(this.#stateKey(privateStateId));
  }

  async clear() {
    for (const key of storage.keys()) {
      if (key.startsWith(`${STORAGE_PREFIX}.ps.`)) storage.removeItem(key);
    }
  }

  async setSigningKey(address, signingKey) {
    storage.setItem(this.#signingKeyKey(address), signingKey);
  }

  async getSigningKey(address) {
    return storage.getItem(this.#signingKeyKey(address));
  }

  async removeSigningKey(address) {
    storage.removeItem(this.#signingKeyKey(address));
  }

  async clearSigningKeys() {
    for (const key of storage.keys()) {
      if (key.startsWith(`${STORAGE_PREFIX}.sk.`)) storage.removeItem(key);
    }
  }

  async exportPrivateStates() {
    throw new Error('Private state export is not supported in the FocusStake demo.');
  }

  async importPrivateStates() {
    throw new Error('Private state import is not supported in the FocusStake demo.');
  }

  async exportSigningKeys() {
    throw new Error('Signing key export is not supported in the FocusStake demo.');
  }

  async importSigningKeys() {
    throw new Error('Signing key import is not supported in the FocusStake demo.');
  }
}

const privateStateProvider = new LocalStoragePrivateStateProvider();

// ─── Compiled contract ───────────────────────────────────────────────────────

/**
 * The FocusStake contract with its single private witness wired up.
 *
 * The stake secret is the contract's private state (PS). The witness takes the
 * stored secret string and also exposes the 32 raw bytes the Compact circuits
 * expect from `persistentCommit`.
 */
function compiledContract() {
  return CompiledContract.make('focusstake', FocusStakeContract).pipe(
    CompiledContract.withWitnesses({
      stakeSecret: (context) => [context.privateState, fromHex(context.privateState)],
    }),
  );
}

/** Persistent commit input type for position IDs (Uint<64> = 8 bytes). */
const UINT64 = new CompactTypeUnsignedInteger(18446744073709551615n, 8);

/** Recomputes the on-chain position commitment key. */
function positionKey(positionId, secretHex) {
  return persistentCommit(UINT64, BigInt(positionId), fromHex(secretHex));
}

// ─── Small helpers ───────────────────────────────────────────────────────────

/** Strips a 0x prefix and validates a 32-byte hex stake secret. */
function normalizeSecret(secret) {
  let hex = String(secret).trim().toLowerCase();
  if (hex.startsWith('0x')) hex = hex.slice(2);
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    throw new Error('Stake secret must be a 32-byte hex value (64 hex characters).');
  }
  return hex;
}

/** Generates a fresh 32-byte stake secret as bare hex. */
function generateStakeSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Friendly guard used by every wallet-dependent operation. */
function ensureConnected() {
  if (!connectedAPI || !providers || !contract) {
    throw new Error('Connect your Midnight Lace wallet first.');
  }
}

/** Returns the public data provider, creating it lazily from the indexer. */
function getPublicDataProvider() {
  if (publicDataProvider) return publicDataProvider;
  publicDataProvider = indexerPublicDataProvider(
    configuration?.indexerUri ?? config.indexerUri,
    configuration?.indexerWsUri ?? config.indexerWsUri,
    typeof WebSocket !== 'undefined' ? WebSocket : undefined,
  );
  return publicDataProvider;
}

/** Latest finalized block timestamp in seconds (v4 indexer returns ms). */
async function getLatestBlockSeconds() {
  const indexerUri = configuration?.indexerUri ?? config.indexerUri;
  const res = await fetch(indexerUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: '{ block { height timestamp } }' }),
  });
  if (!res.ok) {
    throw new Error(`Indexer request failed with status ${res.status}.`);
  }
  const json = await res.json();
  const timestamp = json?.data?.block?.timestamp;
  if (typeof timestamp !== 'number') {
    throw new Error('Indexer returned no block timestamp — is the indexer reachable?');
  }
  return BigInt(Math.floor(timestamp / 1000));
}

/** Reads the current public ledger state (totalStaked, rate, positions). */
async function readLedger() {
  const { contractState } = await contracts.getPublicStates(
    getPublicDataProvider(),
    config.contractAddress,
  );
  return focusStakeLedger(contractState.data);
}

// ─── Wallet ──────────────────────────────────────────────────────────────────

/**
 * Connects the Midnight Lace wallet extension and joins the deployed contract.
 *
 * @returns {Promise<{ address: string, publicKey: string }>}
 */
async function connectWallet() {
  if (typeof window === 'undefined' || !window.midnight) {
    throw new Error(
      'Midnight Lace wallet extension not found. Install it, enable it for this site, then reload.',
    );
  }
  const initialAPI = window.midnight['1am'] || window.midnight.lace || window.midnight;
  if (typeof initialAPI?.connect !== 'function') {
    throw new Error(
      'Midnight Lace API not found on window.midnight. Please ensure the Midnight Lace wallet extension is installed and enabled.',
    );
  }
  connectedAPI = await initialAPI.connect(config.networkId);

  configuration = await connectedAPI.getConfiguration();

  const status = await connectedAPI.getConnectionStatus();
  if (
    status.status !== 'connected' ||
    String(status.networkId).toLowerCase() !== config.networkId.toLowerCase()
  ) {
    throw new Error(
      `Connected to network '${status.networkId}' but FocusStake requires '${config.networkId}' (Midnight Preprod).`,
    );
  }
  networkId.setNetworkId(config.networkId);

  const { shieldedAddress, shieldedCoinPublicKey, shieldedEncryptionPublicKey } =
    await connectedAPI.getShieldedAddresses();

  const zkConfigProvider = new FetchZkConfigProvider(config.zkConfigBaseURL);

  providers = {
    privateStateProvider,
    publicDataProvider: getPublicDataProvider(),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(config.proverServerUri, zkConfigProvider),
    walletProvider: {
      getCoinPublicKey: async () => shieldedCoinPublicKey,
      getEncryptionPublicKey: async () => shieldedEncryptionPublicKey,
      balanceTx: async (tx) => {
        const received = await connectedAPI.balanceUnsealedTransaction(toHex(tx.serialize()));
        return Transaction.deserialize('signature', 'proof', 'binding', fromHex(received.tx));
      },
    },
    midnightProvider: {
      submitTx: async (tx) => {
        await connectedAPI.submitTransaction(toHex(tx.serialize()));
        return tx.identifiers()[0];
      },
    },
  };

  // Ensure a stake secret exists for this wallet + contract and store it as PS.
  privateStateProvider.setContractAddress(config.contractAddress);
  privateStateId = `focusstake:stakeSecret:${shieldedAddress}`;
  const existing = await privateStateProvider.get(privateStateId);
  currentSecret = existing ?? generateStakeSecret();
  await privateStateProvider.set(privateStateId, currentSecret);

  contract = await contracts.findDeployedContract(providers, {
    contractAddress: config.contractAddress,
    compiledContract: compiledContract(),
    privateStateId,
    initialPrivateState: currentSecret,
  });

  return { address: shieldedAddress, publicKey: shieldedCoinPublicKey };
}

/** Disconnects the wallet (local secret + private state are kept). */
async function disconnectWallet() {
  contract = null;
  providers = null;
  connectedAPI = null;
  configuration = null;
}

// ─── Contract deployment ─────────────────────────────────────────────────────

/**
 * Deploys the FocusStake contract to the connected network (owner-only flow).
 *
 * @param {object} [options]
 * @param {number} [options.initialRateBps=500]  Initial reward rate in bps.
 * @returns {Promise<string>} The deployed contract address.
 */
async function deployContract({ initialRateBps = 500 } = {}) {
  ensureConnected();
  const deployed = await contracts.deployContract(providers, {
    compiledContract: compiledContract(),
    args: [BigInt(initialRateBps)],
    privateStateId,
    initialPrivateState: currentSecret,
  });
  config = { ...config, contractAddress: deployed.deployTxData.public.contractAddress };
  return config.contractAddress;
}

// ─── Circuit wrappers ────────────────────────────────────────────────────────

/**
 * Calls the `stake` circuit: locks `principal` for `durationSeconds`.
 *
 * @param {object} params
 * @param {number|bigint} params.positionId
 * @param {bigint} params.principal
 * @param {bigint|number} params.durationSeconds
 * @returns {Promise<{ txHash: string, newTotalStaked: bigint }>}
 */
async function stake({ positionId, principal, durationSeconds }) {
  ensureConnected();
  const now = await getLatestBlockSeconds();
  const result = await contract.callTx.stake(
    BigInt(positionId),
    BigInt(principal),
    BigInt(durationSeconds),
    now,
  );
  return {
    txHash: result.public.txHash,
    newTotalStaked: focusStakeLedger(result.public.nextContractState.data).totalStaked,
  };
}

/**
 * Calls the `withdraw` circuit: proves ownership with the stake secret and
 * withdraws principal + accrued rewards.
 *
 * The caller-supplied stakeSecret is used to recompute the position key, so a
 * secret saved from another browser session can be used here.
 *
 * @param {object} params
 * @param {number|bigint} params.positionId
 * @param {bigint} params.principal
 * @param {string} params.stakeSecret  - 0x-prefixed or bare 32-byte hex secret.
 * @returns {Promise<{ txHash: string, payout: bigint, newTotalStaked: bigint }>}
 */
async function withdraw({ positionId, principal, stakeSecret }) {
  ensureConnected();

  const secret = normalizeSecret(stakeSecret);
  if (secret !== currentSecret) {
    currentSecret = secret;
    await privateStateProvider.set(privateStateId, secret);
  }

  const ledger = await readLedger();
  const key = positionKey(positionId, secret);
  if (!ledger.positions.member(key)) {
    throw new Error('No active position matches this Position ID + secret combination.');
  }

  const position = ledger.positions.lookup(key);
  const now = await getLatestBlockSeconds();

  if (now < position.startTime + position.duration) {
    const remaining = Number(position.startTime + position.duration - now);
    throw new Error(`This position is still locked — withdraw in ~${remaining} seconds.`);
  }

  // reward = principal × rateBps × elapsed / (10000 × secondsPerYear)
  const elapsed = now - position.startTime;
  const divisor = 315360000000n; // 10000 × 31536000
  const dividend = BigInt(principal) * ledger.rewardRateBps * elapsed;
  const quotient = dividend / divisor;
  const remainder = dividend % divisor;

  const result = await contract.callTx.withdraw(
    BigInt(positionId),
    BigInt(principal),
    now,
    quotient,
    remainder,
  );

  return {
    txHash: result.public.txHash,
    payout: BigInt(principal) + quotient,
    newTotalStaked: focusStakeLedger(result.public.nextContractState.data).totalStaked,
  };
}

/**
 * Calls the `fundRewards` circuit (owner only) to top up the reward reserve.
 * @param {bigint} amount
 * @returns {Promise<{ txHash: string, newTotalStaked: bigint }>}
 */
async function fundRewards(amount) {
  ensureConnected();
  const result = await contract.callTx.fundRewards(BigInt(amount));
  return {
    txHash: result.public.txHash,
    newTotalStaked: focusStakeLedger(result.public.nextContractState.data).totalStaked,
  };
}

/**
 * Calls the `setRewardRate` circuit (owner only).
 * @param {number|bigint} newRateBps
 * @returns {Promise<{ txHash: string }>}
 */
async function setRewardRate(newRateBps) {
  ensureConnected();
  const result = await contract.callTx.setRewardRate(BigInt(newRateBps));
  return { txHash: result.public.txHash };
}

// ─── Read helpers ────────────────────────────────────────────────────────────

/**
 * Looks up an active position from the public ledger by position ID + secret.
 * The principal is committed on-chain, so it is not returned.
 *
 * @param {object} params
 * @param {number|bigint} params.positionId
 * @param {string} params.stakeSecret
 * @returns {Promise<{ startTime: bigint, duration: bigint } | null>}
 */
async function getPosition({ positionId, stakeSecret }) {
  const secret = normalizeSecret(stakeSecret);
  const ledger = await readLedger();
  const key = positionKey(positionId, secret);
  if (!ledger.positions.member(key)) return null;
  const pos = ledger.positions.lookup(key);
  return { startTime: pos.startTime, duration: pos.duration };
}

/**
 * Reads the current public ledger state from the indexer (works pre-connect).
 * @returns {Promise<{ totalStaked: bigint, rewardRateBps: number, positionCount: number }>}
 */
async function queryContractState() {
  const ledger = await readLedger();
  return {
    totalStaked: ledger.totalStaked,
    rewardRateBps: Number(ledger.rewardRateBps),
    positionCount: Number(ledger.positions.size()),
  };
}

/** Returns the active stake secret with a 0x prefix (for display). */
function getStakeSecret() {
  return currentSecret ? `0x${currentSecret}` : '';
}

/** Generates a new stake secret and stores it as the contract private state. */
async function regenerateStakeSecret() {
  ensureConnected();
  currentSecret = generateStakeSecret();
  await privateStateProvider.set(privateStateId, currentSecret);
  return getStakeSecret();
}

/** Checks whether the ZK proof server responds at the configured URL. */
async function checkProofServerStatus() {
  try {
    const res = await fetch(config.proverServerUri, { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

/** The network ID FocusStake targets. */
function getNetworkId() {
  return config.networkId;
}

// ─── Exports ─────────────────────────────────────────────────────────────────

export const MidnightClient = {
  config: () => ({ ...config }),
  networkId: getNetworkId,
  connectWallet,
  disconnectWallet,
  deployContract,
  stake,
  withdraw,
  fundRewards,
  setRewardRate,
  queryContractState,
  getPosition,
  getStakeSecret,
  regenerateStakeSecret,
  checkProofServerStatus,
};
