import assert from "node:assert/strict";
import { test } from "node:test";
import type { SubmitAttackResponse } from "../src/domain/worldBoss/attackSubmission.ts";
import type { AttackResult, BossState } from "../src/domain/worldBoss/bossState.ts";
import { ATTACK_DAMAGE } from "../src/domain/worldBoss/challenge.ts";
import { confirmedStateUpdateOf } from "../src/domain/worldBoss/confirmedStateUpdate.ts";
import { latestConfirmedObservationOf } from "../src/domain/worldBoss/confirmedObservation.ts";
import { isNotificationHoldArmed } from "../src/domain/worldBoss/executedSteps.ts";
import { stepResultSchema } from "../src/domain/worldBoss/experimentControl.ts";
import { experimentScenarioSchema } from "../src/domain/worldBoss/experimentExpectation.ts";
import {
  EXPERIMENT_ACTION_LABEL,
  experimentProcedureSchema,
  procedureProblemsOf,
  type ExperimentStep,
} from "../src/domain/worldBoss/experimentProcedure.ts";
import {
  holdNotificationsResponseSchema,
  notificationHoldsPathOf,
  notificationReleasesPathOf,
  notificationsPathOf,
  notificationStatusResponseSchema,
  notificationTargetRequestSchema,
  releaseNotificationsResponseSchema,
} from "../src/domain/worldBoss/notificationControl.ts";
import {
  pendingNotificationsOf,
  pendingVersionsTextOf,
  terminalNotificationStatusesOf,
} from "../src/domain/worldBoss/notificationLog.ts";
import { observationEventSchema } from "../src/domain/worldBoss/observationEvent.ts";
import { historyRowsOf, provenanceOf } from "../src/domain/worldBoss/observationHistory.ts";
import type { TerminalDisplay } from "../src/domain/worldBoss/terminalDisplay.ts";
import { terminalReadingOf } from "../src/domain/worldBoss/terminalDisplayLog.ts";
import {
  advanceTerminalDisplay,
  initialTerminalDisplayOf,
  type TerminalReception,
} from "../src/domain/worldBoss/terminalDisplayProgress.ts";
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
  confirmedStateRead,
  notificationDelivered,
  notificationHeld,
  notificationHoldArmed,
  notificationReleased,
  observationLogOf,
} from "./world_boss_fixtures.ts";

const INITIAL_HP = 3;
const RUN_ID = "run-notified";

const updateOf = (confirmedHp: number, stateVersion: number): BossState => ({
  confirmedHp,
  stateVersion,
  lastHit: null,
});

const VERSION_1 = updateOf(2, 1);
const VERSION_2 = updateOf(1, 2);

const notifiedOf = (state: BossState): TerminalReception => ({
  kind: "confirmedStateNotified",
  state,
});

const hitOf = (confirmedHp: number, stateVersion: number): AttackResult => ({
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "hitConfirmed",
  confirmedHp,
  stateVersion,
  decisive: confirmedHp === 0,
});

const confirmedResponse = (result: AttackResult): SubmitAttackResponse => ({
  status: "confirmed",
  result,
  newlyConfirmed: true,
});

const statusRespondedOf = (response: SubmitAttackResponse): TerminalReception => ({
  kind: "attackStatusResponded",
  attackId: AOI_ATTACK_ID,
  response,
});

const respondedOf = (response: SubmitAttackResponse): TerminalReception => ({
  kind: "attackResponded",
  attackId: AOI_ATTACK_ID,
  response,
});

const displayAfter = (receptions: TerminalReception[]): TerminalDisplay =>
  receptions.reduce(advanceTerminalDisplay, initialTerminalDisplayOf("aoi", INITIAL_HP));

const shownOf = (display: TerminalDisplay): [number, number] => [
  display.displayedHp,
  display.lastReceivedVersion,
];

test("通知を受け取ると、表示HP と最終受信バージョンが通知の内容に進み、攻撃の状態は変わらない", () => {
  assert.deepEqual(displayAfter([notifiedOf(VERSION_1)]), {
    playerId: "aoi",
    displayedHp: 2,
    lastReceivedVersion: 1,
    attacks: [],
  });
});

test("溜まっていた通知を溜まった順に受け取ると、最後の通知の内容になる", () => {
  assert.deepEqual(shownOf(displayAfter([notifiedOf(VERSION_1), notifiedOf(VERSION_2)])), [1, 2]);
});

