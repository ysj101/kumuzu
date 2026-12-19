import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import type { SubmitAttackRequest } from "../src/domain/worldBoss/attackSubmission.ts";
import type { BossState } from "../src/domain/worldBoss/bossState.ts";
import { ATTACK_DAMAGE } from "../src/domain/worldBoss/challenge.ts";
import type { ReferenceConfiguration } from "../src/domain/worldBoss/experimentExpectation.ts";
import type { ObservationLog } from "../src/domain/worldBoss/observationEvent.ts";
import type { PlayerId } from "../src/domain/worldBoss/player.ts";
import {
  NOTIFICATION_HOLD_NOT_APPLICABLE_REASON,
  REFRESH_NOT_APPLICABLE_REASON,
} from "../src/domain/worldBoss/stepApplicability.ts";
import type { TerminalDisplay } from "../src/domain/worldBoss/terminalDisplay.ts";
import { terminalReadingOf } from "../src/domain/worldBoss/terminalDisplayLog.ts";
import { initialTerminalDisplayOf } from "../src/domain/worldBoss/terminalDisplayProgress.ts";
import {
  deliverToTerminal,
  notifyConfirmedState,
} from "../src/runner/worldBoss/notificationDelivery.ts";
import {
  holdNotifications,
  readNotificationStatus,
  releaseNotifications,
} from "../src/runner/worldBoss/notificationHold.ts";
import { observeConfirmedState, runProcedure } from "../src/runner/worldBoss/procedureRunner.ts";
import { endRun, type WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import {
  pressFromTerminal,
  refreshTerminals,
  resendDecisiveFromTerminal,
} from "../src/runner/worldBoss/terminalReflection.ts";
import { startedAsyncExperiment } from "./world_boss_async_harness.ts";
import { ASYNC_NOTIFIED_CONFIGURATION } from "./world_boss_configuration_fixtures.ts";
import {
  AOI_ATTACK,
  observedFactsOf,
  REN_ATTACK,
  startedExperiment,
  storedSnapshot,
} from "./world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E4_AOI_DISPLAY_AFTER_RELEASE,
  E4_AOI_DISPLAY_WHILE_HELD,
  E4_CONFIRMED,
  E4_DELAYED_DISPLAY,
  E4_REFERENCE_NOTIFIED_LOG,
  E4_REFERENCE_NOTIFIED_STEP_STATUSES,
  E4_REFERENCE_SYNC_LOG,
  E4_REFERENCE_SYNC_STEP_STATUSES,
  E4_REN_DISPLAY,
  E4_STATE_UPDATE,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";

const INITIAL_HP = 3;
const OBSERVATION_WAIT_LIMIT_MS = 1000;
const REN_SECOND_ATTACK: SubmitAttackRequest = {
  attackId: "attack-ren-2",
  playerId: "ren",
  damage: ATTACK_DAMAGE,
};
const VERSION_1: BossState = { confirmedHp: 2, stateVersion: 1, lastHit: null };
const VERSION_2: BossState = { confirmedHp: 1, stateVersion: 2, lastHit: null };
const NOT_APPLICABLE = { status: "notApplicable", reason: NOTIFICATION_HOLD_NOT_APPLICABLE_REASON };

const notifiedExperiment = (initialHp = INITIAL_HP) =>
  startedExperiment(initialHp, {}, "referenceNotified");

const displayOf = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  playerId: PlayerId,
  initialHp = INITIAL_HP,
): TerminalDisplay =>
  terminalReadingOf(initialHp, dependencies.observations.read(runId), playerId).display;

const shownOf = (display: TerminalDisplay): [number, number] => [
  display.displayedHp,
  display.lastReceivedVersion,
];

const pointsOf = (log: ObservationLog): unknown[] =>
  log.map((event) => [event.point, event.source, event.terminalPlayerId]);

const notificationPointsOf = (log: ObservationLog): unknown[] =>
  pointsOf(log.filter((event) => event.point.startsWith("notification")));

test("AppSync Eventsは構成図で接続したLambdaからの更新だけを配信する", async () => {
  const { dependencies, runId } = await notifiedExperiment();
  const confirmed = await pressFromTerminal(dependencies, runId, REN_ATTACK);
  assert.equal(confirmed.status, "confirmed");
  const before = dependencies.observations.read(runId).length;
  notifyConfirmedState(dependencies, runId, "worker", confirmed);
  assert.equal(dependencies.observations.read(runId).length, before);
});

