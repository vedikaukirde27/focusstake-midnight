import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type Position = { startTime: bigint;
                         duration: bigint;
                         principalCommitment: Uint8Array
                       };

export type Witnesses<PS> = {
  stakeSecret(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
}

export type ImpureCircuits<PS> = {
  stake(context: __compactRuntime.CircuitContext<PS>,
        positionId_0: bigint,
        principal_0: bigint,
        duration_0: bigint,
        now_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  fundRewards(context: __compactRuntime.CircuitContext<PS>, amount_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           positionId_0: bigint,
           principal_0: bigint,
           now_0: bigint,
           rewardQuotient_0: bigint,
           rewardRemainder_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  setRewardRate(context: __compactRuntime.CircuitContext<PS>,
                newRateBps_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
}

export type ProvableCircuits<PS> = {
  stake(context: __compactRuntime.CircuitContext<PS>,
        positionId_0: bigint,
        principal_0: bigint,
        duration_0: bigint,
        now_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  fundRewards(context: __compactRuntime.CircuitContext<PS>, amount_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           positionId_0: bigint,
           principal_0: bigint,
           now_0: bigint,
           rewardQuotient_0: bigint,
           rewardRemainder_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  setRewardRate(context: __compactRuntime.CircuitContext<PS>,
                newRateBps_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
}

export type PureCircuits = {
  startSkewSeconds(): bigint;
  secondsPerYear(): bigint;
}

export type Circuits<PS> = {
  startSkewSeconds(context: __compactRuntime.CircuitContext<PS>): __compactRuntime.CircuitResults<PS, bigint>;
  secondsPerYear(context: __compactRuntime.CircuitContext<PS>): __compactRuntime.CircuitResults<PS, bigint>;
  stake(context: __compactRuntime.CircuitContext<PS>,
        positionId_0: bigint,
        principal_0: bigint,
        duration_0: bigint,
        now_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  fundRewards(context: __compactRuntime.CircuitContext<PS>, amount_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           positionId_0: bigint,
           principal_0: bigint,
           now_0: bigint,
           rewardQuotient_0: bigint,
           rewardRemainder_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  setRewardRate(context: __compactRuntime.CircuitContext<PS>,
                newRateBps_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
}

export type Ledger = {
  readonly owner: Uint8Array;
  readonly rewardRateBps: bigint;
  readonly totalStaked: bigint;
  positions: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Position;
    [Symbol.iterator](): Iterator<[Uint8Array, Position]>
  };
}

export type ContractReferenceLocations = any;

export declare const contractReferenceLocations : ContractReferenceLocations;

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               initialRateBps_0: bigint): __compactRuntime.ConstructorResult<PS>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