test("古いバージョンの通知が遅れて届いても、表示HP とバージョンは巻き戻らない", () => {
  const afterLateArrival = displayAfter([notifiedOf(VERSION_2), notifiedOf(VERSION_1)]);

  assert.deepEqual(shownOf(afterLateArrival), [1, 2]);
  assert.deepEqual(afterLateArrival, displayAfter([notifiedOf(VERSION_2)]));
});

test("同じバージョンの通知をもう一度受けても、表示は変わらない", () => {
  const conflicting = updateOf(INITIAL_HP, VERSION_1.stateVersion);

  assert.deepEqual(shownOf(displayAfter([notifiedOf(VERSION_1), notifiedOf(conflicting)])), [2, 1]);
});

test("別の経路で新しい状態を受け取ったあとに古い通知が届いても、巻き戻らない", () => {
  const read: TerminalReception = {
    kind: "confirmedStateRead",
    confirmed: { boss: VERSION_2, attackResults: [] },
  };
  const responded = respondedOf(confirmedResponse(hitOf(1, 2)));

  assert.deepEqual(shownOf(displayAfter([read, notifiedOf(VERSION_1)])), [1, 2]);
  assert.deepEqual(shownOf(displayAfter([responded, notifiedOf(VERSION_1)])), [1, 2]);
});

test("初期状態より新しくない通知と、初期バージョンの通知では、表示は変わらない", () => {
  const initial = initialTerminalDisplayOf("aoi", INITIAL_HP);

  assert.deepEqual(displayAfter([notifiedOf(updateOf(0, 0))]), initial);
});

test("通知で表示を作る端末は、応答から攻撃の状態だけを受け取り、表示HP とバージョンは進めない", () => {
  const display = displayAfter([statusRespondedOf(confirmedResponse(hitOf(2, 1)))]);

  assert.deepEqual(display, {
    playerId: "aoi",
    displayedHp: INITIAL_HP,
    lastReceivedVersion: 0,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }],
  });
});

test("攻撃の状態だけの受け取りでも、受付済みと失敗を区別する", () => {
  const accepted = statusRespondedOf({
    status: "accepted",
    attackId: AOI_ATTACK_ID,
    messageId: "message-1",
  });
  const failed = statusRespondedOf({ status: "failed", reason: "保存先のエラー" });

  assert.deepEqual(displayAfter([accepted]).attacks, [
    { attackId: AOI_ATTACK_ID, status: "accepted" },
  ]);
  assert.deepEqual(displayAfter([failed]).attacks, [{ attackId: AOI_ATTACK_ID, status: "failed" }]);
});

test("自分の攻撃の応答と通知は、どちらが先に届いても同じ表示になる", () => {
  const response = confirmedResponse(hitOf(2, 1));
  const expected: TerminalDisplay = {
    playerId: "aoi",
    displayedHp: 2,
    lastReceivedVersion: 1,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }],
  };

  for (const respondedWith of [statusRespondedOf, respondedOf]) {
    const responded = respondedWith(response);

    assert.deepEqual(displayAfter([responded, notifiedOf(VERSION_1)]), expected);
    assert.deepEqual(displayAfter([notifiedOf(VERSION_1), responded]), expected);
  }
});

test("通知を受け取っても、元の表示は書き換えない", () => {
  const before = initialTerminalDisplayOf("aoi", INITIAL_HP);
  const copy = structuredClone(before);

  advanceTerminalDisplay(before, notifiedOf(VERSION_1));

  assert.deepEqual(before, copy);
});

test("確定状態の更新は、確定状態を変えた命中だけが持ち、決定打なら勝者を運ぶ", () => {
  const decisive: AttackResult = { ...hitOf(0, 3), playerId: "ren", attackId: REN_ATTACK_ID };

  assert.deepEqual(
    confirmedStateUpdateOf({ result: hitOf(2, 1), newlyConfirmed: true }),
    VERSION_1,
  );
  assert.deepEqual(confirmedStateUpdateOf({ result: decisive, newlyConfirmed: true }), {
    confirmedHp: 0,
    stateVersion: 3,
    lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
  });
});

test("再送と、討伐後の不成立は、確定状態を変えないので更新を持たない", () => {
  const rejected: AttackResult = {
    attackId: AOI_ATTACK_ID,
    playerId: "aoi",
    damage: ATTACK_DAMAGE,
    outcome: "rejectedAfterDefeat",
    confirmedHp: 0,
    stateVersion: 1,
    decisiveAttackId: REN_ATTACK_ID,
  };

  assert.equal(confirmedStateUpdateOf({ result: hitOf(2, 1), newlyConfirmed: false }), null);
  assert.equal(confirmedStateUpdateOf({ result: rejected, newlyConfirmed: true }), null);
});

