import type { Attack, RunId } from "../../domain/worldBoss/attack.ts";
import type {
  AttackConfirmedResponse,
  ObservationLogResponse,
  SubmitAttackRequest,
  SubmitAttackResponse,
} from "../../domain/worldBoss/attackSubmission.ts";
import {
  resolveConfiguration,
  type ResolvedExecution,
} from "../../domain/worldBoss/configurationResolution.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import type { ObservationSource } from "../../domain/worldBoss/observationPoint.ts";
import type { RunFailure, WorldBossRun } from "../../domain/worldBoss/run.ts";
import { confirmAttack, type ConfirmedAttack } from "./confirmAttack.ts";
import { notifyConfirmedState } from "./notificationDelivery.ts";
import {
  failureOf,
  type RunAlreadyEnded,
  type UnknownRun,
  type WorldBossDependencies,
} from "./runManager.ts";

// registry と experimentRig は、確定を各端末へ通知するかと、通知を保留するかを決めるために要る
export type ConfirmationDependencies = Pick<
  WorldBossDependencies,
  "store" | "observations" | "registry" | "experimentRig"
>;
type ReceptionDependencies = ConfirmationDependencies & Pick<WorldBossDependencies, "asyncPath">;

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

const confirmedOrFailure = async (
  { store }: ConfirmationDependencies,
  attack: Attack,
): Promise<ConfirmedAttack | RunFailure> => {
  try {
    return await confirmAttack(store, attack);
  } catch (error) {
    return failureOf(`実行 ${attack.runId} の攻撃 ${attack.attackId} の確定`, error);
  }
};

// 確定を試み、成功は保存先の事実として、失敗は observer が見た失敗として観測記録に残す。
// 確定状態が変わったら、通知で表示を作る実行では、通知配送が各端末へ届ける
export const confirmAndRecord = async (
  dependencies: ConfirmationDependencies,
  attack: Attack,
  observer: ObservationSource,
): Promise<AttackConfirmedResponse | RunFailure> => {
  const { observations } = dependencies;
  const confirmed = await confirmedOrFailure(dependencies, attack);
  if ("status" in confirmed) {
    observations.record(attack.runId, failedConfirmationObservation(attack, observer, confirmed));
    return confirmed;
  }
  // 確定の観測と通知の配送のあいだで待たない。確定の観測を待っていた手順が、配送より先に進まないようにする
  observations.record(attack.runId, confirmedObservation(attack, confirmed));
  notifyConfirmedState(dependencies, attack.runId, confirmed);
  return { status: "confirmed", ...confirmed };
};

type EnqueuedOutcome = Extract<UnnumberedObservation, { point: "enqueued" }>["outcome"];

const enqueuedObservation = (attack: Attack, outcome: EnqueuedOutcome): UnnumberedObservation => ({
  point: "enqueued",
  source: outcome.status === "observed" ? "sqs" : "reception",
  attackId: attack.attackId,
  terminalPlayerId: attack.playerId,
  outcome,
});

// キューへの登録までで応答し、確定は待たない。登録できなければ、受付済みにしない
const enqueueAndRecord = async (
  { asyncPath, observations }: ReceptionDependencies,
  attack: Attack,
): Promise<SubmitAttackResponse> => {
  const { runId, attackId } = attack;
  try {
    const { messageId } = await asyncPath.enqueue(attack);
    const outcome: EnqueuedOutcome = { status: "observed", response: { messageId } };
    observations.record(runId, enqueuedObservation(attack, outcome));
    return { status: "accepted", attackId, messageId };
  } catch (error) {
    const failure = failureOf(`実行 ${runId} の攻撃 ${attackId} のキューへの登録`, error);
    const outcome: EnqueuedOutcome = { status: "failed", reason: failureReasonOf(failure) };
    observations.record(runId, enqueuedObservation(attack, outcome));
    return failure;
  }
};

type ReceptionHandler = (
  dependencies: ReceptionDependencies,
  attack: Attack,
) => Promise<SubmitAttackResponse>;

// 受付に届いたあとの処理は、実行の構成から解決した実行の形で決まる
const RECEPTION_HANDLER: Record<ResolvedExecution["mode"], ReceptionHandler> = {
  sync: (dependencies, attack) => confirmAndRecord(dependencies, attack, "reception"),
  async: enqueueAndRecord,
};

// 開始時に検証した構成なので、解決できないのは実行の記録が壊れているときだけ
const handlerOf = (run: WorldBossRun): ReceptionHandler | RunFailure => {
  const resolution = resolveConfiguration(run.configuration);
  if (resolution.status === "resolved") {
    return RECEPTION_HANDLER[resolution.execution.mode];
  }
  const messages = resolution.problems.map((problem) => problem.message).join(" / ");
  const reason = `実行 ${run.runId} の構成から実行先を解決できません: ${messages}`;
  return { status: "failed", reason };
};

// 受付に届いた攻撃を、その実行に付いた構成の版に従って処理する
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
  const handler = handlerOf(run);
  if (typeof handler !== "function") {
    return handler;
  }
  const attack: Attack = { ...submitted, runId };
  dependencies.observations.record(runId, acceptedObservation(attack));
  return handler(dependencies, attack);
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
