import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attackIdOf,
  attackLabelsOf,
  isHoldArmedForNextAttack,
  nextAttackIdOf,
} from "../src/domain/worldBoss/attackNaming.ts";
import { ATTACK_DAMAGE } from "../src/domain/worldBoss/challenge.ts";
import { latestConfirmedObservationOf } from "../src/domain/worldBoss/confirmedObservation.ts";
import type { ExperimentStep } from "../src/domain/worldBoss/experimentProcedure.ts";
import {
  attackOrderLinesOf,
  historyRowsOf,
  provenanceOf,
} from "../src/domain/worldBoss/observationHistory.ts";
import { HOLD_AOI, PRESS_AOI, PRESS_REN } from "./world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  REN_ATTACK_ID,
  accepted,
  failedAcceptance,
  observationLogOf,
  pressed,
  type UnnumberedEvent,
} from "./world_boss_fixtures.ts";

const FAILED_READ: UnnumberedEvent = {
  point: "confirmedStateRead",
  source: "experimentRig",
  attackId: null,
  terminalPlayerId: null,
  outcome: { status: "failed", reason: "AWS Emulator に接続できません" },
};

test("E2 の履歴は、押下・保留・解放・受付・確定・端末反映・読出しを観測番号の順に、出所つきで並べる", () => {
  const rows = historyRowsOf(E2_REFERENCE_SYNC_LOG.toReversed());

  assert.deepEqual(
    rows.map((row) => [row.sequence, row.provenance, row.attackId]),
    [
      [1, "端末で押下", AOI_ATTACK_ID],
      [2, "実験装置で保留", AOI_ATTACK_ID],
      [3, "端末に表示", AOI_ATTACK_ID],
      [4, "端末で押下", REN_ATTACK_ID],
      [5, "Lambda（受付）に到達", REN_ATTACK_ID],
      [6, "DB で確認", REN_ATTACK_ID],
      [7, "端末に表示", REN_ATTACK_ID],
      [8, "実験装置で解放", AOI_ATTACK_ID],
      [9, "Lambda（受付）に到達", AOI_ATTACK_ID],
      [10, "DB で確認", AOI_ATTACK_ID],
      [11, "端末に表示", AOI_ATTACK_ID],
      [12, "DB で確認", null],
    ],
  );
});

test("履歴の行は、確定の結果、端末が見せた内容、読み出した確定状態を文で持つ", () => {
  const details = new Map(
    historyRowsOf(E2_REFERENCE_SYNC_LOG).map((row) => [row.sequence, row.detail]),
  );

  assert.equal(details.get(1), "ダメージ 1");
  assert.equal(details.get(2), "保留点：受付に届く前");
  assert.equal(details.get(3), "攻撃は「送信中」／表示HP 1／最終受信バージョン 0");
  assert.equal(details.get(5), "");
  assert.equal(details.get(6), "命中確定・決定打／確定HP 0／状態バージョン 1");
  assert.equal(details.get(10), "討伐後のため不成立／確定HP 0／状態バージョン 1");
  assert.equal(details.get(11), "攻撃は「討伐後のため不成立」／表示HP 0／最終受信バージョン 1");
  assert.equal(
    details.get(12),
    `確定HP 0／状態バージョン 1／「最後の一撃」はレン（決定打の攻撃ID ${REN_ATTACK_ID}）`,
  );
});

test("表示の更新と、勝者が未確定の読出しも履歴に読める", () => {
  const rows = historyRowsOf(E1_REFERENCE_SYNC_LOG);

  assert.deepEqual(
    rows.slice(4).map((row) => [row.playerId, row.attackId, row.detail]),
    [
      ["aoi", null, "表示HP 2／最終受信バージョン 1"],
      ["ren", null, "表示HP 2／最終受信バージョン 1"],
      [null, null, "確定HP 2／状態バージョン 1／「最後の一撃」は未確定"],
    ],
  );
});

