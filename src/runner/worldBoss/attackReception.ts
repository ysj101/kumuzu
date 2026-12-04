import type { Attack, RunId } from "../../domain/worldBoss/attack.ts";
import type {
  ObservationLogResponse,
  SubmitAttackRequest,
  SubmitAttackResponse,
} from "../../domain/worldBoss/attackSubmission.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import type { ObservationSource } from "../../domain/worldBoss/observationPoint.ts";
import type { RunFailure } from "../../domain/worldBoss/run.ts";
import { confirmAttack, type ConfirmedAttack } from "./confirmAttack.ts";
import {
  failureOf,
  type RunAlreadyEnded,
  type UnknownRun,
  type WorldBossDependencies,
} from "./runManager.ts";

type ConfirmationDependencies = Pick<WorldBossDependencies, "store" | "observations">;
type ReceptionDependencies = Pick<WorldBossDependencies, "store" | "observations" | "registry">;

const acceptedObservation = (attack: Attack): UnnumberedObservation => ({
  point: "accepted",
  source: "reception",
  attackId: attack.attackId,
  terminalPlayerId: attack.playerId,
  outcome: { status: "observed", response: null },
});

const confirmedObservation = (
  attack: Attack,
  { result }: ConfirmedAttack,
): UnnumberedObservation => ({
  point: "confirmed",
  source: "database",
  attackId: attack.attackId,
  terminalPlayerId: attack.playerId,
  outcome: { status: "observed", response: result },
});

const failureReasonOf = (failure: RunFailure): string =>
  failure.status === "emulatorUnreachable"
    ? `AWS Emulator に接続できません: ${failure.reason}`
    : failure.reason;

const failedConfirmationObservation = (
  attack: Attack,
  observer: ObservationSource,
  failure: RunFailure,
): UnnumberedObservation => ({
  point: "confirmed",
  source: observer,
  attackId: attack.attackId,
  terminalPlayerId: attack.playerId,
  outcome: { status: "failed", reason: failureReasonOf(failure) },
});

// 確定を試み、成功は保存先の事実として、失敗は observer が見た失敗として観測記録に残す
export const confirmAndRecord = async (
  { store, observations }: ConfirmationDependencies,
  attack: Attack,
  observer: ObservationSource,
): Promise<SubmitAttackResponse> => {
  try {
    const confirmed = await confirmAttack(store, attack);
    observations.record(attack.runId, confirmedObservation(attack, confirmed));
    return { status: "confirmed", ...confirmed };
  } catch (error) {
    const failure = failureOf(`実行 ${attack.runId} の攻撃 ${attack.attackId} の確定`, error);
    observations.record(attack.runId, failedConfirmationObservation(attack, observer, failure));
    return failure;
  }
};

// 受付に届いた攻撃を、確定結果を待って応答する（同期構成）
export const receiveAttack = async (
  dependencies: ReceptionDependencies,
  runId: RunId,
  submitted: SubmitAttackRequest,
): Promise<SubmitAttackResponse | UnknownRun | RunAlreadyEnded> => {
  const run = dependencies.registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  if (run.endedAt !== null) {
    return { status: "runEnded", run };
  }
  const attack: Attack = { ...submitted, runId };
  dependencies.observations.record(runId, acceptedObservation(attack));
  return confirmAndRecord(dependencies, attack, "reception");
};

// 終了した実行の観測記録も、実行部が覚えているあいだは読める
export const readObservations = (
  { registry, observations }: Pick<WorldBossDependencies, "registry" | "observations">,
  runId: RunId,
): ObservationLogResponse | UnknownRun => {
  const run = registry.find(runId);
  return run === undefined
    ? { status: "unknownRun", runId }
    : { status: "read", run, observations: observations.read(runId) };
};
