import assert from "node:assert/strict";
import { test } from "node:test";
import type { SubmitAttackResponse } from "../src/domain/worldBoss/attackSubmission.ts";
import type { AttackResult, ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import { ATTACK_DAMAGE } from "../src/domain/worldBoss/challenge.ts";
import {
  terminalDisplaySchema,
  type TerminalDisplay,
} from "../src/domain/worldBoss/terminalDisplay.ts";
import { terminalReadingOf } from "../src/domain/worldBoss/terminalDisplayLog.ts";
import {
  advanceTerminalDisplay,
  attackStatusWithoutResult,
  initialTerminalDisplayOf,
  receivedAttackOf,
  type TerminalReception,
} from "../src/domain/worldBoss/terminalDisplayProgress.ts";
import {
  AOI_ATTACK_ID,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  REN_ATTACK_ID,
  confirmedStateRead,
  observationLogOf,
  pressed,
  terminalReflected,
} from "./world_boss_fixtures.ts";

const INITIAL_HP = 3;
const AOI_SECOND_ATTACK_ID = "attack-aoi-2";

const hitOf = (attackId: string, confirmedHp: number, stateVersion: number): AttackResult => ({
  attackId,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "hitConfirmed",
  confirmedHp,
  stateVersion,
  decisive: confirmedHp === 0,
});

const REJECTED: AttackResult = {
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "rejectedAfterDefeat",
  confirmedHp: 0,
  stateVersion: 3,
  decisiveAttackId: REN_ATTACK_ID,
};

const confirmedResponse = (result: AttackResult): SubmitAttackResponse => ({
  status: "confirmed",
  result,
  newlyConfirmed: true,
});

const UNREACHABLE: SubmitAttackResponse = {
  status: "emulatorUnreachable",
  reason: "接続できません",
  retryCommand: "pnpm emulator:start",
};
const FAILED: SubmitAttackResponse = { status: "failed", reason: "保存先のエラー" };

const pressedOf = (attackId: string): TerminalReception => ({ kind: "attackPressed", attackId });

const respondedOf = (attackId: string, response: SubmitAttackResponse): TerminalReception => ({
  kind: "attackResponded",
  attackId,
  response,
});

const displayAfter = (receptions: TerminalReception[]): TerminalDisplay =>
  receptions.reduce(advanceTerminalDisplay, initialTerminalDisplayOf("aoi", INITIAL_HP));

const snapshotOf = (
  confirmedHp: number,
  stateVersion: number,
  attackResults: AttackResult[] = [],
): ConfirmedSnapshot => ({ boss: { confirmedHp, stateVersion, lastHit: null }, attackResults });

test("最初の表示は、初期HP・バージョン 0・攻撃なしで、契約に適合する", () => {
  const display = initialTerminalDisplayOf("ren", INITIAL_HP);

  assert.deepEqual(display, {
    playerId: "ren",
    displayedHp: INITIAL_HP,
    lastReceivedVersion: 0,
    attacks: [],
  });
  assert.equal(terminalDisplaySchema.safeParse(display).success, true);
});

test("押下した攻撃は送信中になり、表示HP と最終受信バージョンは変わらない", () => {
  assert.deepEqual(displayAfter([pressedOf(AOI_ATTACK_ID)]), {
    playerId: "aoi",
    displayedHp: INITIAL_HP,
    lastReceivedVersion: 0,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "sending" }],
  });
});

test("命中の応答で、攻撃は命中確定になり、表示HP とバージョンが応答の内容に進む", () => {
  const display = displayAfter([
    pressedOf(AOI_ATTACK_ID),
    respondedOf(AOI_ATTACK_ID, confirmedResponse(hitOf(AOI_ATTACK_ID, 2, 1))),
  ]);

  assert.deepEqual(display, {
    playerId: "aoi",
    displayedHp: 2,
    lastReceivedVersion: 1,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }],
  });
});

test("押下を経ずに届いた応答でも、その攻撃の状態が表示に加わる", () => {
  const display = displayAfter([
    respondedOf(AOI_ATTACK_ID, confirmedResponse(hitOf(AOI_ATTACK_ID, 2, 1))),
  ]);

  assert.deepEqual(display.attacks, [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }]);
});