test("通知の構成では、確定のたびに通知配送が二人の端末へ更新を届け、端末が見せた内容が残る", async () => {
  const { dependencies, runId } = await notifiedExperiment();

  const response = await pressFromTerminal(dependencies, runId, REN_ATTACK);

  assert.equal(response.status, "confirmed");
  const log = dependencies.observations.read(runId);
  assert.deepEqual(pointsOf(log), [
    ["pressed", "terminal", "ren"],
    ["accepted", "reception", "ren"],
    ["confirmed", "database", "ren"],
    ["notificationDelivered", "notifier", "aoi"],
    ["terminalReflected", "terminal", "aoi"],
    ["notificationDelivered", "notifier", "ren"],
    ["terminalReflected", "terminal", "ren"],
    ["terminalReflected", "terminal", "ren"],
  ]);
  assert.deepEqual(
    log.flatMap((event) =>
      event.point === "notificationDelivered" && event.outcome.status === "observed"
        ? [event.outcome.response]
        : [],
    ),
    [VERSION_1, VERSION_1],
  );
  assert.deepEqual(displayOf(dependencies, runId, "aoi"), {
    playerId: "aoi",
    displayedHp: 2,
    lastReceivedVersion: 1,
    attacks: [],
  });
  assert.deepEqual(displayOf(dependencies, runId, "ren"), {
    playerId: "ren",
    displayedHp: 2,
    lastReceivedVersion: 1,
    attacks: [{ attackId: REN_ATTACK_ID, status: "hitConfirmed" }],
  });
});

test("読直しの構成では、同期でも非同期でも、確定しても通知を配らない", async () => {
  const sync = await startedExperiment(INITIAL_HP);
  const async = await startedAsyncExperiment(INITIAL_HP);

  await pressFromTerminal(sync.dependencies, sync.runId, REN_ATTACK);
  await pressFromTerminal(async.dependencies, async.runId, REN_ATTACK);
  await async.dependencies.asyncPath.runNextCycle(async.runId);

  for (const { dependencies, runId } of [sync, async]) {
    const log = dependencies.observations.read(runId);
    assert.ok(log.some((event) => event.point === "confirmed"));
    assert.deepEqual(notificationPointsOf(log), []);
    assert.deepEqual(
      displayOf(dependencies, runId, "aoi"),
      initialTerminalDisplayOf("aoi", INITIAL_HP),
    );
  }
});

test("保留を仕掛けた端末への通知は配送されずに溜まり、もう一人には届く", async () => {
  const { dependencies, runId } = await notifiedExperiment();

  const armed = holdNotifications(dependencies, runId, "aoi");
  await pressFromTerminal(dependencies, runId, REN_ATTACK);

  assert.deepEqual(armed, { status: "notificationHoldArmed", playerId: "aoi" });
  assert.deepEqual(notificationPointsOf(dependencies.observations.read(runId)), [
    ["notificationHoldArmed", "experimentRig", "aoi"],
    ["notificationHeld", "experimentRig", "aoi"],
    ["notificationDelivered", "notifier", "ren"],
  ]);
  assert.deepEqual(
    displayOf(dependencies, runId, "aoi"),
    initialTerminalDisplayOf("aoi", INITIAL_HP),
  );
  assert.deepEqual(shownOf(displayOf(dependencies, runId, "ren")), [2, 1]);
  assert.deepEqual(readNotificationStatus(dependencies, runId), {
    status: "read",
    terminals: [
      { playerId: "aoi", holding: true, pendingUpdates: [VERSION_1] },
      { playerId: "ren", holding: false, pendingUpdates: [] },
    ],
  });
});

