export function computeReward(principal, elapsedSeconds, rateBps) {
  const divisor = 315360000000n;

  const dividend =
    BigInt(principal) *
    BigInt(rateBps) *
    BigInt(elapsedSeconds);

  const quotient = dividend / divisor;
  const remainder = dividend % divisor;

  return { quotient, remainder };
}