test("討伐後の応答で、攻撃は不成立になり、表示HP は 0 に進む", () => {
  const display = displayAfter([
    pressedOf(AOI_ATTACK_ID),
    respondedOf(AOI_ATTACK_ID, confirmedResponse(REJECTED)),
  ]);

  assert.deepEqual(
    [display.displayedHp, display.lastReceivedVersion, display.attacks],
    [0, 3, [{ attackId: AOI_ATTACK_ID, status: "rejectedAfterDefeat" }]],
  );
});

[UNREACHABLE, FAILED].forEach((failure) => {
  test(`${failure.status} の応答で、攻撃は失敗になり、表示HP とバージョンは変わらない`, () => {
    const display = displayAfter([pressedOf(AOI_ATTACK_ID), respondedOf(AOI_ATTACK_ID, failure)]);

    assert.deepEqual(display, {
      playerId: "aoi",
      displayedHp: INITIAL_HP,
      lastReceivedVersion: 0,
      attacks: [{ attackId: AOI_ATTACK_ID, status: "failed" }],
    });
  });
});

test("知らない状態の応答は、成功として見せずに失敗にする", () => {
  ["queued", "", "hitConfirmed", "confirmed"].forEach((status) => {
    assert.equal(attackStatusWithoutResult(status), "failed", status);
  });
  assert.deepEqual(receivedAttackOf(FAILED), { status: "failed", state: null });
});

test("古いバージョンの応答が遅れて届いても、表示HP とバージョンは巻き戻らない", () => {
  const display = displayAfter([
    pressedOf(AOI_ATTACK_ID),
    pressedOf(AOI_SECOND_ATTACK_ID),
    respondedOf(AOI_SECOND_ATTACK_ID, confirmedResponse(hitOf(AOI_SECOND_ATTACK_ID, 1, 2))),
    respondedOf(AOI_ATTACK_ID, confirmedResponse(hitOf(AOI_ATTACK_ID, 2, 1))),
  ]);

  assert.deepEqual(display, {
    playerId: "aoi",
    displayedHp: 1,
    lastReceivedVersion: 2,
    attacks: [
      { attackId: AOI_ATTACK_ID, status: "hitConfirmed" },
      { attackId: AOI_SECOND_ATTACK_ID, status: "hitConfirmed" },
    ],
  });
});

test("同じバージョンの応答をもう一度受けても、表示は変わらない", () => {
  const once = [
    pressedOf(AOI_ATTACK_ID),
    respondedOf(AOI_ATTACK_ID, confirmedResponse(hitOf(AOI_ATTACK_ID, 2, 1))),
  ];
  const resent = respondedOf(AOI_ATTACK_ID, {
    status: "confirmed",
    result: hitOf(AOI_ATTACK_ID, 2, 1),
    newlyConfirmed: false,
  });

  assert.deepEqual(displayAfter([...once, resent]), displayAfter(once));
});

test("確定を見せた攻撃は、同じ攻撃の再送の押下や失敗で、送信中や失敗に戻らない", () => {
  const confirmed = [
    pressedOf(AOI_ATTACK_ID),
    respondedOf(AOI_ATTACK_ID, confirmedResponse(hitOf(AOI_ATTACK_ID, 2, 1))),
  ];

  assert.deepEqual(displayAfter([...confirmed, pressedOf(AOI_ATTACK_ID)]), displayAfter(confirmed));
  assert.deepEqual(
    displayAfter([...confirmed, respondedOf(AOI_ATTACK_ID, FAILED)]),
    displayAfter(confirmed),
  );
});

test("失敗した攻撃を同じ攻撃ID で押し直すと送信中に戻り、攻撃の表示は一つのまま", () => {
  const display = displayAfter([
    pressedOf(AOI_ATTACK_ID),
    respondedOf(AOI_ATTACK_ID, FAILED),
    pressedOf(AOI_ATTACK_ID),
  ]);

  assert.deepEqual(display.attacks, [{ attackId: AOI_ATTACK_ID, status: "sending" }]);
  assert.equal(terminalDisplaySchema.safeParse(display).success, true);
});

test("確定状態を読み直すと、他の端末の確定が表示HP とバージョンに現れる", () => {
  const display = displayAfter([{ kind: "confirmedStateRead", confirmed: snapshotOf(2, 1) }]);

  assert.deepEqual(display, {
    playerId: "aoi",
    displayedHp: 2,
    lastReceivedVersion: 1,
    attacks: [],
  });
});