test("解放すると、溜まっていた通知が溜まった順に届き、表示が最新のバージョンに収束する", async () => {
  const { dependencies, runId } = await notifiedExperiment();
  holdNotifications(dependencies, runId, "aoi");
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  await pressFromTerminal(dependencies, runId, REN_SECOND_ATTACK);
  const countBeforeRelease = dependencies.observations.read(runId).length;

  const released = releaseNotifications(dependencies, runId, "aoi");

  const expected = { playerId: "aoi", displayedHp: 1, lastReceivedVersion: 2, attacks: [] };
  assert.deepEqual(released, {
    status: "notificationsReleased",
    playerId: "aoi",
    deliveredUpdates: [VERSION_1, VERSION_2],
    display: expected,
  });
  const afterRelease = dependencies.observations.read(runId).slice(countBeforeRelease);
  assert.deepEqual(observedFactsOf(afterRelease), [
    [
      "notificationReleased",
      "experimentRig",
      null,
      "aoi",
      { status: "observed", response: { releasedVersions: [1, 2] } },
    ],
    ["notificationDelivered", "notifier", null, "aoi", { status: "observed", response: VERSION_1 }],
    [
      "terminalReflected",
      "terminal",
      null,
      "aoi",
      { status: "observed", response: { ...expected, displayedHp: 2, lastReceivedVersion: 1 } },
    ],
    ["notificationDelivered", "notifier", null, "aoi", { status: "observed", response: VERSION_2 }],
    ["terminalReflected", "terminal", null, "aoi", { status: "observed", response: expected }],
  ]);
  assert.deepEqual(readNotificationStatus(dependencies, runId), {
    status: "read",
    terminals: [
      { playerId: "aoi", holding: false, pendingUpdates: [] },
      { playerId: "ren", holding: false, pendingUpdates: [] },
    ],
  });
});

test("解放したあとの通知はそのまま届き、もう一度保留すると、そのあとの通知だけが溜まる", async () => {
  const { dependencies, runId } = await notifiedExperiment();
  holdNotifications(dependencies, runId, "aoi");
  releaseNotifications(dependencies, runId, "aoi");

  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const afterFirst = displayOf(dependencies, runId, "aoi");
  holdNotifications(dependencies, runId, "aoi");
  await pressFromTerminal(dependencies, runId, REN_SECOND_ATTACK);
  const whileHeld = displayOf(dependencies, runId, "aoi");
  const released = releaseNotifications(dependencies, runId, "aoi");

  assert.deepEqual(shownOf(afterFirst), [2, 1]);
  assert.deepEqual(shownOf(whileHeld), [2, 1]);
  assert.equal(released.status === "notificationsReleased" && released.deliveredUpdates.length, 1);
  assert.deepEqual(shownOf(displayOf(dependencies, runId, "aoi")), [1, 2]);
});

test("溜まっている通知が無い解放は、何も届けず、表示を変えない", async () => {
  const { dependencies, runId } = await notifiedExperiment();
  holdNotifications(dependencies, runId, "ren");

  const released = releaseNotifications(dependencies, runId, "ren");

  assert.deepEqual(released, {
    status: "notificationsReleased",
    playerId: "ren",
    deliveredUpdates: [],
    display: initialTerminalDisplayOf("ren", INITIAL_HP),
  });
  assert.deepEqual(notificationPointsOf(dependencies.observations.read(runId)), [
    ["notificationHoldArmed", "experimentRig", "ren"],
    ["notificationReleased", "experimentRig", "ren"],
  ]);
});

test("新しい通知のあとに古いバージョンの通知が届いても、端末の表示は巻き戻らない", async () => {
  const { dependencies, runId } = await notifiedExperiment();
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  await pressFromTerminal(dependencies, runId, REN_SECOND_ATTACK);
  const beforeLateArrival = displayOf(dependencies, runId, "aoi");

  const shown = deliverToTerminal(dependencies, runId, "aoi", VERSION_1);

  assert.deepEqual(shownOf(beforeLateArrival), [1, 2]);
  assert.deepEqual(shown, beforeLateArrival);
  assert.deepEqual(displayOf(dependencies, runId, "aoi"), beforeLateArrival);
  assert.deepEqual(notificationPointsOf(dependencies.observations.read(runId)).at(-1), [
    "notificationDelivered",
    "notifier",
    "aoi",
  ]);
});

test("通知の構成の端末は、自分の攻撃の応答では攻撃の状態だけを進め、表示HP は通知が届くまで変えない", async () => {
  const { dependencies, runId } = await notifiedExperiment();
  holdNotifications(dependencies, runId, "ren");

  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const whileHeld = displayOf(dependencies, runId, "ren");
  releaseNotifications(dependencies, runId, "ren");

  assert.deepEqual(whileHeld, {
    playerId: "ren",
    displayedHp: INITIAL_HP,
    lastReceivedVersion: 0,
    attacks: [{ attackId: REN_ATTACK_ID, status: "hitConfirmed" }],
  });
  assert.deepEqual(displayOf(dependencies, runId, "ren"), {
    ...whileHeld,
    displayedHp: 2,
    lastReceivedVersion: 1,
  });
});

