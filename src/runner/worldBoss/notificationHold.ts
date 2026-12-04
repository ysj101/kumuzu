import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { RefusedOperation } from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import type {
  HoldNotificationsResponse,
  NotificationStatusResponse,
  ReleaseNotificationsResponse,
} from "../../domain/worldBoss/notificationControl.ts";
import {
  pendingNotificationsOf,
  terminalNotificationStatusesOf,
} from "../../domain/worldBoss/notificationLog.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import type { PlayerId } from "../../domain/worldBoss/player.ts";
import { NOTIFICATION_HOLD_NOT_APPLICABLE_REASON } from "../../domain/worldBoss/stepApplicability.ts";
import { terminalReadingOf } from "../../domain/worldBoss/terminalDisplayLog.ts";
import { rememberStep } from "./experimentRig.ts";
import { refusalOf, type RunRefusal } from "./holdGate.ts";
import { deliverToTerminal } from "./notificationDelivery.ts";
import { inapplicableReasonFor, usesNotification } from "./runExecution.ts";
import type { WorldBossDependencies } from "./runManager.ts";

type NotApplicable = { status: "notApplicable"; reason: string };
type NotificationStep = Extract<
  ExperimentStep,
  { action: "holdNotifications" | "releaseNotifications" }
>;

const holdArmedObservation = (playerId: PlayerId): UnnumberedObservation => ({
  point: "notificationHoldArmed",
  source: "experimentRig",
  attackId: null,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: null },
});

const releasedObservation = (
  playerId: PlayerId,
  releasedVersions: number[],
): UnnumberedObservation => ({
  point: "notificationReleased",
  source: "experimentRig",
  attackId: null,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: { releasedVersions } },
});

// 手順としては覚える（別の構成に流し直せるように）。通知で表示を作らない実行では、状態も観測も変えない
const rememberedIfApplicable = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  step: NotificationStep,
): NotApplicable | RunRefusal | RefusedOperation | null => {
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  rememberStep(dependencies, runId, step);
  const reason = inapplicableReasonFor(dependencies, runId, step);
  return reason === null ? null : { status: "notApplicable", reason };
};

// 仕掛けたあと、その端末への通知は、解放するまで配送されずに溜まる
export const holdNotifications = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  playerId: PlayerId,
): HoldNotificationsResponse | RunRefusal => {
  const settled = rememberedIfApplicable(dependencies, runId, {
    action: "holdNotifications",
    playerId,
  });
  if (settled !== null) {
    return settled;
  }
  dependencies.observations.record(runId, holdArmedObservation(playerId));
  return { status: "notificationHoldArmed", playerId };
};

// 保留を解き、溜まっていた通知を溜まった順に届ける。解いたあとの通知は、そのまま届く
export const releaseNotifications = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  playerId: PlayerId,
): ReleaseNotificationsResponse | RunRefusal => {
  const settled = rememberedIfApplicable(dependencies, runId, {
    action: "releaseNotifications",
    playerId,
  });
  if (settled !== null) {
    return settled;
  }
  const { observations, registry } = dependencies;
  const run = registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  const pending = pendingNotificationsOf(observations.read(runId), playerId);
  const releasedVersions = pending.map((update) => update.stateVersion);
  observations.record(runId, releasedObservation(playerId, releasedVersions));
  pending.forEach((update) => deliverToTerminal(dependencies, runId, playerId, update));
  const { display } = terminalReadingOf(run.initialHp, observations.read(runId), playerId);
  return { status: "notificationsReleased", playerId, deliveredUpdates: pending, display };
};

// 端末ごとの、通知の保留が効いているかと、溜まっている通知
export const readNotificationStatus = (
  dependencies: Pick<WorldBossDependencies, "registry" | "observations" | "experimentRig">,
  runId: RunId,
): NotificationStatusResponse | RunRefusal => {
  const run = dependencies.registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  if (run.endedAt !== null) {
    return { status: "runEnded", run };
  }
  if (!usesNotification(dependencies, runId)) {
    return { status: "notApplicable", reason: NOTIFICATION_HOLD_NOT_APPLICABLE_REASON };
  }
  const terminals = terminalNotificationStatusesOf(
    dependencies.experimentRig.executedStepsOf(runId),
    dependencies.observations.read(runId),
  );
  return { status: "read", terminals };
};