test("読み直しでは、この端末が送った攻撃の結果だけが攻撃の状態に現れる", () => {
  const renHit: AttackResult = { ...hitOf(REN_ATTACK_ID, 1, 2), playerId: "ren" };
  const display = displayAfter([
    pressedOf(AOI_ATTACK_ID),
    {
      kind: "confirmedStateRead",
      confirmed: snapshotOf(1, 2, [hitOf(AOI_ATTACK_ID, 2, 1), renHit]),
    },
  ]);

  assert.deepEqual(display, {
    playerId: "aoi",
    displayedHp: 1,
    lastReceivedVersion: 2,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }],
  });
});

test("古い確定状態を読み直しても、表示HP とバージョンは巻き戻らない", () => {
  const display = displayAfter([
    pressedOf(AOI_ATTACK_ID),
    respondedOf(AOI_ATTACK_ID, confirmedResponse(hitOf(AOI_ATTACK_ID, 1, 2))),
    { kind: "confirmedStateRead", confirmed: snapshotOf(2, 1) },
    { kind: "confirmedStateRead", confirmed: snapshotOf(INITIAL_HP, 0) },
  ]);

  assert.deepEqual([display.displayedHp, display.lastReceivedVersion], [1, 2]);
});

test("表示を進めても、元の表示は書き換えない", () => {
  const before = initialTerminalDisplayOf("aoi", INITIAL_HP);
  const frozen = structuredClone(before);

  advanceTerminalDisplay(before, pressedOf(AOI_ATTACK_ID));

  assert.deepEqual(before, frozen);
});

test("観測記録に端末反映が無い端末は、最初の表示のまま", () => {
  assert.deepEqual(terminalReadingOf(INITIAL_HP, [], "ren"), {
    display: initialTerminalDisplayOf("ren", INITIAL_HP),
    reflectedAtSequence: null,
    failedRefresh: null,
  });
  const onlyPressed = observationLogOf("run-1", [pressed(AOI_ATTACK_ID, "aoi")]);
  assert.equal(terminalReadingOf(INITIAL_HP, onlyPressed, "aoi").reflectedAtSequence, null);
});

test("端末のいまの表示は、その端末の最後の端末反映で、並びの順には頼らない", () => {
  const reading = terminalReadingOf(1, E2_REFERENCE_SYNC_LOG.toReversed(), "aoi");

  assert.deepEqual(reading.display, {
    playerId: "aoi",
    displayedHp: 0,
    lastReceivedVersion: 1,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "rejectedAfterDefeat" }],
  });
  assert.equal(reading.reflectedAtSequence, 11);
  assert.equal(terminalReadingOf(1, E2_REFERENCE_SYNC_LOG, "ren").reflectedAtSequence, 7);
});

test("確定状態の読出しは、端末の表示を変えない", () => {
  const log = observationLogOf("run-1", [
    confirmedStateRead(snapshotOf(0, 5)),
    ...E1_REFERENCE_SYNC_LOG.filter((event) => event.point === "confirmedStateRead"),
  ]);

  assert.deepEqual(
    terminalReadingOf(INITIAL_HP, log, "aoi").display,
    initialTerminalDisplayOf("aoi", INITIAL_HP),
  );
});

test("最後の表示の更新が失敗していれば、理由を返し、表示はその前のまま", () => {
  const shown: TerminalDisplay = { ...initialTerminalDisplayOf("aoi", INITIAL_HP), displayedHp: 2 };
  const log = observationLogOf("run-1", [
    terminalReflected({ ...shown, lastReceivedVersion: 1 }, null),
    {
      point: "terminalReflected",
      source: "terminal",
      attackId: null,
      terminalPlayerId: "aoi",
      outcome: { status: "failed", reason: "接続できません" },
    },
  ]);

  const reading = terminalReadingOf(INITIAL_HP, log, "aoi");

  assert.equal(reading.display.displayedHp, 2);
  assert.equal(reading.reflectedAtSequence, 1);
  assert.deepEqual(reading.failedRefresh, { sequence: 2, reason: "接続できません" });
  assert.equal(terminalReadingOf(INITIAL_HP, log, "ren").failedRefresh, null);
});