test("討伐後の不成立と決定打の再送は、確定状態を変えないので通知を出さない", async () => {
  const { dependencies, runId } = await notifiedExperiment(1);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const deliveredCount = notificationPointsOf(dependencies.observations.read(runId)).length;

  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  await resendDecisiveFromTerminal(dependencies, runId);

  assert.equal(notificationPointsOf(dependencies.observations.read(runId)).length, deliveredCount);
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), {
    playerId: "aoi",
    displayedHp: 0,
    lastReceivedVersion: 1,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "rejectedAfterDefeat" }],
  });
});

test("通知の保留中に確定状態を読み出しても、端末の表示は変わらず、端末反映も残らない", async () => {
  const { dependencies, runId } = await notifiedExperiment(1);
  holdNotifications(dependencies, runId, "aoi");
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const reflectedBefore = dependencies.observations
    .read(runId)
    .filter((event) => event.point === "terminalReflected").length;

  const read = await observeConfirmedState(dependencies, runId);

  assert.deepEqual(read, { status: "confirmedStateRead", confirmed: E4_CONFIRMED });
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), E4_AOI_DISPLAY_WHILE_HELD);
  assert.deepEqual(displayOf(dependencies, runId, "ren", 1), E4_REN_DISPLAY);
  assert.equal(
    dependencies.observations.read(runId).filter((event) => event.point === "terminalReflected")
      .length,
    reflectedBefore,
  );
  assert.deepEqual(readNotificationStatus(dependencies, runId), {
    status: "read",
    terminals: [
      { playerId: "aoi", holding: true, pendingUpdates: [E4_STATE_UPDATE] },
      { playerId: "ren", holding: false, pendingUpdates: [] },
    ],
  });
});

test("通知の構成の実行では、表示の更新は適用不能で、表示も観測も変えず、手順としては覚える", async () => {
  const { dependencies, runId } = await notifiedExperiment(1);
  holdNotifications(dependencies, runId, "aoi");
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const logBefore = dependencies.observations.read(runId);

  const refreshed = await refreshTerminals(dependencies, runId, {
    action: "refreshTerminals",
    playerIds: ["aoi"],
  });

  assert.deepEqual(refreshed, { status: "notApplicable", reason: REFRESH_NOT_APPLICABLE_REASON });
  assert.match(REFRESH_NOT_APPLICABLE_REASON, /通知の構成.*表示の更新は適用できません/);
  assert.deepEqual(dependencies.observations.read(runId), logBefore);
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), E4_AOI_DISPLAY_WHILE_HELD);
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId).at(-1), {
    action: "refreshTerminals",
    playerIds: ["aoi"],
  });
});

test("読直しの構成の実行では、通知の保留と解放は適用不能で、観測を変えず、手順としては覚える", async () => {
  const { dependencies, runId } = await startedExperiment(1);

  const held = holdNotifications(dependencies, runId, "aoi");
  const status = readNotificationStatus(dependencies, runId);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const logBeforeRelease = dependencies.observations.read(runId);
  const released = releaseNotifications(dependencies, runId, "aoi");

  assert.deepEqual([held, status, released], [NOT_APPLICABLE, NOT_APPLICABLE, NOT_APPLICABLE]);
  assert.match(NOTIFICATION_HOLD_NOT_APPLICABLE_REASON, /読直しの構成.*適用できません/);
  assert.deepEqual(dependencies.observations.read(runId), logBeforeRelease);
  assert.deepEqual(notificationPointsOf(logBeforeRelease), []);
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), [
    { action: "holdNotifications", playerId: "aoi" },
    { action: "press", ...REN_ATTACK },
    { action: "releaseNotifications", playerId: "aoi" },
  ]);
});