test("失敗した観測は、失敗した場所と理由で履歴に残る", () => {
  const log = observationLogOf("run-1", [failedAcceptance(AOI_ATTACK_ID, "aoi"), FAILED_READ]);

  assert.deepEqual(
    historyRowsOf(log).map((row) => [row.status, row.provenance, row.detail]),
    [
      ["failed", "Lambda（受付）で失敗", "接続できません"],
      ["failed", "実験装置で失敗", "AWS Emulator に接続できません"],
    ],
  );
});

test("観測が無ければ、履歴は空で、順序はどれも空のまま見出しを持たない", () => {
  assert.deepEqual(historyRowsOf([]), []);
  assert.deepEqual(
    attackOrderLinesOf([]).map((line) => [line.point, line.entries, line.headline]),
    [
      ["pressed", [], null],
      ["accepted", [], null],
      ["confirmed", [], null],
    ],
  );
});

test("出所の文言は、出所と観測点から作る", () => {
  assert.equal(provenanceOf("experimentRig", "held", "observed"), "実験装置で保留");
  assert.equal(provenanceOf("database", "confirmed", "observed"), "DB で確認");
  assert.equal(provenanceOf("sqs", "accepted", "observed"), "SQS に到達");
  assert.equal(provenanceOf("worker", "confirmed", "failed"), "Lambda（集計）で失敗");
});

test("E2 の順序から、アオイが先に押し、レンが先に受付に届いて先に確定したと読める", () => {
  const lines = attackOrderLinesOf(E2_REFERENCE_SYNC_LOG);

  assert.deepEqual(
    lines.map((line) => [line.label, line.headline]),
    [
      ["押した順", "アオイが先に押した"],
      ["受付に届いた順", "レンが先に受付に届いた"],
      ["確定した順", "レンが先に確定した"],
    ],
  );
  assert.deepEqual(
    lines.map((line) => line.entries.map((entry) => [entry.playerId, entry.sequence])),
    [
      [
        ["aoi", 1],
        ["ren", 4],
      ],
      [
        ["ren", 5],
        ["aoi", 9],
      ],
      [
        ["ren", 6],
        ["aoi", 10],
      ],
    ],
  );
});

test("攻撃が一つだけの順序には、誰が先かの見出しを付けない", () => {
  const lines = attackOrderLinesOf(E1_REFERENCE_SYNC_LOG);

  assert.deepEqual(
    lines.map((line) => [line.entries.length, line.headline]),
    [
      [1, null],
      [1, null],
      [1, null],
    ],
  );
});

test("失敗した受付は、受付に届いた順に数えない", () => {
  const log = observationLogOf("run-1", [
    pressed(AOI_ATTACK_ID, "aoi"),
    failedAcceptance(AOI_ATTACK_ID, "aoi"),
    pressed(REN_ATTACK_ID, "ren"),
    accepted(REN_ATTACK_ID, "ren"),
  ]);

  const [, acceptedLine] = attackOrderLinesOf(log);

  assert.deepEqual(
    acceptedLine?.entries.map((entry) => entry.attackId),
    [REN_ATTACK_ID],
  );
});

test("受付に失敗してから届いた攻撃は、届いたときの観測番号で順序に入る", () => {
  const log = observationLogOf("run-1", [
    pressed(AOI_ATTACK_ID, "aoi"),
    failedAcceptance(AOI_ATTACK_ID, "aoi"),
    pressed(AOI_ATTACK_ID, "aoi"),
    accepted(AOI_ATTACK_ID, "aoi"),
  ]);

  const [pressedLine, acceptedLine] = attackOrderLinesOf(log);

  assert.deepEqual(pressedLine?.entries, [
    { attackId: AOI_ATTACK_ID, playerId: "aoi", sequence: 1 },
  ]);
  assert.deepEqual(acceptedLine?.entries, [
    { attackId: AOI_ATTACK_ID, playerId: "aoi", sequence: 4 },
  ]);
});

test("確定状態をまだ読み出していなければ未観察", () => {
  assert.deepEqual(latestConfirmedObservationOf([]), { status: "unobserved" });
  const withoutRead = E2_REFERENCE_SYNC_LOG.filter((event) => event.point !== "confirmedStateRead");
  assert.deepEqual(latestConfirmedObservationOf(withoutRead), { status: "unobserved" });
});

