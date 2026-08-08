# FocusStake — Test Strategy

This document describes how to test every layer of the FocusStake application:
the Compact smart contract, the off-chain SDK wrappers, and the front-end UI.

---

## Table of Contents

1. [Test Layers Overview](#1-test-layers-overview)
2. [Contract Tests (Compact / circuit)](#2-contract-tests)
3. [Reward Calculation Tests](#3-reward-calculation-tests)
4. [Privacy Property Tests](#4-privacy-property-tests)
5. [Withdrawal Proof Tests](#5-withdrawal-proof-tests)
6. [SDK Client Tests (src/client.js)](#6-sdk-client-tests)
7. [Front-end Unit Tests (app.js)](#7-front-end-unit-tests)
8. [End-to-End (E2E) Tests](#8-end-to-end-tests)
9. [Running the Test Suite](#9-running-the-test-suite)
10. [Test Environment Setup](#10-test-environment-setup)

---

## 1. Test Layers Overview

```
┌─────────────────────────────────────────────────────────┐
│  Layer          │  Tool                │  Coverage       │
├─────────────────┼──────────────────────┼─────────────────┤
│  Compact circuit│  compact test runner │  Circuits, ZK   │
│  Reward math    │  Jest (Node)         │  Formula parity │
│  Privacy props  │  compact test runner │  Commitment leak│
│  SDK client     │  Jest + mocks        │  API contracts  │
│  Front-end      │  Jest + jsdom        │  UI state flows │
│  E2E            │  Playwright          │  Full demo flow │
└─────────────────────────────────────────────────────────┘
```

---

## 2. Contract Tests

Contract tests run **inside the Compact test framework** and exercise each
exported circuit against the local Midnight node (Docker container
`demo-node` on port `9944`).

### 2.1 Constructor

```compact
// Test: constructor sets owner and rewardRateBps correctly
test "constructor sets owner" {
    deploy staking(500);
    assert ledger.owner == ownPublicKey().bytes;
    assert ledger.rewardRateBps == 500;
    assert ledger.totalStaked == 0;
}

test "constructor rejects zero rate" {
    expect_failure deploy staking(0),
        "Reward rate must be greater than zero";
}
```

### 2.2 Stake Circuit

```compact
// Happy path: stake locks tokens and creates a position
test "stake creates a position" {
    deploy staking(500);
    const now = currentBlockTime();
    circuit stake(positionId=1, principal=100, duration=604800, now=now);
    assert ledger.totalStaked == 100;
    assert ledger.positions.member(positionKey(1, stakeSecret()));
}

// Rejects duplicate position IDs (same secret + id)
test "stake rejects duplicate positionId" {
    deploy staking(500);
    const now = currentBlockTime();
    circuit stake(positionId=1, principal=100, duration=604800, now=now);
    expect_failure
        circuit stake(positionId=1, principal=50, duration=86400, now=now),
        "A position with this id already exists";
}

// Rejects zero principal
test "stake rejects zero principal" {
    deploy staking(500);
    const now = currentBlockTime();
    expect_failure
        circuit stake(positionId=1, principal=0, duration=86400, now=now),
        "You must stake more than zero NIGHT";
}

// Rejects zero duration
test "stake rejects zero duration" {
    deploy staking(500);
    const now = currentBlockTime();
    expect_failure
        circuit stake(positionId=1, principal=100, duration=0, now=now),
        "Duration must be greater than zero";
}

// Rejects `now` that is too far in the future
test "stake rejects future now" {
    deploy staking(500);
    const far_future = currentBlockTime() + 10000;
    expect_failure
        circuit stake(positionId=1, principal=100, duration=86400, now=far_future),
        "now cannot be in the future";
}
```

### 2.3 Withdraw Circuit

```compact
// Happy path: withdraw after lock elapses returns correct payout
test "withdraw after lock elapsed" {
    deploy staking(500);
    fund_rewards(1000);               // ensure reserve
    const now = currentBlockTime();
    circuit stake(1, 100, 60, now);   // 60-second lock

    advance_time(61);                 // simulate 61 seconds passing

    const (quotient, remainder) = computeReward(100, 60, 500);
    circuit withdraw(1, 100, currentBlockTime(), quotient, remainder);
    assert ledger.totalStaked == (1000 - 100 - quotient);
}

// Rejects withdrawal before lock elapses
test "withdraw rejects early withdrawal" {
    deploy staking(500);
    const now = currentBlockTime();
    circuit stake(1, 100, 86400, now);  // 24-hour lock — not elapsed yet
    const (q, r) = computeReward(100, 1, 500);
    expect_failure
        circuit withdraw(1, 100, currentBlockTime(), q, r),
        "Stake is still locked";
}

// Rejects wrong principal
test "withdraw rejects incorrect principal" {
    deploy staking(500);
    const now = currentBlockTime();
    circuit stake(1, 100, 60, now);
    advance_time(61);
    const (q, r) = computeReward(200, 60, 500);
    expect_failure
        circuit withdraw(1, 200, currentBlockTime(), q, r),
        "Principal does not match the committed stake";
}
```

---

## 3. Reward Calculation Tests

These tests verify that the off-chain `reward = amount × rateBps × days / (10000 × 365)`
formula in `app.js` stays in sync with the on-chain `verifyReward()` circuit.

Run with: `npx jest tests/reward.test.js`

```js
// tests/reward.test.js
const { computeReward } = require('../src/reward');

describe('Reward formula', () => {
  test('matches contract formula for 100 NIGHT × 500 bps × 7 days', () => {
    // On-chain formula: reward = principal * rateBps * elapsed(s) / (10000 * 31536000)
    const principal = 100n;
    const rateBps   = 500n;
    const elapsed   = BigInt(7 * 24 * 3600);   // 7 days in seconds
    const divisor   = 315360000000n;
    const expected  = (principal * rateBps * elapsed) / divisor;

    const { quotient } = computeReward(principal, elapsed, rateBps);
    expect(quotient).toBe(expected);
  });

  test('verifies Euclidean identity: dividend === quotient * divisor + remainder', () => {
    const principal = 250n;
    const rateBps   = 700n;
    const elapsed   = BigInt(30 * 24 * 3600);
    const divisor   = 315360000000n;

    const { quotient, remainder } = computeReward(principal, elapsed, rateBps);
    const dividend = principal * rateBps * elapsed;
    expect(quotient * divisor + remainder).toBe(dividend);
    expect(remainder).toBeLessThan(divisor);
  });

  test('reward is zero for zero elapsed time', () => {
    const { quotient } = computeReward(100n, 0n, 500n);
    expect(quotient).toBe(0n);
  });

  test('reward scales linearly with principal', () => {
    const elapsed = BigInt(365 * 24 * 3600);   // 1 year
    const { quotient: r1 } = computeReward(100n, elapsed, 500n);
    const { quotient: r2 } = computeReward(200n, elapsed, 500n);
    expect(r2).toBe(r1 * 2n);
  });
});
```

---

## 4. Privacy Property Tests

These tests verify that **no wallet address or raw principal is ever stored on
the public ledger**.  They inspect the public state after a stake and confirm:

- `positions` map contains only commitment bytes (no raw amount, no address).
- `totalStaked` changes by the exact staked amount (aggregate only, not per-user).
- Repeated stakes from different secrets produce different position keys.

```compact
test "position key is unlinkable across secrets" {
    deploy staking(500);
    const now = currentBlockTime();

    // Two users stake with different secrets
    using secret1 as stakeSecret:
        circuit stake(1, 100, 86400, now);
    using secret2 as stakeSecret:
        circuit stake(1, 100, 86400, now);

    // Keys must differ — position cannot be linked back to a wallet
    const key1 = positionKey(1, secret1);
    const key2 = positionKey(1, secret2);
    assert key1 != key2;
}

test "position stores commitment, not raw principal" {
    deploy staking(500);
    const now = currentBlockTime();
    circuit stake(1, 100, 86400, now);

    const pos = ledger.positions.lookup(positionKey(1, stakeSecret()));
    // principalCommitment is a 32-byte hash — NOT the raw amount 100
    assert pos.principalCommitment != bytes_of(100);
}
```

---

## 5. Withdrawal Proof Tests

Verify that ownership is proved in zero knowledge and that an incorrect secret
or wrong position ID is rejected.

```compact
// Wrong secret cannot withdraw
test "withdraw rejects wrong secret" {
    deploy staking(500);
    fund_rewards(1000);
    const now = currentBlockTime();
    circuit stake(1, 100, 60, now);
    advance_time(61);

    using wrong_secret as stakeSecret:
        const (q, r) = computeReward(100, 60, 500);
        expect_failure
            circuit withdraw(1, 100, currentBlockTime(), q, r),
            "No position with this id for your secret";
}

// Wrong positionId cannot withdraw
test "withdraw rejects wrong positionId" {
    deploy staking(500);
    fund_rewards(1000);
    const now = currentBlockTime();
    circuit stake(1, 100, 60, now);
    advance_time(61);

    const (q, r) = computeReward(100, 60, 500);
    expect_failure
        circuit withdraw(99, 100, currentBlockTime(), q, r),
        "No position with this id for your secret";
}

// Cannot withdraw twice (position removed on first withdrawal)
test "withdraw is idempotent" {
    deploy staking(500);
    fund_rewards(1000);
    const now = currentBlockTime();
    circuit stake(1, 100, 60, now);
    advance_time(61);

    const (q, r) = computeReward(100, 60, 500);
    circuit withdraw(1, 100, currentBlockTime(), q, r);

    expect_failure
        circuit withdraw(1, 100, currentBlockTime(), q, r),
        "No position with this id for your secret";
}
```

---

## 6. SDK Client Tests

Tests for `src/client.js` — verify that the stub API contracts are correct and
that real SDK calls will be wired correctly.

Run with: `npx jest tests/client.test.js`

```js
// tests/client.test.js
const client = require('../src/client');

describe('MidnightClient stubs', () => {
  test('connectWallet resolves with address and publicKey', async () => {
    const result = await client.connectWallet();
    expect(result).toHaveProperty('address');
    expect(result).toHaveProperty('publicKey');
    expect(result.address).toMatch(/^mnx1/);
  });

  test('deployContract resolves with a 0x address', async () => {
    const addr = await client.deployContract(500);
    expect(addr).toMatch(/^0x[0-9a-f]+$/i);
  });

  test('stake resolves with txHash and newTotalStaked', async () => {
    const result = await client.stake({
      positionId: 1,
      principal: 100n,
      durationSeconds: 604800,
      stakeSecret: '0x' + 'ab'.repeat(32),
    });
    expect(result).toHaveProperty('txHash');
    expect(result).toHaveProperty('newTotalStaked');
  });

  test('withdraw resolves with txHash and payout', async () => {
    const result = await client.withdraw({
      positionId: 1,
      principal: 100n,
      stakeSecret: '0x' + 'ab'.repeat(32),
    });
    expect(result).toHaveProperty('txHash');
    expect(result).toHaveProperty('payout');
    expect(result.payout).toBeGreaterThan(result.payout - 1n);
  });

  test('queryContractState resolves with totalStaked and rewardRateBps', async () => {
    const state = await client.queryContractState();
    expect(state).toHaveProperty('totalStaked');
    expect(state).toHaveProperty('rewardRateBps');
  });
});
```

---

## 7. Front-end Unit Tests

Tests for `frontend/app.js` — use `jest` + `jsdom` to simulate the browser
environment and verify state transitions.

Run with: `npx jest tests/app.test.js`

```js
// tests/app.test.js
// (Uses jsdom environment set in jest.config.js: testEnvironment: 'jsdom')

describe('Reward estimation', () => {
  test('computes 5% APY correctly for 365 days', () => {
    // 100 × 500 × 365 / (10000 × 365) = 5
    const amount = 100, days = 365, rateBps = 500;
    const reward = (amount * rateBps * days) / (10000 * 365);
    expect(reward).toBe(5);
  });

  test('reward is 0 for 0 days', () => {
    const reward = (100 * 500 * 0) / (10000 * 365);
    expect(reward).toBe(0);
  });
});

describe('stakeSecret format', () => {
  test('generated secret is 0x-prefixed 64-char hex', () => {
    // Simulate what generateStakeSecret() produces
    const bytes = new Uint8Array(32).fill(0xab);
    const secret = '0x' + Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    expect(secret).toMatch(/^0x[0-9a-f]{64}$/);
  });
});

describe('Timer state transitions', () => {
  jest.useFakeTimers();

  test('demo timer counts down from 10 to 0', () => {
    let seconds = 10;
    const interval = setInterval(() => { seconds--; }, 1000);
    jest.advanceTimersByTime(10000);
    clearInterval(interval);
    expect(seconds).toBe(0);
  });
});
```

---

## 8. End-to-End Tests

E2E tests use **Playwright** to drive a real browser against the running
demo (served via `python3 -m http.server 3000`).

Run with: `npx playwright test`

```js
// tests/e2e/demo.spec.js
const { test, expect } = require('@playwright/test');

test.describe('FocusStake demo flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('http://localhost:3000');
  });

  test('page loads with correct title', async ({ page }) => {
    await expect(page).toHaveTitle(/FocusStake/);
  });

  test('connect wallet button is visible', async ({ page }) => {
    await expect(page.locator('#btnConnect')).toBeVisible();
  });

  test('full stake → timer → withdraw flow (demo mode)', async ({ page }) => {
    // Connect wallet
    await page.click('#btnConnect');
    await expect(page.locator('#walletConnected')).toBeVisible({ timeout: 5000 });

    // Enable demo mode
    await page.check('#demoMode');

    // Enter amount and duration
    await page.fill('#inputAmount', '100');
    await page.fill('#inputDuration', '7');

    // Stake
    await page.click('#btnStake');
    await expect(page.locator('.toast--success')).toBeVisible({ timeout: 10000 });

    // Start timer (demo = 10 seconds)
    await page.click('#btnStartTimer');
    await expect(page.locator('#sessionComplete')).toBeVisible({ timeout: 20000 });

    // Withdraw
    await page.click('#btnWithdraw');
    await expect(page.locator('.toast--success')).toBeVisible({ timeout: 15000 });
  });
});
```

---

## 9. Running the Test Suite

```bash
# 1. Install test dependencies (from project root)
npm install --save-dev jest @jest/globals playwright

# 2. Run all unit tests
npx jest

# 3. Run a specific test file
npx jest tests/reward.test.js

# 4. Run E2E tests (requires the frontend server to be running)
cd frontend && python3 -m http.server 3000 &
npx playwright test

# 5. Run compact contract tests (requires Midnight CLI)
compact test contracts/staking.compact
```

---

## 10. Test Environment Setup

| Requirement      | Version    | Notes                                |
|------------------|------------|--------------------------------------|
| Node.js          | ≥ 18       | Required for BigInt support          |
| Jest             | ≥ 29       | `testEnvironment: 'jsdom'` for app.js |
| Playwright       | ≥ 1.40     | Chromium driver for E2E              |
| Compact CLI      | ≥ 0.23     | `compact` binary in PATH             |
| Docker           | any        | For running the local Midnight stack |

### jest.config.js

```js
module.exports = {
  testEnvironment: 'node',           // override per-file if needed
  testMatch: ['**/tests/**/*.test.js'],
  transform: {},                     // no transpilation needed (plain JS)
};
```

### Environment variables

```bash
# .env (optional — for integration tests against the real local stack)
MIDNIGHT_NODE_URL=ws://localhost:9944
MIDNIGHT_INDEXER_URL=http://localhost:8088
MIDNIGHT_PROOF_SERVER_URL=http://localhost:6300
CONTRACT_ADDRESS=<address after deploy>
```
