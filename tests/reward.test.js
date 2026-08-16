import test from 'node:test';
import assert from 'node:assert/strict';
import { computeReward } from '../src/reward.js';

test('reward is calculated correctly', () => {
  const principal = 100n;
  const rateBps = 500n;
  const elapsed = 7n * 24n * 60n * 60n;

  const divisor = 315360000000n;

  const expected =
    (principal * rateBps * elapsed) / divisor;

  const { quotient } =
    computeReward(principal, elapsed, rateBps);

  assert.equal(quotient, expected);
});

test('quotient and remainder identity holds', () => {
  const principal = 250n;
  const rateBps = 700n;
  const elapsed = 30n * 24n * 60n * 60n;

  const divisor = 315360000000n;

  const { quotient, remainder } =
    computeReward(principal, elapsed, rateBps);

  const dividend =
    principal * rateBps * elapsed;

  assert.equal(
    quotient * divisor + remainder,
    dividend
  );

  assert.ok(remainder < divisor);
});

test('reward is zero when elapsed time is zero', () => {
  const { quotient, remainder } =
    computeReward(100n, 0n, 500n);

  assert.equal(quotient, 0n);
  assert.equal(remainder, 0n);
});

test('reward scales linearly with principal', () => {
  const elapsed = 365n * 24n * 60n * 60n;

  const { quotient: reward100 } =
    computeReward(100n, elapsed, 500n);

  const { quotient: reward200 } =
    computeReward(200n, elapsed, 500n);

  assert.equal(reward200, reward100 * 2n);
});

test('larger elapsed time produces larger reward', () => {
  const oneDay = 24n * 60n * 60n;
  const oneWeek = 7n * oneDay;

  const { quotient: daily } =
    computeReward(100000n, oneDay, 500n);

  const { quotient: weekly } =
    computeReward(100000n, oneWeek, 500n);

  assert.ok(weekly > daily);
});
