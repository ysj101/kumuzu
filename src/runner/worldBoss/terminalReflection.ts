import type { AttackId, RunId } from "../../domain/worldBoss/attack.ts";
import type {
  SubmitAttackRequest,
  SubmitAttackResponse,
} from "../../domain/worldBoss/attackSubmission.ts";
import type {
  PressAttackResponse,
  ReleaseAttacksResponse,
  StepResult,
} from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import { playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";
import type { RunFailure } from "../../domain/worldBoss/run.ts";
import { runFailureReasonOf } from "../../domain/worldBoss/runFailureReason.ts";
import type { TerminalReception } from "../../domain/worldBoss/terminalDisplayProgress.ts";
import { rememberStep } from "./experimentRig.ts";
import {
  pressAttack,
  refusalOf,
  releaseAttacks,
  resendDecisiveAttack,
  type RunRefusal,
} from "./holdGate.ts";
import { inapplicableReasonFor, usesNotification } from "./runExecution.ts";
import { readRunState, type WorldBossDependencies } from "./runManager.ts";
import {
  reflectionObservation,
  reflectOnTerminal,
  type ReflectionOutcome,
} from "./terminalShowing.ts";

type RefreshTerminalsStep = Extract<ExperimentStep, { action: "refreshTerminals" }>;

// 通知で表示を作る実行では、応答から攻撃の状態だけを受け取る。表示HP とバージョンは、届いた通知だけで進める
const responseReceptionOf = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  attackId: AttackId,
  response: SubmitAttackResponse,
): TerminalReception => ({
  kind: usesNotification(dependencies, runId) ? "attackStatusResponded" : "attackResponded",
  attackId,
  response,
});

// 保留された攻撃は応答が返らないので、端末は送信中のまま。届いた攻撃は応答を見せる
const receptionAfterPress = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  attackId: AttackId,
  response: PressAttackResponse | RunRefusal,
): TerminalReception | undefined => {
  switch (response.status) {
    case "unknownRun":
    case "runEnded":
    case "refused":
      return undefined;
    case "held":
      return { kind: "attackPressed", attackId };
    default:
      return responseReceptionOf(dependencies, runId, attackId, response);
  }
};

export const pressFromTerminal = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  submitted: SubmitAttackRequest,
): Promise<PressAttackResponse | RunRefusal> => {
  const response = await pressAttack(dependencies, runId, submitted);
  const reception = receptionAfterPress(dependencies, runId, submitted.attackId, response);
  if (reception !== undefined) {
    reflectOnTerminal(dependencies, runId, submitted.playerId, reception);
  }
  return response;
};

// 解放で受付に届いた攻撃の応答を、押した端末に見せる
export const releaseToTerminals = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  attackIds: AttackId[],
): Promise<ReleaseAttacksResponse | RunRefusal> => {
  const released = await releaseAttacks(dependencies, runId, attackIds);
  if (released.status === "released") {
    released.deliveries.forEach(({ attackId, playerId, response }) => {
      const reception = responseReceptionOf(dependencies, runId, attackId, response);
      reflectOnTerminal(dependencies, runId, playerId, reception);
    });
  }
  return released;
};

// 再送に確定結果が返ったときだけ、どの端末の攻撃かが分かる
export const resendDecisiveFromTerminal = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
): Promise<PressAttackResponse | RunRefusal> => {
  const response = await resendDecisiveAttack(dependencies, runId);
  if (response.status === "confirmed") {
    const { attackId, playerId } = response.result;
    const reception = responseReceptionOf(dependencies, runId, attackId, response);
    reflectOnTerminal(dependencies, runId, playerId, reception);
  }
  return response;
};

const playerIdsOf = (step: RefreshTerminalsStep): PlayerId[] =>
  step.playerIds ?? [...playerIdSchema.options];

const recordFailedRefresh = (
  { observations }: WorldBossDependencies,
  runId: RunId,
  step: RefreshTerminalsStep,
  failure: RunFailure,
): void => {
  const outcome: ReflectionOutcome = { status: "failed", reason: runFailureReasonOf(failure) };
  playerIdsOf(step).forEach((playerId) => {
    observations.record(runId, reflectionObservation(playerId, null, outcome));
  });
};

// 端末が確定状態を読み直して表示を進める。読めなければ表示は変えず、読めなかったことを観測記録に残す。
// 通知で表示を作る実行では、端末は読み直さない。手順としては覚え、表示も観測も変えずに適用不能と返す
export const refreshTerminals = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  step: RefreshTerminalsStep,
): Promise<StepResult | RunRefusal> => {
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  rememberStep(dependencies, runId, step);
  const reason = inapplicableReasonFor(dependencies, runId, step);
  if (reason !== null) {
    return { status: "notApplicable", reason };
  }
  const read = await readRunState(dependencies, runId);
  if (read.status === "unknownRun" || read.status === "runEnded") {
    return read;
  }
  if (read.status !== "read") {
    recordFailedRefresh(dependencies, runId, step, read);
    return read;
  }
  const reception: TerminalReception = { kind: "confirmedStateRead", confirmed: read.confirmed };
  const displays = playerIdsOf(step).flatMap(
    (playerId) => reflectOnTerminal(dependencies, runId, playerId, reception) ?? [],
  );
  return { status: "terminalsRefreshed", displays };
};
