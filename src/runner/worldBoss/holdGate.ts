import type { Attack, AttackId, RunId } from "../../domain/worldBoss/attack.ts";
import type {
  SubmitAttackRequest,
  SubmitAttackResponse,
} from "../../domain/worldBoss/attackSubmission.ts";
import {
  armedHoldPointOf,
  pressedAttackOf,
  stepProblemsAfter,
} from "../../domain/worldBoss/executedSteps.ts";
import type {
  HoldAttackRequest,
  HoldAttackResponse,
  PressAttackResponse,
  RefusedOperation,
  ReleaseAttacksResponse,
  ReleasedDelivery,
} from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentStep, HoldPoint } from "../../domain/worldBoss/experimentProcedure.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import { rememberStep } from "./experimentRig.ts";
import { invokeReceptionLambda } from "./receptionLambda.ts";
import {
  failureOf,
  type RunAlreadyEnded,
  type UnknownRun,
  type WorldBossDependencies,
} from "./runManager.ts";

export type RunRefusal = UnknownRun | RunAlreadyEnded;
type Refusal = RunRefusal | RefusedOperation;

type HeldAttack = { attack: Attack; holdPoint: HoldPoint };

const RESEND_DECISIVE_STEP: ExperimentStep = { action: "resendDecisive" };

// 進行中の実行で、実行済みの手順に続けても規則に反しない手順だけを通す。通すときは undefined
export const refusalOf = (
  { registry, experimentRig }: WorldBossDependencies,
  runId: RunId,
  step: ExperimentStep,
): Refusal | undefined => {
  const run = registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  if (run.endedAt !== null) {
    return { status: "runEnded", run };
  }
  const problems = stepProblemsAfter(experimentRig.executedStepsOf(runId), [step]);
  return problems.length > 0 ? { status: "refused", problems } : undefined;
};

const pressedObservation = (attack: Attack): UnnumberedObservation => ({
  point: "pressed",
  source: "terminal",
  attackId: attack.attackId,
  terminalPlayerId: attack.playerId,
  outcome: { status: "observed", response: { damage: attack.damage } },
});

const rigObservation = (
  point: "held" | "released",
  { attack, holdPoint }: HeldAttack,
): UnnumberedObservation => ({
  point,
  source: "experimentRig",
  attackId: attack.attackId,
  terminalPlayerId: attack.playerId,
  outcome: { status: "observed", response: { holdPoint } },
});

const deliverToReception = async (
  dependencies: WorldBossDependencies,
  { runId, ...submitted }: Attack,
): Promise<SubmitAttackResponse> => {
  const response = await invokeReceptionLambda(dependencies, runId, {
    requestContext: { http: { method: "POST" } },
    body: JSON.stringify(submitted),
  });
  if (response.status === "invalidRequest") return { status: "failed", reason: response.error };
  if (response.status === "unknownRun" || response.status === "runEnded") {
    return {
      status: "failed",
      reason: `実行 ${runId} は進行中ではないため、攻撃 ${submitted.attackId} を受付に届けられません`,
    };
  }
  return response;
};

export const armHold = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  { attackId, holdPoint }: HoldAttackRequest,
): HoldAttackResponse | RunRefusal => {
  const step: ExperimentStep = { action: "hold", attackId, holdPoint };
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  rememberStep(dependencies, runId, step);
  return { status: "holdArmed", attackId, holdPoint };
};

// 保留中の攻撃をもう一度押しても、止めている攻撃は一つのまま
const holdPressed = (
  { observations }: WorldBossDependencies,
  held: HeldAttack,
  alreadyHeld: boolean,
): PressAttackResponse => {
  if (!alreadyHeld) {
    observations.record(held.attack.runId, rigObservation("held", held));
  }
  return { status: "held", attackId: held.attack.attackId, holdPoint: held.holdPoint };
};

