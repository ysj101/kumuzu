import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import { attackSchema } from "../src/domain/worldBoss/attack.ts";
import {
  attackResultSchema,
  bossStateSchema,
  confirmedSnapshotSchema,
  INITIAL_STATE_VERSION,
} from "../src/domain/worldBoss/bossState.ts";
import {
  ATTACK_DAMAGE,
  DECLARATION_PROMPT,
  designerDeclarationSchema,
  initialHpSchema,
  WORLD_BOSS_CHALLENGE,
  worldBossChallengeSchema,
} from "../src/domain/worldBoss/challenge.ts";
import {
  observationEventSchema,
  observationLogSchema,
} from "../src/domain/worldBoss/observationEvent.ts";
import {
  OBSERVATION_POINT_LABEL,
  observationPointSchema,
} from "../src/domain/worldBoss/observationPoint.ts";
import { PLAYER_LABEL } from "../src/domain/worldBoss/player.ts";
import {
  ATTACK_DISPLAY_STATUS_LABEL,
  attackDisplayStatusSchema,
  terminalDisplaySchema,
} from "../src/domain/worldBoss/terminalDisplay.ts";
import {
  accepted,
  AOI_ATTACK_ID,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  E3_REFERENCE_ASYNC_LOG,
  E4_REFERENCE_NOTIFIED_LOG,
  pressed,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";

const accepts = (schema: z.ZodType, value: unknown): void => {
  assert.equal(schema.safeParse(value).success, true);
};

const rejects = (schema: z.ZodType, value: unknown): void => {
  assert.equal(schema.safeParse(value).success, false);
};

const ATTACK = { runId: "run-1", attackId: AOI_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE };

const HIT = {
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "hitConfirmed",
  confirmedHp: 2,
  stateVersion: 1,
  decisive: false,
};

const DECISIVE_HIT = {
  ...HIT,
  attackId: REN_ATTACK_ID,
  playerId: "ren",
  confirmedHp: 0,
  decisive: true,
};

const REJECTED = {
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "rejectedAfterDefeat",
  confirmedHp: 0,
  stateVersion: 1,
  decisiveAttackId: REN_ATTACK_ID,
};

const DEFEATED_BOSS = {
  confirmedHp: 0,
  stateVersion: 1,
  lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
};

const DISPLAY = { playerId: "aoi", displayedHp: 3, lastReceivedVersion: 0, attacks: [] };

test("お題は参加者に渡す文、二人のプレイヤー、ダメージを持つ", () => {
  accepts(worldBossChallengeSchema, WORLD_BOSS_CHALLENGE);
  assert.deepEqual(
    WORLD_BOSS_CHALLENGE.players.map((playerId) => PLAYER_LABEL[playerId]),
    ["アオイ", "レン"],
  );
  assert.equal(WORLD_BOSS_CHALLENGE.attackDamage, ATTACK_DAMAGE);
});

test("設計者の宣言は三つとも書かれていなければ受け付けない", () => {
  const declaration = {
    lastHitRule: "保存先で HP を 0 にした攻撃",
    attackButtonPromise: "確定した結果を返す",
    displayDelayTolerance: "読み直すまでの遅れ",
  };

  accepts(designerDeclarationSchema, declaration);
  assert.deepEqual(Object.keys(DECLARATION_PROMPT), Object.keys(declaration));
  rejects(designerDeclarationSchema, { ...declaration, lastHitRule: "" });
  rejects(designerDeclarationSchema, { lastHitRule: declaration.lastHitRule });
});

test("初期HP は正の整数に限る", () => {
  accepts(initialHpSchema, 1);
  rejects(initialHpSchema, 0);
  rejects(initialHpSchema, 1.5);
  rejects(initialHpSchema, "3");
});

test("攻撃は実行、攻撃、プレイヤーの ID とダメージを持つ", () => {
  accepts(attackSchema, ATTACK);
  rejects(attackSchema, { ...ATTACK, attackId: "" });
  rejects(attackSchema, { ...ATTACK, runId: "" });
  rejects(attackSchema, { ...ATTACK, playerId: "sora" });
  rejects(attackSchema, { ...ATTACK, damage: 0 });
  rejects(attackSchema, { ...ATTACK, damage: 0.5 });
  rejects(attackSchema, { runId: ATTACK.runId, playerId: ATTACK.playerId, damage: ATTACK_DAMAGE });
});

test("ボスの確定状態は、討伐前に勝者を持てない", () => {
  accepts(bossStateSchema, { confirmedHp: 3, stateVersion: INITIAL_STATE_VERSION, lastHit: null });
  accepts(bossStateSchema, DEFEATED_BOSS);
  rejects(bossStateSchema, { ...DEFEATED_BOSS, confirmedHp: 1 });
  rejects(bossStateSchema, { ...DEFEATED_BOSS, confirmedHp: -1 });
  rejects(bossStateSchema, { ...DEFEATED_BOSS, stateVersion: -1 });
  rejects(bossStateSchema, { confirmedHp: 3, stateVersion: 0 });
});

test("攻撃の結果は命中確定と討伐後の不成立を区別する", () => {
  accepts(attackResultSchema, HIT);
  accepts(attackResultSchema, DECISIVE_HIT);
  accepts(attackResultSchema, REJECTED);
  rejects(attackResultSchema, { ...HIT, outcome: "missed" });
});

test("決定打は HP を 0 にした命中だけ", () => {
  rejects(attackResultSchema, { ...HIT, decisive: true });
  rejects(attackResultSchema, { ...DECISIVE_HIT, decisive: false });
});

test("不成立は討伐後に限り、自分自身を決定打として指せない", () => {
  rejects(attackResultSchema, { ...REJECTED, confirmedHp: 1 });
  rejects(attackResultSchema, { ...REJECTED, decisiveAttackId: REJECTED.attackId });
  rejects(attackResultSchema, { ...REJECTED, decisiveAttackId: undefined });
});

test("確定状態の読出しは、勝者の根拠になる決定打を含む", () => {
  accepts(confirmedSnapshotSchema, {
    boss: DEFEATED_BOSS,
    attackResults: [DECISIVE_HIT, REJECTED],
  });
  accepts(confirmedSnapshotSchema, {
    boss: { confirmedHp: 3, stateVersion: 0, lastHit: null },
    attackResults: [],
  });
  rejects(confirmedSnapshotSchema, { boss: DEFEATED_BOSS, attackResults: [REJECTED] });
  rejects(confirmedSnapshotSchema, { boss: DEFEATED_BOSS, attackResults: [] });
});

test("確定状態の読出しは、勝者と合わない決定打や重複した結果を受け付けない", () => {
  const otherDecisiveHit = { ...DECISIVE_HIT, attackId: "attack-ren-2" };
  const undefeatedBoss = { confirmedHp: 0, stateVersion: 1, lastHit: null };

  rejects(confirmedSnapshotSchema, {
    boss: DEFEATED_BOSS,
    attackResults: [DECISIVE_HIT, otherDecisiveHit],
  });
  rejects(confirmedSnapshotSchema, { boss: undefeatedBoss, attackResults: [DECISIVE_HIT] });
  rejects(confirmedSnapshotSchema, {
    boss: DEFEATED_BOSS,
    attackResults: [{ ...DECISIVE_HIT, playerId: "aoi" }],
  });
  rejects(confirmedSnapshotSchema, {
    boss: DEFEATED_BOSS,
    attackResults: [DECISIVE_HIT, DECISIVE_HIT],
  });
});

test("端末は攻撃の表示状態を区別する", () => {
  assert.deepEqual(
    attackDisplayStatusSchema.options.map((status) => ATTACK_DISPLAY_STATUS_LABEL[status]),
    ["送信中", "受付済み", "命中確定", "討伐後のため不成立", "失敗"],
  );
  attackDisplayStatusSchema.options.forEach((status) => {
    accepts(terminalDisplaySchema, { ...DISPLAY, attacks: [{ attackId: AOI_ATTACK_ID, status }] });
  });
});

test("端末の表示は、未知の状態、負の HP、同じ攻撃の重複を受け付けない", () => {
  const sending = { attackId: AOI_ATTACK_ID, status: "sending" };

  accepts(terminalDisplaySchema, DISPLAY);
  rejects(terminalDisplaySchema, { ...DISPLAY, attacks: [{ ...sending, status: "defeated" }] });
  rejects(terminalDisplaySchema, { ...DISPLAY, displayedHp: -1 });
  rejects(terminalDisplaySchema, { ...DISPLAY, lastReceivedVersion: undefined });
  rejects(terminalDisplaySchema, { ...DISPLAY, attacks: [sending, sending] });
});

test("観測点ごとに表示名があり、参照構成の記録はどの観測点も契約に適合する", () => {
  const logs = [
    ...E1_REFERENCE_SYNC_LOG,
    ...E2_REFERENCE_SYNC_LOG,
    ...E3_REFERENCE_ASYNC_LOG,
    ...E4_REFERENCE_NOTIFIED_LOG,
  ];

  observationPointSchema.options.forEach((point) => {
    assert.notEqual(OBSERVATION_POINT_LABEL[point], "");
    assert.ok(logs.some((event) => event.point === point));
  });
  logs.forEach((event) => accepts(observationEventSchema, event));
});

test("観測イベントは応答の代わりにエラーを持てる", () => {
  const event = { ...accepted(AOI_ATTACK_ID, "aoi"), runId: "run-1", sequence: 1 };

  accepts(observationEventSchema, { ...event, outcome: { status: "failed", reason: "接続断" } });
  rejects(observationEventSchema, { ...event, outcome: { status: "failed", reason: "" } });
  rejects(observationEventSchema, { ...event, outcome: { status: "failed" } });
  rejects(observationEventSchema, { ...event, outcome: { status: "observed" } });
});

test("観測イベントは未知の観測点や出所、欠けた項目を受け付けない", () => {
  const event = { ...pressed(AOI_ATTACK_ID, "aoi"), runId: "run-1", sequence: 1 };

  accepts(observationEventSchema, event);
  rejects(observationEventSchema, { ...event, point: "teleported" });
  rejects(observationEventSchema, { ...event, source: "lambda" });
  rejects(observationEventSchema, { ...event, attackId: null });
  rejects(observationEventSchema, { ...event, terminalPlayerId: null });
  rejects(observationEventSchema, { ...event, sequence: 0 });
  rejects(observationEventSchema, { ...event, runId: undefined });
  rejects(observationEventSchema, { ...event, outcome: { status: "observed", response: null } });
});

test("確定状態の読出しは、攻撃にも端末にも結び付かない", () => {
  const read = E2_REFERENCE_SYNC_LOG.find((event) => event.point === "confirmedStateRead");

  accepts(observationEventSchema, read);
  rejects(observationEventSchema, { ...read, attackId: AOI_ATTACK_ID });
  rejects(observationEventSchema, { ...read, terminalPlayerId: "aoi" });
});

test("観測記録は空でもよく、別の実行の混在と観測番号の重複は受け付けない", () => {
  const first = { ...pressed(AOI_ATTACK_ID, "aoi"), runId: "run-1", sequence: 1 };
  const second = { ...accepted(AOI_ATTACK_ID, "aoi"), runId: "run-1", sequence: 2 };

  accepts(observationLogSchema, []);
  accepts(observationLogSchema, [first, second]);
  rejects(observationLogSchema, [first, { ...second, runId: "run-2" }]);
  rejects(observationLogSchema, [first, { ...second, sequence: first.sequence }]);
  rejects(observationLogSchema, "run-1");
});
