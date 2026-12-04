import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeAttack, type JudgedAttack } from "../src/domain/worldBoss/attackJudgement.ts";
import {
  attackResultSchema,
  bossStateSchema,
  type BossState,
} from "../src/domain/worldBoss/bossState.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID } from "./world_boss_fixtures.ts";

const AOI_ATTACK: JudgedAttack = { attackId: AOI_ATTACK_ID, playerId: "aoi", damage: 1 };
const REN_ATTACK: JudgedAttack = { attackId: REN_ATTACK_ID, playerId: "ren", damage: 1 };

const aliveBoss = (confirmedHp: number, stateVersion: number): BossState => ({
  confirmedHp,
  stateVersion,
  lastHit: null,
});

const BOSS_DEFEATED_BY_REN: BossState = {
  confirmedHp: 0,
  stateVersion: 4,
  lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
};

test("HP が残る命中は、HP を減らしてバージョンを一つ進め、勝者を決めない", () => {
  assert.deepEqual(judgeAttack(aliveBoss(3, 0), AOI_ATTACK), {
    outcome: "hitConfirmed",
    judgedStateVersion: 0,
    bossAfterHit: { confirmedHp: 2, stateVersion: 1, lastHit: null },
    result: {
      attackId: AOI_ATTACK_ID,
      playerId: "aoi",
      damage: 1,
      outcome: "hitConfirmed",
      confirmedHp: 2,
      stateVersion: 1,
      decisive: false,
    },
  });
});

test("HP を 0 にする命中は決定打で、攻撃したプレイヤーと攻撃ID を勝者に記録する", () => {
  assert.deepEqual(judgeAttack(aliveBoss(1, 7), REN_ATTACK), {
    outcome: "hitConfirmed",
    judgedStateVersion: 7,
    bossAfterHit: {
      confirmedHp: 0,
      stateVersion: 8,
      lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
    },
    result: {
      attackId: REN_ATTACK_ID,
      playerId: "ren",
      damage: 1,
      outcome: "hitConfirmed",
      confirmedHp: 0,
      stateVersion: 8,
      decisive: true,
    },
  });
});

test("HP が 2 から 1 になる命中は、まだ決定打ではない", () => {
  const judgement = judgeAttack(aliveBoss(2, 1), AOI_ATTACK);

  assert.equal(judgement.outcome, "hitConfirmed");
  assert.deepEqual(judgement.bossAfterHit, { confirmedHp: 1, stateVersion: 2, lastHit: null });
  assert.equal(attackResultSchema.parse(judgement.result).outcome, "hitConfirmed");
});

test("残り HP ちょうどのダメージも、残り HP を超えるダメージも、HP を 0 にする決定打になる", () => {
  [2, 3, 100].forEach((damage) => {
    const judgement = judgeAttack(aliveBoss(2, 0), { ...AOI_ATTACK, damage });

    assert.equal(judgement.outcome, "hitConfirmed", String(damage));
    assert.equal(judgement.bossAfterHit.confirmedHp, 0, String(damage));
    assert.equal(judgement.bossAfterHit.lastHit?.winnerPlayerId, "aoi", String(damage));
    assert.equal(judgement.result.damage, damage);
  });
});

test("討伐後の攻撃は不成立で、状態バージョンを進めず、決定打の攻撃ID を指す", () => {
  assert.deepEqual(judgeAttack(BOSS_DEFEATED_BY_REN, AOI_ATTACK), {
    outcome: "rejectedAfterDefeat",
    judgedStateVersion: 4,
    result: {
      attackId: AOI_ATTACK_ID,
      playerId: "aoi",
      damage: 1,
      outcome: "rejectedAfterDefeat",
      confirmedHp: 0,
      stateVersion: 4,
      decisiveAttackId: REN_ATTACK_ID,
    },
  });
});

test("勝者自身の別の攻撃ID も、討伐後は不成立になる", () => {
  const judgement = judgeAttack(BOSS_DEFEATED_BY_REN, { ...REN_ATTACK, attackId: "attack-ren-2" });

  assert.equal(judgement.outcome, "rejectedAfterDefeat");
});

test("決定打と同じ攻撃ID が届いたら、新しく確定するものは無いと判定する", () => {
  assert.deepEqual(judgeAttack(BOSS_DEFEATED_BY_REN, REN_ATTACK), {
    outcome: "decisiveAlreadyConfirmed",
  });
});

test("判定は、攻撃に余分な項目があっても結果に持ち込まない", () => {
  const withRunId = { ...AOI_ATTACK, runId: "run-1" };

  const judgement = judgeAttack(aliveBoss(3, 0), withRunId);

  assert.equal(judgement.outcome, "hitConfirmed");
  assert.equal("runId" in judgement.result, false);
});

test("確定させる判定の結果とボスは、どれも契約に適合する", () => {
  const bosses = [aliveBoss(3, 0), aliveBoss(1, 2), BOSS_DEFEATED_BY_REN];

  bosses.forEach((boss) => {
    const judgement = judgeAttack(boss, AOI_ATTACK);

    assert.notEqual(judgement.outcome, "decisiveAlreadyConfirmed");
    if (judgement.outcome !== "decisiveAlreadyConfirmed") {
      assert.deepEqual(attackResultSchema.parse(judgement.result), judgement.result);
    }
    if (judgement.outcome === "hitConfirmed") {
      assert.deepEqual(bossStateSchema.parse(judgement.bossAfterHit), judgement.bossAfterHit);
    }
  });
});

test("判定は読んだボス状態を書き換えない", () => {
  const boss = aliveBoss(1, 0);

  judgeAttack(boss, AOI_ATTACK);

  assert.deepEqual(boss, aliveBoss(1, 0));
});

test("勝者の記録が無い討伐済みのボスは、攻撃ID を含むエラーで判定できない", () => {
  assert.throws(() => judgeAttack(aliveBoss(0, 3), AOI_ATTACK), new RegExp(AOI_ATTACK_ID));
});