test("最後の読出しは、読み出した観測番号と確定状態を持つ", () => {
  const observation = latestConfirmedObservationOf(E2_REFERENCE_SYNC_LOG.toReversed());

  assert.equal(observation.status, "observed");
  assert.equal(observation.status === "observed" && observation.sequence, 12);
  assert.equal(
    observation.status === "observed" && observation.confirmed.boss.lastHit?.winnerPlayerId,
    "ren",
  );
  assert.equal(observation.status === "observed" && observation.laterObservationCount, 0);
});

test("読出しのあとの観測は数えるが、端末反映は確定状態を変えないので数えない", () => {
  const read = E1_REFERENCE_SYNC_LOG.filter((event) => event.point === "confirmedStateRead");
  const reflections = E1_REFERENCE_SYNC_LOG.filter((event) => event.point === "terminalReflected");
  const count = (later: Parameters<typeof observationLogOf>[1]): unknown => {
    const observation = latestConfirmedObservationOf(
      observationLogOf("run-1", [...read, ...later]),
    );
    return observation.status === "observed" && observation.laterObservationCount;
  };

  assert.equal(count(reflections), 0);
  assert.equal(count([pressed(REN_ATTACK_ID, "ren"), accepted(REN_ATTACK_ID, "ren")]), 2);
});

test("最後の読出しが失敗していれば、前に読めた状態を返さない", () => {
  const log = observationLogOf("run-1", [
    ...E1_REFERENCE_SYNC_LOG.filter((event) => event.point === "confirmedStateRead"),
    FAILED_READ,
  ]);

  assert.deepEqual(latestConfirmedObservationOf(log), {
    status: "readFailed",
    sequence: 2,
    reason: "AWS Emulator に接続できません",
  });
});

test("次に押す攻撃の ID は、そのプレイヤーの何回目の攻撃かで決まり、実験メニューの ID と揃う", () => {
  assert.equal(nextAttackIdOf([], "aoi"), AOI_ATTACK_ID);
  assert.equal(nextAttackIdOf([], "ren"), REN_ATTACK_ID);
  assert.equal(nextAttackIdOf([PRESS_AOI], "aoi"), attackIdOf("aoi", 2));
  assert.equal(nextAttackIdOf([PRESS_AOI], "ren"), REN_ATTACK_ID);
  assert.equal(nextAttackIdOf([PRESS_AOI, PRESS_AOI, PRESS_REN], "aoi"), attackIdOf("aoi", 2));
});

test("押下済みの攻撃ID は、番号が飛んでいても次の攻撃に選ばない", () => {
  const pressSecond: ExperimentStep = {
    action: "press",
    attackId: attackIdOf("aoi", 2),
    playerId: "aoi",
    damage: ATTACK_DAMAGE,
  };

  assert.equal(nextAttackIdOf([pressSecond], "aoi"), AOI_ATTACK_ID);
  assert.equal(nextAttackIdOf([pressSecond, PRESS_AOI], "aoi"), attackIdOf("aoi", 3));
});

test("保留は、仕掛けてから押すまでのあいだだけ、次の攻撃に仕掛けてある", () => {
  assert.equal(isHoldArmedForNextAttack([], "aoi"), false);
  assert.equal(isHoldArmedForNextAttack([HOLD_AOI], "aoi"), true);
  assert.equal(isHoldArmedForNextAttack([HOLD_AOI], "ren"), false);
  assert.equal(isHoldArmedForNextAttack([HOLD_AOI, PRESS_AOI], "aoi"), false);
});

test("攻撃の呼び名は、プレイヤーごとに押した順で数える", () => {
  const log = observationLogOf("run-1", [
    pressed("x", "aoi"),
    pressed(REN_ATTACK_ID, "ren"),
    pressed("y", "aoi"),
    pressed("x", "aoi"),
  ]);

  assert.deepEqual(
    [...attackLabelsOf(log)],
    [
      ["x", "アオイの攻撃1"],
      [REN_ATTACK_ID, "レンの攻撃1"],
      ["y", "アオイの攻撃2"],
    ],
  );
  assert.deepEqual([...attackLabelsOf([])], []);
});
