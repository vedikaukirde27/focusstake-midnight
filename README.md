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
│   │  src/client.js  — Midnight SDK wrappers (stubs for demo)     │   │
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
│   ├── staking.compact      ← Main ZK staking contract (do not overwrite)
│   └── probe.compact        ← Minimal probe contract
├── frontend/
│   ├── index.html           ← Single-page Focus Console
│   ├── style.css            ← Dark Midnight theme
│   └── app.js               ← Vanilla JS — state, timer, stake/withdraw
├── src/
│   └── client.js            ← Midnight SDK wrappers (stubs + TODO comments)
├── tests/
│   └── README.md            ← Full test strategy document
└── README.md                ← This file
```

---

## 6. Demo Flow

Follow these steps during a live hackathon demo:

### Step 1 — Connect Wallet
Click **Connect Wallet** in the top-right corner.
A simulated Midnight Lace wallet address appears.

### Step 2 — Configure Your Stake
- Enter an **amount** (e.g. `100` NIGHT).
- Enter a **duration** (e.g. `7` days).
- Your **Stake Secret** is auto-generated. Point out: *"This 32-byte secret never leaves the browser."*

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
Click **Lock Tokens & Start Session**.
The simulated flow shows:
1. `Generating proof…` (ZK commitment built)
2. `Submitting transaction…` (sent to Midnight node)
3. ✅ Toast: *"Position #1 locked: 100 NIGHT for 7 days."*

Pulse Grid updates: **Total Staked** and **Active Positions** increment.

### Step 5 — Start the Focus Timer
Enable ⚡ **Demo mode (10 seconds)**, then click ▶ **Start Focus**.
The circular SVG ring counts down.
After 10 seconds: ✅ **Session Complete!** banner appears.

### Step 6 — Private Withdrawal
Click **Claim Rewards →** (scrolls to the Withdraw panel).
Position ID and Secret are pre-filled.
Click **Withdraw Principal + Rewards**.

The simulated ZK proof flow shows three status checks:
- ⏳ Lock period elapsed → ✓ Elapsed
- 🔐 Ownership proof (ZK) → ✓ Verified
- 💰 Contract balance check → ✓ Sufficient

✅ Toast: *"Received 100.0959 NIGHT (100 principal + 0.0959 reward)."*

### Step 7 — Explain the Privacy (use the Privacy card on the right)
Walk through the 4-step privacy explanation built into the UI.

---

## 7. Running Locally

No build step required. Serve the `frontend/` directory with any static server:

```bash
# Option A — Python (recommended for demos)
cd ~/simple-staking/frontend
python3 -m http.server 3000
# Open http://localhost:3000

# Option B — Node.js http-server
npx http-server frontend -p 3000

# Option C — VS Code Live Server
# Right-click frontend/index.html → "Open with Live Server"
```

The demo runs fully in the browser with **simulated SDK calls** — no wallet
extension or running Docker containers required for the UI demo.

---

## 8. Midnight Local Stack (Docker)

The three Docker containers provide the real Midnight Network backend:

```bash
# Check they are running (all should be healthy)
docker ps

# Expected output:
# demo-indexer        midnightntwrk/indexer-standalone:4.3.3  :8088  healthy
# demo-node           midnightntwrk/midnight-node:1.0.0       :9944  healthy
# demo-proof-server   midnightntwrk/proof-server:8.1.0        :6300  healthy
```

To start from a `docker-compose.yml`:

```bash
cd ~/midnight-local-dev
docker compose up -d
```

To compile and deploy the contract:

```bash
# Compile the Compact contract
compact compile contracts/staking.compact

# Deploy to local network (requires Midnight CLI and wallet config)
compact deploy contracts/staking.compact --init-rate-bps 500
```

---

## 9. Integrating the Real SDK

`src/client.js` contains every SDK call you need to implement, with detailed
TODO comments.  The integration path:

```bash
# 1. Install Midnight SDK packages
npm install @midnight-ntwrk/midnight-js-contracts \
            @midnight-ntwrk/midnight-js-network-id \
            @midnight-ntwrk/midnight-js-types \
            @midnight-ntwrk/lace-wallet-provider

# 2. Open src/client.js
# 3. Search for "TODO" comments — each one has a ready-to-paste code snippet
# 4. Replace stub implementations one function at a time
# 5. Test against the local Docker stack
```

Key functions to implement (in order):

| Function               | File          | Purpose                            |
|------------------------|---------------|------------------------------------|
| `connectWallet()`      | src/client.js | Open Lace wallet, get public key   |
| `deployContract()`     | src/client.js | Deploy staking.compact to the node |
| `stake()`              | src/client.js | Call stake circuit, submit TX      |
| `withdraw()`           | src/client.js | Compute reward quotient, ZK proof  |
| `queryContractState()` | src/client.js | GraphQL query to the indexer       |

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
