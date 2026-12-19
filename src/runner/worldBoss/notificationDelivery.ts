import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { BossState } from "../../domain/worldBoss/bossState.ts";
import { confirmedStateUpdateOf } from "../../domain/worldBoss/confirmedStateUpdate.ts";
import { isNotificationHoldArmed } from "../../domain/worldBoss/executedSteps.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import type { PlayerId } from "../../domain/worldBoss/player.ts";
import type { TerminalDisplay } from "../../domain/worldBoss/terminalDisplay.ts";
import type { ConfirmedAttack } from "./confirmAttack.ts";
import { executionFor } from "./runExecution.ts";
import type { WorldBossDependencies } from "./runManager.ts";
import { reflectOnTerminal } from "./terminalShowing.ts";

export type NotificationDependencies = Pick<
  WorldBossDependencies,
  "registry" | "observations" | "experimentRig"
>;

// 配送は通知配送が行ったこと、保留は実験装置が行ったこととして、出所を分けて残す
const updateObservation = (
  point: "notificationDelivered" | "notificationHeld",
  playerId: PlayerId,
  update: BossState,
): UnnumberedObservation => ({
  point,
  source: point === "notificationDelivered" ? "notifier" : "experimentRig",
  attackId: null,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: update },
});

// 通知を端末へ届け、端末が見せた内容を残す。端末は、届いた通知が受け取り済みより新しいときだけ表示を進める
export const deliverToTerminal = (
  dependencies: NotificationDependencies,
  runId: RunId,
  playerId: PlayerId,
  update: BossState,
): TerminalDisplay | undefined => {
  dependencies.observations.record(
    runId,
    updateObservation("notificationDelivered", playerId, update),
  );
  return reflectOnTerminal(dependencies, runId, playerId, {
    kind: "confirmedStateNotified",
    state: update,
  });
};

// 確定状態が変わったら、通知で表示を作る実行に限り、各端末へ更新を届ける。
// 保留が効いている端末への通知は、配送せずに溜める
export const notifyConfirmedState = (
  dependencies: NotificationDependencies,
  runId: RunId,
  publisher: "reception" | "worker",
  confirmed: ConfirmedAttack,
): void => {
  const update = confirmedStateUpdateOf(confirmed);
  const execution = executionFor(dependencies, runId);
  if (update === null || execution?.display.method !== "notification") {
    return;
  }
  // AppSync Events の HP チャンネルを実行ごとに分け、図で接続された Lambda からのみ発行する。
  const source =
    publisher === "reception"
      ? execution.receptionNodeId
      : execution.mode === "async"
        ? execution.workerNodeId
        : undefined;
  if (source !== execution.display.publisherNodeId) {
    return;
  }
  const executedSteps = dependencies.experimentRig.executedStepsOf(runId);
  execution.display.subscribers.forEach((playerId) => {
    if (isNotificationHoldArmed(executedSteps, playerId)) {
      dependencies.observations.record(
        runId,
        updateObservation("notificationHeld", playerId, update),
      );
      return;
    }
    deliverToTerminal(dependencies, runId, playerId, update);
  });
};