test("保留中の二重の保留と、保留していない端末の解放は、何も行わずに拒否する", async () => {
  const references: ReferenceConfiguration[] = ["referenceNotified", "referenceSync"];
  for (const reference of references) {
    const { dependencies, runId } = await startedExperiment(INITIAL_HP, {}, reference);
    holdNotifications(dependencies, runId, "aoi");
    const logBefore = dependencies.observations.read(runId);
    const stepsBefore = dependencies.experimentRig.executedStepsOf(runId);

    const heldAgain = holdNotifications(dependencies, runId, "aoi");
    const releasedOther = releaseNotifications(dependencies, runId, "ren");

    assert.deepEqual(heldAgain, {
      status: "refused",
      problems: ["アオイへの通知は、すでに保留しています"],
    });
    assert.deepEqual(releasedOther, {
      status: "refused",
      problems: ["レンへの通知は保留していないので、解放できません"],
    });
    assert.deepEqual(dependencies.observations.read(runId), logBefore);
    assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), stepsBefore);
  }
});

test("知らない実行と終了した実行では、通知の保留・解放・状態の読出しを行わない", async () => {
  const { dependencies, runId } = await notifiedExperiment();
  const unknown = { status: "unknownRun", runId: "run-unknown" };

  assert.deepEqual(holdNotifications(dependencies, "run-unknown", "aoi"), unknown);
  assert.deepEqual(releaseNotifications(dependencies, "run-unknown", "aoi"), unknown);
  assert.deepEqual(readNotificationStatus(dependencies, "run-unknown"), unknown);

  await endRun(dependencies, runId);

  assert.equal(holdNotifications(dependencies, runId, "aoi").status, "runEnded");
  assert.equal(releaseNotifications(dependencies, runId, "aoi").status, "runEnded");
  assert.equal(readNotificationStatus(dependencies, runId).status, "runEnded");
  assert.deepEqual(dependencies.observations.read(runId), []);
});

test("非同期の構成でも、集計ワーカーの確定で通知が出て、保留した端末への通知は解放まで溜まる", async () => {
  const { dependencies, runId } = await startedAsyncExperiment(INITIAL_HP, {
    configuration: ASYNC_NOTIFIED_CONFIGURATION,
  });
  holdNotifications(dependencies, runId, "aoi");

  const response = await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const acceptedDisplay = displayOf(dependencies, runId, "ren");
  const cycle = await dependencies.asyncPath.runNextCycle(runId);

  assert.equal(response.status, "accepted");
  assert.equal(cycle, "processed");
  assert.deepEqual(acceptedDisplay, {
    playerId: "ren",
    displayedHp: INITIAL_HP,
    lastReceivedVersion: 0,
    attacks: [{ attackId: REN_ATTACK_ID, status: "accepted" }],
  });
  assert.deepEqual(pointsOf(dependencies.observations.read(runId)).slice(-4), [
    ["confirmed", "database", "ren"],
    ["notificationHeld", "experimentRig", "aoi"],
    ["notificationDelivered", "notifier", "ren"],
    ["terminalReflected", "terminal", "ren"],
  ]);
  assert.deepEqual(displayOf(dependencies, runId, "ren"), {
    ...acceptedDisplay,
    displayedHp: 2,
    lastReceivedVersion: 1,
  });
  assert.deepEqual(shownOf(displayOf(dependencies, runId, "aoi")), [INITIAL_HP, 0]);

  releaseNotifications(dependencies, runId, "aoi");

  assert.deepEqual(shownOf(displayOf(dependencies, runId, "aoi")), [2, 1]);
});

test("非同期の構成で再配信された攻撃は、確定が一度だけなので、通知も一度だけ出る", async () => {
  const experiment = await startedAsyncExperiment(INITIAL_HP, {
    configuration: ASYNC_NOTIFIED_CONFIGURATION,
    gatewayOver: (gateway) => ({
      ...gateway,
      deleteMessage: async () => {
        throw new Error("削除できません");
      },
    }),
  });
  const { dependencies, runId, gateway, queueUrl } = experiment;
  await pressFromTerminal(dependencies, runId, REN_ATTACK);

  await dependencies.asyncPath.runNextCycle(runId);
  gateway.expireVisibility(queueUrl);
  await dependencies.asyncPath.runNextCycle(runId);

  const log = dependencies.observations.read(runId);
  assert.equal(log.filter((event) => event.point === "confirmed").length, 2);
  assert.deepEqual(notificationPointsOf(log), [
    ["notificationDelivered", "notifier", "aoi"],
    ["notificationDelivered", "notifier", "ren"],
  ]);
});