test("溜まっている通知は、保留されたまま解放されていない通知で、溜まった順に並ぶ", () => {
  const log = observationLogOf(RUN_ID, [
    notificationHoldArmed("aoi"),
    notificationHeld("aoi", VERSION_1),
    notificationDelivered("ren", VERSION_1),
    notificationHeld("aoi", VERSION_2),
  ]);

  assert.deepEqual(pendingNotificationsOf(log, "aoi"), [VERSION_1, VERSION_2]);
  assert.deepEqual(pendingNotificationsOf(log.toReversed(), "aoi"), [VERSION_1, VERSION_2]);
  assert.deepEqual(pendingNotificationsOf(log, "ren"), []);
  assert.deepEqual(pendingNotificationsOf([], "aoi"), []);
});

test("解放したあとは、その前に溜まっていた通知は溜まっていない。解放後に保留された通知だけが残る", () => {
  const log = observationLogOf(RUN_ID, [
    notificationHeld("aoi", VERSION_1),
    notificationReleased("aoi", [1]),
    notificationDelivered("aoi", VERSION_1),
    notificationReleased("ren", []),
    notificationHeld("aoi", VERSION_2),
  ]);

  assert.deepEqual(pendingNotificationsOf(log.slice(0, 3), "aoi"), []);
  assert.deepEqual(pendingNotificationsOf(log, "aoi"), [VERSION_2]);
});

const HOLD_AOI: ExperimentStep = { action: "holdNotifications", playerId: "aoi" };
const HOLD_REN: ExperimentStep = { action: "holdNotifications", playerId: "ren" };
const RELEASE_AOI: ExperimentStep = { action: "releaseNotifications", playerId: "aoi" };

test("通知の保留と解放は、端末ごとに交互に並べられ、表示名がある", () => {
  assert.deepEqual(procedureProblemsOf([HOLD_AOI, HOLD_REN, RELEASE_AOI, HOLD_AOI]), []);
  assert.equal(EXPERIMENT_ACTION_LABEL.holdNotifications, "通知の保留");
  assert.equal(EXPERIMENT_ACTION_LABEL.releaseNotifications, "通知の解放");
});

test("保留中の端末への二重の保留と、保留していない端末の解放は問題になる", () => {
  assert.deepEqual(procedureProblemsOf([HOLD_AOI, HOLD_AOI]), [
    "アオイへの通知は、すでに保留しています",
  ]);
  assert.deepEqual(procedureProblemsOf([RELEASE_AOI]), [
    "アオイへの通知は保留していないので、解放できません",
  ]);
  assert.deepEqual(procedureProblemsOf([HOLD_REN, RELEASE_AOI]), [
    "アオイへの通知は保留していないので、解放できません",
  ]);
  assert.equal(procedureProblemsOf([HOLD_AOI, RELEASE_AOI, RELEASE_AOI]).length, 1);
});

test("通知の保留は、仕掛けてから解放するまでのあいだ、その端末にだけ効いている", () => {
  assert.equal(isNotificationHoldArmed([], "aoi"), false);
  assert.equal(isNotificationHoldArmed([HOLD_AOI], "aoi"), true);
  assert.equal(isNotificationHoldArmed([HOLD_AOI], "ren"), false);
  assert.equal(isNotificationHoldArmed([HOLD_AOI, RELEASE_AOI], "aoi"), false);
});

test("通知の保留と解放の手順は、端末の指定が無いと受け付けない", () => {
  const steps = (step: unknown) => ({ initialHp: 1, steps: [step] });

  assert.equal(experimentProcedureSchema.safeParse(steps(HOLD_AOI)).success, true);
  assert.equal(
    experimentProcedureSchema.safeParse(steps({ action: "holdNotifications" })).success,
    false,
  );
  assert.equal(
    experimentProcedureSchema.safeParse(steps({ ...HOLD_AOI, playerId: "mio" })).success,
    false,
  );
});

