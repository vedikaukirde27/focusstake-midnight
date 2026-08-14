# ⬡ FocusStake — Privacy-Preserving Study Staking Vault

> **Lock tokens. Study. Prove you focused. Withdraw in private.**

FocusStake is a hackathon demo built on [Midnight Network](https://midnight.network)
using **Compact** smart contracts and zero-knowledge proofs.  Students lock NIGHT
tokens before a study session and withdraw their principal plus rewards afterwards —
without ever revealing their wallet address or stake amount on-chain.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Architecture](#2-architecture)
3. [Privacy Explained](#3-privacy-explained)
4. [Reward Model](#4-reward-model)
5. [File Structure](#5-file-structure)
6. [Demo Flow](#6-demo-flow)
7. [Running Locally](#7-running-locally)
8. [Midnight Local Stack (Docker)](#8-midnight-local-stack-docker)
9. [Integrating the Real SDK](#9-integrating-the-real-sdk)
10. [Midnight Bootcamp Pitch](#10-midnight-bootcamp-pitch)

---

## 1. Project Overview

| Property          | Detail                                          |
|-------------------|-------------------------------------------------|
| Network           | Midnight Network (local dev / testnet)          |
| Contract language | Compact ≥ 0.23                                  |
| Front-end         | Vanilla HTML / CSS / JS (no frameworks)         |
| Privacy model     | ZK commitments — no wallet address on-chain     |
| Reward rate       | Configurable (default 5.00% APY, 500 bps)       |
| Timer             | 25-minute Pomodoro (10-second demo mode)        |

---

## 2. Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        User's Browser                                │
│                                                                       │
│   ┌─────────────────────────────────────────────────────────────┐   │
│   │  frontend/index.html  +  style.css  +  app.js               │   │
│   │                                                               │   │
│   │  • Orbit Bar (wallet connect / disconnect)                    │   │
│   │  • Pulse Grid (TVL, rate, positions, sessions)                │   │
│   │  • Vault Panel (amount, duration, stakeSecret inputs)         │   │
│   │  • Focus Timer (25 min / 10 sec demo, SVG ring)               │   │
│   │  • Reward Estimate (live preview of principal + rewards)      │   │
│   │  • Private Withdraw (position ID + secret → ZK proof)         │   │
│   └──────────────────────────┬──────────────────────────────────┘   │
│                               │  calls                               │
│   ┌───────────────────────────▼─────────────────────────────────┐   │
│   │  src/client.js  — Midnight SDK wrappers (real network calls)        │   │
│   │                                                               │   │
│   │  connectWallet()   disconnectWallet()   deployContract()      │   │
│   │  stake()           withdraw()           fundRewards()          │   │
│   │  setRewardRate()   queryContractState()                        │   │
│   └──────┬────────────────────────┬────────────────────────────-─┘   │
└──────────│────────────────────────│──────────────────────────────────┘
           │ WebSocket (ws://9944)  │ REST (http://6300)
           ▼                        ▼
┌──────────────────┐    ┌───────────────────────┐
│  Midnight Node   │    │   Proof Server         │
│  demo-node:9944  │    │   demo-proof-server    │
│  (block producer)│    │   :6300                │
└──────────────────┘    │   (ZK circuit prover)  │
           │             └───────────────────────┘
           │ GraphQL (http://8088)
           ▼
┌──────────────────┐
│  Indexer         │
│  demo-indexer    │
│  :8088           │
│  (read state)    │
└──────────────────┘
           │
           ▼
┌──────────────────────────────────────────────────────┐
│  contracts/staking.compact                            │
│                                                       │
│  PUBLIC LEDGER STATE           PRIVATE WITNESS        │
│  ─────────────────────         ───────────────────    │
│  owner: Bytes<32>              stakeSecret(): Bytes<32>│
│  rewardRateBps: Uint<16>                              │
│  totalStaked: Uint<128>        (never on-chain)       │
│  positions: Map<Bytes<32>,                            │
│    Position { startTime,                              │
│               duration,                               │
│               principalCommitment }>                  │
└──────────────────────────────────────────────────────┘
```

---

## 3. Privacy Explained

Midnight uses **zero-knowledge proofs** to let users prove facts about their
private data without revealing the data itself.

### What is stored on the public ledger?

| Field                   | Stored as               | What an observer sees      |
|-------------------------|-------------------------|----------------------------|
| Position owner          | `positionKey` hash      | 32 random-looking bytes     |
| Principal amount        | `principalCommitment`   | 32 random-looking bytes     |
| Lock start / duration   | Plaintext `Uint<64>`    | Exact numbers (by design)  |
| Reward rate             | Plaintext `Uint<16>`    | Public protocol parameter  |
| Total value locked      | Plaintext `Uint<128>`   | Aggregate only              |

### What is NEVER on the ledger?

- Which wallet owns which position (no address ↔ position link exists).
- The raw principal of a position during its lockup.
- The secret that unlocks a position.

### How does withdrawal work?

```
User holds:  positionId  +  stakeSecret (private, never leaves device)
               │                 │
               └────────┬────────┘
                         │
                  positionKey = persistentCommit(positionId, stakeSecret)
                         │
                  ┌──────▼──────────────────────────────────────────┐
                  │  ZK circuit (runs inside proof server :6300)     │
                  │                                                   │
                  │  PROVES without revealing:                        │
                  │    • I know a secret S such that                  │
                  │      commit(positionId, S) == positions[key]      │
                  │    • The principal matches the stored commitment  │
                  │    • The lock period has elapsed                  │
                  │    • The reward is computed correctly             │
                  └──────────────────────────────────────────────────┘
                         │
                  On-chain: only the payout transfer is visible
                  (inherently public, as all NIGHT transfers are)
```

---

## 4. Reward Model

```
reward = principal × rewardRateBps × elapsedSeconds
         ─────────────────────────────────────────
                   10000 × 31536000
```

Because Compact has no division operator, the caller supplies `rewardQuotient`
and `rewardRemainder`, and the circuit verifies the Euclidean identity:

```
dividend == quotient × divisor + remainder   AND   remainder < divisor
```

This means no floating-point rounding is ever trusted to the caller — the
circuit enforces exact integer arithmetic.

Front-end approximation (days, not seconds):

```js
reward = amount × rateBps × days / (10000 × 365)
```

---

## 5. File Structure

```
simple-staking/
├── contracts/
│   ├── staking.compact         ← Main ZK staking contract (do not overwrite)
│   ├── probe.compact           ← Minimal probe contract
│   └── managed/staking/        ← Generated contract client (JS + type defs)
├── managed/
│   ├── keys/                   ← .prover / .verifier proof keys (5.9 MB)
│   └── zkir/                   ← .bzkir circuit IRs (56 KB)
├── frontend/
│   ├── index.html              ← Single-page Focus Console
│   ├── style.css               ← Dark Midnight theme
│   ├── config.js               ← Runtime config (contract, network, /managed URL)
│   ├── app.js                  ← Vite entry — UI state, timer, stake/withdraw
│   ├── package.json            ← SDK deps + Vite build tooling
│   ├── vite.config.mjs         ← Edda-style Vite config (wasm + node polyfills)
│   ├── scripts/copy-managed.mjs← Copies proof artifacts into frontend/managed/
│   ├── dist/                   ← Build output (app.js + wasm assets)
│   └── managed/                ← Proof artifacts copied at build time
├── src/
│   └── client.js               ← Real Midnight SDK wrappers (midnight-js@4.x)
├── tests/
│   └── README.md               ← Full test strategy document
└── README.md                   ← This file
```

---

## 6. Demo Flow

Follow these steps during a live demo (real Midnight Preprod network):

### Step 0 — Prerequisites
- Install the **Midnight Lace** wallet extension and fund it on **Preprod**.
- Start the local **proof server** on `http://localhost:6300`
  (e.g. `docker run --rm -p 6300:6300 midnightntwrk/proof-server:8.1.0`).

### Step 1 — Connect Wallet
Click **Connect Wallet**. Lace opens; approve the connection. The app
verifies the wallet is on the **preprod** network, joins the deployed
contract, and reveals your shielded address in the Orbit Bar.

### Step 2 — Configure Your Stake
- Enter an **amount** (e.g. `100` NIGHT).
- Enter a **duration** (e.g. `7` days).
- Your **Stake Secret** is generated on first connect and stored privately in
  your browser (scoped per wallet address). Point out: *"This 32-byte secret
  never leaves the browser."*

### Step 3 — Review Reward Estimate
The Reward Estimate panel updates live:
```
Principal : 100 NIGHT
Rate      : 5.00% APY
Duration  : 7 days
─────────────────────
Est. Reward : 0.0959 NIGHT
Total Payout: 100.0959 NIGHT
```

### Step 4 — Lock Tokens
Click **Lock Tokens & Start Session**. The flow:
1. `Generating proof…` — the SDK fetches proof keys from `/managed`, then the
   proof server at `:6300` builds the ZK commitment.
2. `Submitting transaction…` — the wallet balances the tx, then it's submitted.
3. ✅ Toast: *"Position #1 locked: 100 NIGHT for 7 days."*

Pulse Grid refreshes from the indexer: **Total Staked** and **Active Positions**
now reflect real on-chain state.

### Step 5 — Start the Focus Timer
Enable ⚡ **Demo mode (10 seconds)**, then click ▶ **Start Focus**.
The circular SVG ring counts down. After 10 seconds: ✅ **Session Complete!**
banner appears.

### Step 6 — Private Withdrawal
Click **Claim Rewards →** (scrolls to the Withdraw panel).
Position ID, Principal and Secret are pre-filled.
Click **Withdraw Principal + Rewards**.

The app checks the real on-chain state before submitting:
- ⏳ Lock period elapsed → ✓ Elapsed (startTime + duration from the ledger)
- 🔐 Ownership proof (ZK) → ✓ Commitment matches
- 💰 On-chain inclusion → ✓ Verified on-chain

> **Note:** the on-chain lock duration is the number of days you staked for.
> If the lock hasn't elapsed yet, the app shows *"Still Locked"* — stake a
> short duration (or wait for the lock to elapse) to complete a withdrawal.

### Step 7 — Explain the Privacy (use the Privacy card on the right)
Walk through the 4-step privacy explanation built into the UI.

---

## 7. Running Locally

The front-end is bundled with **Vite** (the SDK pulls in WASM runtimes and
Node built-ins, so a bundler is required). Install deps, build, then serve
the `frontend/` directory:

```bash
# 1. Install SDK + build tooling
cd ~/simple-staking/frontend
npm install

# 2. Build the bundle (also copies proof artifacts into frontend/managed/)
npm run build

# 3. Serve the frontend folder
npm run serve          # python3 -m http.server 3000
# or use ./run-local.sh from the repo root
# Open http://localhost:3000
```

For development with hot reload:

```bash
cd frontend && npm run dev    # Vite dev server (uses the same config)
```

> `npm install` automatically links the installed `node_modules` to the repo
> root so `src/` and `contracts/` can resolve the SDK packages too (see
> `frontend/scripts/link-root-node-modules.mjs`).

The UI now talks to the **real Midnight Preprod network**. To run stake /
withdraw end-to-end you also need:

- The **Midnight Lace** wallet extension, connected to **preprod**.
- A local **proof server** at `http://localhost:6300` (see §8).

> **Troubleshooting:** if proofs fail, check the proof server is up
> (`curl http://localhost:6300`) and that your Lace wallet is on Preprod.

---

## 8. Midnight Network Backend

FocusStake targets **Midnight Preprod**. The app uses three backend pieces:

| Service                 | Endpoint (defaults)                                  | Used for                          |
|-------------------------|------------------------------------------------------|-----------------------------------|
| Midnight Lace wallet    | Browser extension (preprod)                          | Key mgmt, balancing, submission   |
| Proof server (local)    | `http://localhost:6300`                              | ZK proof generation               |
| Indexer (hosted)        | `https://indexer.preprod.midnight.network/api/v4/graphql` | Read contract state, block time |

Proof keys + circuit IRs are served from the front-end's own `/managed/`
directory (copied by the build), so no external artifact server is needed.

Start a local proof server:

```bash
docker run --rm -p 6300:6300 midnightntwrk/proof-server:8.1.0
```

Override the proof-server URL at runtime with `?proverServerUri=...` on the
page URL (see `frontend/config.js`).

> To deploy your own copy of the contract instead of the predeployed one,
> see `deployContract()` in `src/client.js` (owner-only flow), then update
> the `contractAddress` in `frontend/config.js`.

---

## 9. SDK Integration

`src/client.js` already contains the **real** Midnight SDK integration using
`@midnight-ntwrk/midnight-js@4.x`. Key SDK packages (all installed in
`frontend/package.json`):

| Package                                               | Purpose                              |
|-------------------------------------------------------|--------------------------------------|
| `@midnight-ntwrk/midnight-js`                         | `contracts` + `networkId` facade     |
| `@midnight-ntwrk/compact-js`                          | `CompiledContract` (witnesses)       |
| `@midnight-ntwrk/ledger-v8`                           | `Transaction` (deserialize)          |
| `@midnight-ntwrk/compact-runtime`                     | `persistentCommit`, `fromHex`        |
| `@midnight-ntwrk/midnight-js-indexer-public-data-provider` | Read contract state           |
| `@midnight-ntwrk/midnight-js-http-client-proof-provider`  | Prove txs via `:6300`           |
| `@midnight-ntwrk/midnight-js-fetch-zk-config-provider`    | Serve keys/zkir from `/managed` |

Architecture of the integration (`src/client.js`):

```
connectWallet()
  → window.midnight.connect('preprod')       (Lace)
  → getConfiguration() / getConnectionStatus()   (network check)
  → findDeployedContract(providers, { contractAddress, compiledContract,
                                      privateStateId, initialPrivateState })
stake() / withdraw()
  → contract.callTx.stake/withdraw(...)      (ZK proof + submit)
  → proofProvider   : httpClientProofProvider(:6300)
  → walletProvider  : balanceUnsealedTransaction (Lace)
  → midnightProvider: submitTransaction (Lace)
queryContractState()
  → getPublicStates(indexerPublicDataProvider, contractAddress)
  → ledger(state) → totalStaked, rewardRateBps, positions
```

Key wiring decisions:

- **Private state = stake secret.** Stored in `localStorage`, scoped per
  contract + wallet (`focusstake:stakeSecret:<shieldedAddress>`), never sent
  to the chain. Position ownership is proven via
  `persistentCommit(Uint64, positionId, secret)`.
- **Witness wiring:** `CompiledContract.withWitnesses({ stakeSecret: (ctx) =>
  [ctx.privateState, fromHex(ctx.privateState)] })`.
- **Network enforcement:** the app refuses to run unless the wallet reports
  `preprod`, then sets it via `networkId.setNetworkId('preprod')`.
- **Reward maths:** no division in Compact, so the caller supplies
  `rewardQuotient`/`rewardRemainder` and the circuit verifies the identity.

---

## 10. Midnight Bootcamp Pitch

### The Problem

Study accountability apps fail because they rely on *self-reporting*.  Adding
financial stakes (e.g. "lose $10 if you don't study") creates privacy concerns:
your study habits, session times, and wallet balance all end up on a public
blockchain for anyone to see.

### The Solution: FocusStake

FocusStake uses Midnight's zero-knowledge architecture to give you
**financial accountability without surveillance**:

- ✅ Stake real tokens with real consequences.
- ✅ Your wallet is never linked to your study position on-chain.
- ✅ Your stake amount is hidden during the lock period.
- ✅ You prove you own a position without revealing which one it is.
- ✅ The protocol is permissionless — no oracle, no admin key at withdrawal.

### Why Midnight?

| Feature                        | Traditional blockchain | Midnight Network     |
|-------------------------------|------------------------|----------------------|
| Wallet ↔ position link         | Public                 | Hidden (ZK proof)    |
| Stake amount on-chain          | Public                 | Commitment only      |
| Withdrawal proof               | Address signature      | ZK circuit           |
| Privacy model                  | Pseudonymous           | Cryptographically private |

### What We Built

In 48 hours we built:

1. A complete **Compact smart contract** (`staking.compact`) with:
   - Commitment-based private ownership.
   - On-chain reward verification without division.
   - ZK proofs at every state transition.

2. A polished **single-page demo UI** with a Focus Console, real-time reward
   estimator, Pomodoro timer, and animated withdrawal flow.

3. A fully documented **SDK integration layer** — one file, one `TODO` per
   function, ready to wire up to the real Midnight Lace wallet.

### The Vision

FocusStake is a proof-of-concept for a category of apps we call
**private accountability protocols** — where users make credible commitments
to behaviours without exposing their activity to the world.

Study sessions today.  Fitness goals, savings targets, habit streaks tomorrow.
All provable.  All private.  All on Midnight.

---

*Built for the Midnight Bootcamp Hackathon.*
*Contract: `contracts/staking.compact` | Frontend: `frontend/` | SDK layer: `src/client.js`*

## Demo Video
A short demo showing wallet connection and a successful circuit call is included in the submission package.

## Live Demo
https://gentle-crepe-65ffe9.netlify.app
## Contract Address

Network: Midnight Preprod

`d4e314e2dac3ddd4600c752858739a0ba7ff4f9224e84c2e31f78906fe87a464`
