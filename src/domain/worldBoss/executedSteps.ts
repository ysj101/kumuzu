import type { AttackId } from "./attack.ts";
import type { SubmitAttackRequest } from "./attackSubmission.ts";
import { procedureProgressOf, type ExperimentStep, type HoldPoint } from "./experimentProcedure.ts";
import type { PlayerId } from "./player.ts";

// executedSteps は規則に反していない前提。返る問題は nextSteps が持ち込んだものだけになる
export const stepProblemsAfter = (
  executedSteps: ExperimentStep[],
  nextSteps: ExperimentStep[],
): string[] => [...procedureProgressOf([...executedSteps, ...nextSteps]).problems];

// 保留が効いている（仕掛けてあり、まだ解放していない）攻撃の保留点。効いていなければ undefined
export const armedHoldPointOf = (
  executedSteps: ExperimentStep[],
  attackId: AttackId,
): HoldPoint | undefined => {
  if (!procedureProgressOf(executedSteps).heldAttackIds.has(attackId)) {
    return undefined;
  }
  return executedSteps
    .flatMap((step) =>
      step.action === "hold" && step.attackId === attackId ? [step.holdPoint] : [],
    )
    .at(-1);
};

// その端末への通知の保留が効いている（仕掛けてあり、まだ解放していない）か
export const isNotificationHoldArmed = (
  executedSteps: ExperimentStep[],
  playerId: PlayerId,
): boolean => procedureProgressOf(executedSteps).notificationHeldPlayerIds.has(playerId);

// その攻撃ID で最後に押された攻撃。押されていなければ undefined
export const pressedAttackOf = (
  executedSteps: ExperimentStep[],
  attackId: AttackId,
): SubmitAttackRequest | undefined =>
  executedSteps
    .flatMap((step) =>
      step.action === "press" && step.attackId === attackId
        ? [{ attackId, playerId: step.playerId, damage: step.damage }]
        : [],
    )
    .at(-1);