test("E4 のフィクスチャは契約に適合し、通知の構成と読直しの構成の期待を持つ", () => {
  assert.deepEqual(experimentScenarioSchema.parse(E4_DELAYED_DISPLAY), E4_DELAYED_DISPLAY);
  assert.equal(E4_DELAYED_DISPLAY.procedure.initialHp, 1);
  assert.deepEqual(
    E4_DELAYED_DISPLAY.procedure.steps.map((step) => step.action),
    [
      "holdNotifications",
      "press",
      "awaitObservation",
      "observe",
      "releaseNotifications",
      "observe",
    ],
  );
  assert.deepEqual(
    E4_DELAYED_DISPLAY.expectations.map((expectation) => [
      expectation.configuration,
      expectation.kind === "fixedOutcome" && expectation.outcome.terminalDisplays,
    ]),
    [
      ["referenceNotified", [E4_AOI_DISPLAY_AFTER_RELEASE, E4_REN_DISPLAY]],
      ["referenceSync", [E4_AOI_DISPLAY_WHILE_HELD, E4_REN_DISPLAY]],
    ],
  );
  [E4_REFERENCE_NOTIFIED_STEP_STATUSES, E4_REFERENCE_SYNC_STEP_STATUSES].forEach((statuses) => {
    assert.equal(statuses.length, E4_DELAYED_DISPLAY.procedure.steps.length);
  });
});

test("E4 の記録から、保留中はレンが討伐済み・アオイが HP1・DB が HP0 で、解放で収束すると読める", () => {
  const releasedIndex = E4_REFERENCE_NOTIFIED_LOG.findIndex(
    (event) => event.point === "notificationReleased",
  );
  const whileHeld = E4_REFERENCE_NOTIFIED_LOG.slice(0, releasedIndex);
  const read = latestConfirmedObservationOf(whileHeld);

  assert.equal(read.status === "observed" && read.confirmed.boss.confirmedHp, 0);
  assert.deepEqual(terminalReadingOf(1, whileHeld, "ren").display, E4_REN_DISPLAY);
  assert.deepEqual(terminalReadingOf(1, whileHeld, "aoi").display, E4_AOI_DISPLAY_WHILE_HELD);
  assert.deepEqual(pendingNotificationsOf(whileHeld, "aoi"), [E4_STATE_UPDATE]);
  assert.deepEqual(
    terminalReadingOf(1, E4_REFERENCE_NOTIFIED_LOG, "aoi").display,
    E4_AOI_DISPLAY_AFTER_RELEASE,
  );
  assert.deepEqual(pendingNotificationsOf(E4_REFERENCE_NOTIFIED_LOG, "aoi"), []);
});

test("読直しの構成の E4 の記録では、アオイの端末は HP1 のままで、通知の観測が無い", () => {
  assert.deepEqual(
    terminalReadingOf(1, E4_REFERENCE_SYNC_LOG, "aoi").display,
    E4_AOI_DISPLAY_WHILE_HELD,
  );
  assert.deepEqual(
    E4_REFERENCE_SYNC_LOG.filter((event) => event.point.startsWith("notification")),
    [],
  );
});

test("通知の観測は、端末に結び付き、攻撃には結び付かない", () => {
  const [held] = observationLogOf(RUN_ID, [notificationHeld("aoi", VERSION_1)]);
  const [released] = observationLogOf(RUN_ID, [notificationReleased("aoi", [1, 2])]);

  assert.equal(observationEventSchema.safeParse(held).success, true);
  assert.equal(observationEventSchema.safeParse(released).success, true);
  assert.equal(
    observationEventSchema.safeParse({ ...held, attackId: AOI_ATTACK_ID }).success,
    false,
  );
  assert.equal(
    observationEventSchema.safeParse({ ...held, terminalPlayerId: null }).success,
    false,
  );
  assert.equal(
    observationEventSchema.safeParse({ ...held, outcome: { status: "observed", response: null } })
      .success,
    false,
  );
  assert.equal(
    observationEventSchema.safeParse({
      ...released,
      outcome: { status: "observed", response: { releasedVersions: [-1] } },
    }).success,
    false,
  );
});

test("通知の配送・保留・解放は、出所つきで履歴に読める", () => {
  const rows = historyRowsOf(E4_REFERENCE_NOTIFIED_LOG).filter((row) =>
    row.point.startsWith("notification"),
  );

  assert.deepEqual(
    rows.map((row) => [row.provenance, row.playerId, row.attackId]),
    [
      ["実験装置で通知の保留を開始", "aoi", null],
      ["実験装置で保留", "aoi", null],
      ["AppSync Events から端末へ配送", "ren", null],
      ["実験装置で通知を解放", "aoi", null],
      ["AppSync Events から端末へ配送", "aoi", null],
    ],
  );
  assert.match(rows[1]?.detail ?? "", /通知を配送せずに保留：確定HP 0／状態バージョン 1／.*レン/);
  assert.match(rows[2]?.detail ?? "", /^通知：確定HP 0／状態バージョン 1／/);
  assert.match(
    rows[3]?.detail ?? "",
    /溜まっていた通知を、溜まった順に届けます：状態バージョン 1$/,
  );
  assert.equal(provenanceOf("experimentRig", "notificationHeld", "failed"), "実験装置で失敗");
});

