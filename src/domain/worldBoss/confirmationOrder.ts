import type { AttackResult } from "./bossState.ts";

const EARLIER = -1;
const LATER = 1;

const isRejection = (result: AttackResult): boolean => result.outcome === "rejectedAfterDefeat";

// 命中は確定後のバージョンが確定順。不成立は討伐の命中と同じバージョンを持つので、その後ろに置く
const byConfirmation = (left: AttackResult, right: AttackResult): number => {
  if (left.stateVersion !== right.stateVersion) {
    return left.stateVersion - right.stateVersion;
  }
  if (isRejection(left) !== isRejection(right)) {
    return isRejection(left) ? LATER : EARLIER;
  }
  return left.attackId < right.attackId ? EARLIER : LATER;
};

// 不成立どうしの前後は保存先が決めていないので、攻撃ID の順で固定する
export const inConfirmationOrder = (results: AttackResult[]): AttackResult[] =>
  results.toSorted(byConfirmation);
