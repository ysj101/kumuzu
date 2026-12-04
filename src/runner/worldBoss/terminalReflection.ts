import type { AttackId, RunId } from "../../domain/worldBoss/attack.ts";
import type { SubmitAttackRequest } from "../../domain/worldBoss/attackSubmission.ts";
import type {
  PressAttackResponse,
  ReleaseAttacksResponse,
  StepResult,
} from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import { playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";
import type { RunFailure } from "../../domain/worldBoss/run.ts";
import { runFailureReasonOf } from "../../domain/worldBoss/runFailureReason.ts";
import type { TerminalDisplay } from "../../domain/worldBoss/terminalDisplay.ts";
import { terminalReadingOf } from "../../domain/worldBoss/terminalDisplayLog.ts";
import {
  advanceTerminalDisplay,
  type TerminalReception,
} from "../../domain/worldBoss/terminalDisplayProgress.ts";
import {
  pressAttack,
  refusalOf,
  releaseAttacks,
  resendDecisiveAttack,
  type RunRefusal,
} from "./holdGate.ts";
import { readRunState, type WorldBossDependencies } from "./runManager.ts";

type RefreshTerminalsStep = Extract<ExperimentStep, { action: "refreshTerminals" }>;
type ReflectionOutcome = Extract<UnnumberedObservation, { point: "terminalReflected" }>["outcome"];

const reflectionObservation = (
  playerId: PlayerId,
  attackId: AttackId | null,
  outcome: ReflectionOutcome,
): UnnumberedObservation => ({
  point: "terminalReflected",
  source: "terminal",
  attackId,
  terminalPlayerId: playerId,
  outcome,
});

const attackIdOfReception = (reception: TerminalReception): AttackId | null =>
  reception.kind === "confirmedStateRead" ? null : reception.attackId;

// 端末が受け取ったものでその端末の表示を進め、見せた内容を観測記録に残す。知らない実行なら undefined
export const reflectOnTerminal = (
  { registry, observations }: Pick<WorldBossDependencies, "registry" | "observations">,
  runId: RunId,
  playerId: PlayerId,
  reception: TerminalReception,
): TerminalDisplay | undefined => {
  const run = registry.find(runId);
  if (run === undefined) {
    return undefined;
  }
  const shown = terminalReadingOf(run.initialHp, observations.read(runId), playerId).display;
  const display = advanceTerminalDisplay(shown, reception);
  const outcome: ReflectionOutcome = { status: "observed", response: display };
  observations.record(
    runId,
    reflectionObservation(playerId, attackIdOfReception(reception), outcome),
  );
  return display;
};

// 保留された攻撃は応答が返らないので、端末は送信中のまま。届いた攻撃は応答を見せる
const receptionAfterPress = (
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
      return { kind: "attackResponded", attackId, response };
  }
};

export const pressFromTerminal = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  submitted: SubmitAttackRequest,
): Promise<PressAttackResponse | RunRefusal> => {
  const response = await pressAttack(dependencies, runId, submitted);
  const reception = receptionAfterPress(submitted.attackId, response);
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
      reflectOnTerminal(dependencies, runId, playerId, {
        kind: "attackResponded",
        attackId,
        response,
      });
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
    reflectOnTerminal(dependencies, runId, playerId, {
      kind: "attackResponded",
      attackId,
      response,
    });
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

// 端末が確定状態を読み直して表示を進める。読めなければ表示は変えず、読めなかったことを観測記録に残す
export const refreshTerminals = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  step: RefreshTerminalsStep,
): Promise<StepResult | RunRefusal> => {
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  dependencies.experimentRig.remember(runId, step);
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