// 保留が効いていれば受付に届けずに止め、効いていなければそのまま受付へ届ける
export const pressAttack = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  { attackId, playerId, damage }: SubmitAttackRequest,
): Promise<PressAttackResponse | RunRefusal> => {
  const step: ExperimentStep = { action: "press", attackId, playerId, damage };
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  const stepsBeforePress = dependencies.experimentRig.executedStepsOf(runId);
  const attack: Attack = { runId, attackId, playerId, damage };
  rememberStep(dependencies, runId, step);
  dependencies.observations.record(runId, pressedObservation(attack));
  const holdPoint = armedHoldPointOf(stepsBeforePress, attackId);
  return holdPoint === undefined
    ? deliverToReception(dependencies, attack)
    : holdPressed(
        dependencies,
        { attack, holdPoint },
        pressedAttackOf(stepsBeforePress, attackId) !== undefined,
      );
};

const heldAttackOf = (steps: ExperimentStep[], runId: RunId, attackId: AttackId): HeldAttack => {
  const pressed = pressedAttackOf(steps, attackId);
  const holdPoint = armedHoldPointOf(steps, attackId);
  if (pressed === undefined || holdPoint === undefined) {
    throw new Error(`実行 ${runId} の攻撃 ${attackId} は保留中ではないため、解放できません`);
  }
  return { attack: { ...pressed, runId }, holdPoint };
};

const releaseStepOf = (attackIds: AttackId[]): ExperimentStep | undefined => {
  const [attackId, ...others] = attackIds;
  if (attackId === undefined) {
    return undefined;
  }
  return others.length === 0
    ? { action: "release", attackId }
    : { action: "releaseTogether", attackIds };
};

const deliveryOf = async (
  dependencies: WorldBossDependencies,
  { attack }: HeldAttack,
): Promise<ReleasedDelivery> => ({
  attackId: attack.attackId,
  playerId: attack.playerId,
  response: await deliverToReception(dependencies, attack),
});

// 全員の解放を記録してから届け始め、どの攻撃も他の攻撃の完了を待たない
export const releaseAttacks = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  attackIds: AttackId[],
): Promise<ReleaseAttacksResponse | RunRefusal> => {
  const step = releaseStepOf(attackIds);
  if (step === undefined) {
    return { status: "refused", problems: ["解放する攻撃がありません"] };
  }
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  const steps = dependencies.experimentRig.executedStepsOf(runId);
  const heldAttacks = attackIds.map((attackId) => heldAttackOf(steps, runId, attackId));
  rememberStep(dependencies, runId, step);
  heldAttacks.forEach((held) => {
    dependencies.observations.record(runId, rigObservation("released", held));
  });
  const deliveries = await Promise.all(heldAttacks.map((held) => deliveryOf(dependencies, held)));
  return { status: "released", deliveries };
};

// 決定打は保存先の勝者の記録から読む。まだ決定打が無ければ undefined
const storedDecisiveAttack = async (
  { store }: WorldBossDependencies,
  runId: RunId,
): Promise<Attack | undefined> => {
  const boss = await store.readBoss(runId);
  if (boss === undefined) {
    throw new Error("保存先にボス状態がありません");
  }
  if (boss.lastHit === null) {
    return undefined;
  }
  const decisive = await store.readAttackResult(runId, boss.lastHit.decisiveAttackId);
  if (decisive === undefined) {
    throw new Error(`決定打 ${boss.lastHit.decisiveAttackId} の結果が保存先にありません`);
  }
  return {
    runId,
    attackId: decisive.attackId,
    playerId: decisive.playerId,
    damage: decisive.damage,
  };
};

const resendStored = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
): Promise<PressAttackResponse> => {
  const decisive = await storedDecisiveAttack(dependencies, runId);
  if (decisive === undefined) {
    return { status: "refused", problems: ["決定打がまだ確定していないため、再送できません"] };
  }
  rememberStep(dependencies, runId, RESEND_DECISIVE_STEP);
  dependencies.observations.record(runId, pressedObservation(decisive));
  return deliverToReception(dependencies, decisive);
};

// 決定打になった攻撃を、同じ攻撃ID で端末からもう一度送る
export const resendDecisiveAttack = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
): Promise<PressAttackResponse | RunRefusal> => {
  const refusal = refusalOf(dependencies, runId, RESEND_DECISIVE_STEP);
  if (refusal !== undefined) {
    return refusal;
  }
  try {
    return await resendStored(dependencies, runId);
  } catch (error) {
    return failureOf(`実行 ${runId} の決定打の再送`, error);
  }
};