test("溜まっていた通知が無い解放も、履歴に読める", () => {
  const [row] = historyRowsOf(observationLogOf(RUN_ID, [notificationReleased("aoi", [])]));

  assert.equal(row?.detail, "溜まっていた通知はありません");
});

test("読出しのあとの通知の配送・保留・解放は、確定状態を変えないので、後の観測に数えない", () => {
  const log = observationLogOf(RUN_ID, [
    confirmedStateRead(E4_CONFIRMED),
    notificationHoldArmed("ren"),
    notificationHeld("ren", VERSION_1),
    notificationReleased("aoi", [1]),
    notificationDelivered("aoi", E4_STATE_UPDATE),
  ]);

  const observation = latestConfirmedObservationOf(log);

  assert.equal(observation.status === "observed" && observation.laterObservationCount, 0);
});

test("通知の保留と解放の経路は、実験装置の経路の下にある", () => {
  assert.equal(
    notificationsPathOf("run 1"),
    "/api/world-boss/runs/run%201/experiment/notifications",
  );
  assert.equal(
    notificationHoldsPathOf("r"),
    "/api/world-boss/runs/r/experiment/notifications/holds",
  );
  assert.equal(
    notificationReleasesPathOf("r"),
    "/api/world-boss/runs/r/experiment/notifications/releases",
  );
});

test("通知の保留と解放の依頼と応答は、契約に合わない形を受け付けない", () => {
  const released = {
    status: "notificationsReleased",
    playerId: "aoi",
    deliveredUpdates: [E4_STATE_UPDATE],
    display: E4_AOI_DISPLAY_AFTER_RELEASE,
  };
  const notApplicable = { status: "notApplicable", reason: "読直しの構成" };

  assert.equal(notificationTargetRequestSchema.safeParse({ playerId: "aoi" }).success, true);
  assert.equal(notificationTargetRequestSchema.safeParse({ playerId: "mio" }).success, false);
  assert.equal(notificationTargetRequestSchema.safeParse({}).success, false);
  assert.equal(
    holdNotificationsResponseSchema.safeParse({ status: "notificationHoldArmed", playerId: "aoi" })
      .success,
    true,
  );
  assert.equal(holdNotificationsResponseSchema.safeParse(notApplicable).success, true);
  assert.equal(
    holdNotificationsResponseSchema.safeParse({ status: "notApplicable" }).success,
    false,
  );
  assert.equal(releaseNotificationsResponseSchema.safeParse(released).success, true);
  assert.equal(
    releaseNotificationsResponseSchema.safeParse({ ...released, display: undefined }).success,
    false,
  );
  assert.equal(stepResultSchema.safeParse(released).success, true);
  assert.equal(
    stepResultSchema.safeParse({ status: "notificationHoldArmed", playerId: "ren" }).success,
    true,
  );
});

test("保留中の通知の状態は、端末ごとに、保留が効いているかと溜まっている通知を持つ", () => {
  const read = {
    status: "read",
    terminals: [
      { playerId: "aoi", holding: true, pendingUpdates: [E4_STATE_UPDATE] },
      { playerId: "ren", holding: false, pendingUpdates: [] },
    ],
  };

  assert.equal(notificationStatusResponseSchema.safeParse(read).success, true);
  assert.equal(
    notificationStatusResponseSchema.safeParse({
      status: "read",
      terminals: [{ playerId: "aoi", holding: true }],
    }).success,
    false,
  );
});

test("端末ごとの通知の保留の状態は、実行した手順と観測記録だけから読め、画面に添える一文になる", () => {
  const log = observationLogOf(RUN_ID, [
    notificationHoldArmed("aoi"),
    notificationHeld("aoi", VERSION_1),
    notificationHeld("aoi", VERSION_2),
  ]);

  const [aoi, ren] = terminalNotificationStatusesOf([HOLD_AOI], log);

  assert.deepEqual(aoi, { playerId: "aoi", holding: true, pendingUpdates: [VERSION_1, VERSION_2] });
  assert.deepEqual(ren, { playerId: "ren", holding: false, pendingUpdates: [] });
  assert.ok(aoi);
  assert.ok(ren);
  assert.equal(pendingVersionsTextOf(aoi), "溜まっている通知：状態バージョン 1、状態バージョン 2");
  assert.equal(pendingVersionsTextOf(ren), "まだ溜まっている通知はありません");
});
