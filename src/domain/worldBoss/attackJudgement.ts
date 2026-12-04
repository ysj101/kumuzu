import type { Attack } from "./attack.ts";
import { DEFEATED_HP, type AttackResult, type BossState, type LastHit } from "./bossState.ts";

const STATE_VERSION_STEP = 1;

export type JudgedAttack = Pick<Attack, "attackId" | "playerId" | "damage">;

// judgedStateVersion は判定の根拠にしたボスの版。保存先はボスがこの版のままのときだけ確定する
export type HitVerdict = {
  outcome: "hitConfirmed";
  judgedStateVersion: number;
  bossAfterHit: BossState;
  result: AttackResult;
};

export type RejectionVerdict = {
  outcome: "rejectedAfterDefeat";
  judgedStateVersion: number;
  result: AttackResult;
};

export type AttackVerdict = HitVerdict | RejectionVerdict;

// 決定打の攻撃ID がもう一度届いたときは、新しく確定するものが無い
export type AttackJudgement = AttackVerdict | { outcome: "decisiveAlreadyConfirmed" };

const identityOf = ({ attackId, playerId, damage }: JudgedAttack): JudgedAttack => ({
  attackId,
  playerId,
  damage,
});

// 残り HP を超えるダメージでも HP は 0 で止まる
const hitVerdictOf = (boss: BossState, attack: JudgedAttack): HitVerdict => {
  const confirmedHp = Math.max(DEFEATED_HP, boss.confirmedHp - attack.damage);
  const stateVersion = boss.stateVersion + STATE_VERSION_STEP;
  const decisive = confirmedHp === DEFEATED_HP;
  const lastHit: LastHit | null = decisive
    ? { winnerPlayerId: attack.playerId, decisiveAttackId: attack.attackId }
    : null;
  return {
    outcome: "hitConfirmed",
    judgedStateVersion: boss.stateVersion,
    bossAfterHit: { confirmedHp, stateVersion, lastHit },
    result: { ...identityOf(attack), outcome: "hitConfirmed", confirmedHp, stateVersion, decisive },
  };
};

const judgementAfterDefeat = (
  boss: BossState,
  lastHit: LastHit,
  attack: JudgedAttack,
): AttackJudgement => {
  if (lastHit.decisiveAttackId === attack.attackId) {
    return { outcome: "decisiveAlreadyConfirmed" };
  }
  return {
    outcome: "rejectedAfterDefeat",
    judgedStateVersion: boss.stateVersion,
    result: {
      ...identityOf(attack),
      outcome: "rejectedAfterDefeat",
      confirmedHp: boss.confirmedHp,
      stateVersion: boss.stateVersion,
      decisiveAttackId: lastHit.decisiveAttackId,
    },
  };
};

// 読んだボス状態と攻撃から、確定させる内容を決める。不成立は状態バージョンを進めない
export const judgeAttack = (boss: BossState, attack: JudgedAttack): AttackJudgement => {
  if (boss.confirmedHp !== DEFEATED_HP) {
    return hitVerdictOf(boss, attack);
  }
  if (boss.lastHit === null) {
    throw new Error(
      `討伐済みのボスに勝者の記録が無いため、攻撃 ${attack.attackId} を判定できません`,
    );
  }
  return judgementAfterDefeat(boss, boss.lastHit, attack);
};