test("手順の実行: E4 — 通知の構成では、保留中にアオイだけ HP1 のままで、解放で収束する", async () => {
  const { procedure } = E4_DELAYED_DISPLAY;
  const { dependencies, runId } = await notifiedExperiment(procedure.initialHp);

  const outcome = await runProcedure(dependencies, runId, procedure);

  assert.equal(outcome.status, "completed");
  assert.deepEqual(
    outcome.status === "completed" && outcome.reports.map((report) => report.result.status),
    E4_REFERENCE_NOTIFIED_STEP_STATUSES,
  );
  assert.deepEqual(
    observedFactsOf(dependencies.observations.read(runId)),
    observedFactsOf(E4_REFERENCE_NOTIFIED_LOG),
  );
  assert.deepEqual(await storedSnapshot(dependencies, runId), E4_CONFIRMED);
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), E4_AOI_DISPLAY_AFTER_RELEASE);
  assert.deepEqual(displayOf(dependencies, runId, "ren", 1), E4_REN_DISPLAY);
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), procedure.steps);
});

test("手順の実行: E4 — 読直しの構成では、通知の保留と解放が適用不能で、アオイは HP1 のまま", async () => {
  const { procedure } = E4_DELAYED_DISPLAY;
  const { dependencies, runId } = await startedExperiment(procedure.initialHp);

  const outcome = await runProcedure(dependencies, runId, procedure);

  assert.equal(outcome.status, "completed");
  assert.deepEqual(
    outcome.status === "completed" && outcome.reports.map((report) => report.result.status),
    E4_REFERENCE_SYNC_STEP_STATUSES,
  );
  assert.deepEqual(
    observedFactsOf(dependencies.observations.read(runId)),
    observedFactsOf(E4_REFERENCE_SYNC_LOG),
  );
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), E4_AOI_DISPLAY_WHILE_HELD);
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), procedure.steps);

  await refreshTerminals(dependencies, runId, { action: "refreshTerminals", playerIds: ["aoi"] });

  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), E4_AOI_DISPLAY_AFTER_RELEASE);
});

test("規則に反する通知の手順は、手順の実行でも一つも実行せずに拒否する", async () => {
  const { dependencies, runId } = await notifiedExperiment(1);

  const outcome = await runProcedure(dependencies, runId, {
    initialHp: 1,
    steps: [
      { action: "press", ...REN_ATTACK },
      { action: "releaseNotifications", playerId: "aoi" },
    ],
  });

  assert.equal(outcome.status, "refused");
  assert.deepEqual(dependencies.observations.read(runId), []);
});

test("確定の観測を待ってから解放する手順では、その確定の通知が、解放より先に保留されている", async () => {
  const { dependencies, runId } = await startedAsyncExperiment(INITIAL_HP, {
    configuration: ASYNC_NOTIFIED_CONFIGURATION,
  });

  const running = runProcedure(dependencies, runId, {
    initialHp: INITIAL_HP,
    steps: [
      { action: "holdNotifications", playerId: "aoi" },
      { action: "press", ...REN_ATTACK },
      { action: "awaitObservation", attackId: REN_ATTACK_ID, point: "confirmed" },
      { action: "releaseNotifications", playerId: "aoi" },
    ],
  });
  await dependencies.observations.whenRecorded(
    runId,
    (event) => event.point === "enqueued",
    OBSERVATION_WAIT_LIMIT_MS,
  );
  await dependencies.asyncPath.runNextCycle(runId);
  const outcome = await running;

  assert.equal(outcome.status, "completed");
  assert.deepEqual(pointsOf(dependencies.observations.read(runId)).slice(-7), [
    ["confirmed", "database", "ren"],
    ["notificationHeld", "experimentRig", "aoi"],
    ["notificationDelivered", "notifier", "ren"],
    ["terminalReflected", "terminal", "ren"],
    ["notificationReleased", "experimentRig", "aoi"],
    ["notificationDelivered", "notifier", "aoi"],
    ["terminalReflected", "terminal", "aoi"],
  ]);
  assert.deepEqual(outcome.status === "completed" && outcome.reports.at(-1)?.result, {
    status: "notificationsReleased",
    playerId: "aoi",
    deliveredUpdates: [VERSION_1],
    display: { playerId: "aoi", displayedHp: 2, lastReceivedVersion: 1, attacks: [] },
  });
});
