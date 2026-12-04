import { z } from "zod";
import { attackIdSchema, damageSchema } from "./attack.ts";
import { playerIdSchema } from "./player.ts";

export const DEFEATED_HP = 0;
export const INITIAL_STATE_VERSION = 0;

export const hpSchema = z.int().nonnegative();

// ボスの確定状態が変わるたびに進む。不成立の攻撃は確定状態を変えないので進めない
export const stateVersionSchema = z.int().nonnegative();

export const lastHitSchema = z.object({
  winnerPlayerId: playerIdSchema,
  decisiveAttackId: attackIdSchema,
});
export type LastHit = z.infer<typeof lastHitSchema>;

export const bossStateSchema = z
  .object({
    confirmedHp: hpSchema,
    stateVersion: stateVersionSchema,
    lastHit: lastHitSchema.nullable(),
  })
  .superRefine((boss, context) => {
    if (boss.lastHit !== null && boss.confirmedHp !== DEFEATED_HP) {
      context.addIssue({ code: "custom", message: "討伐前のボスに勝者は記録できません" });
    }
  });
export type BossState = z.infer<typeof bossStateSchema>;

// confirmedHp と stateVersion は、この攻撃を判定した直後の確定状態
const attackResultBaseSchema = z.object({
  attackId: attackIdSchema,
  playerId: playerIdSchema,
  damage: damageSchema,
  confirmedHp: hpSchema,
  stateVersion: stateVersionSchema,
});

const hitConfirmedSchema = attackResultBaseSchema.extend({
  outcome: z.literal("hitConfirmed"),
  decisive: z.boolean(),
});

const rejectedAfterDefeatSchema = attackResultBaseSchema.extend({
  outcome: z.literal("rejectedAfterDefeat"),
  decisiveAttackId: attackIdSchema,
});

const attackResultShapeSchema = z.discriminatedUnion("outcome", [
  hitConfirmedSchema,
  rejectedAfterDefeatSchema,
]);

const attackResultProblemsOf = (result: z.infer<typeof attackResultShapeSchema>): string[] => {
  const defeated = result.confirmedHp === DEFEATED_HP;
  if (result.outcome === "hitConfirmed") {
    return result.decisive === defeated ? [] : ["決定打は HP を 0 にした命中だけです"];
  }
  return [
    ...(defeated ? [] : ["討伐前の攻撃を不成立にはできません"]),
    ...(result.decisiveAttackId === result.attackId ? ["不成立の攻撃は決定打になれません"] : []),
  ];
};

export const attackResultSchema = attackResultShapeSchema.superRefine((result, context) => {
  attackResultProblemsOf(result).forEach((message) => {
    context.addIssue({ code: "custom", message: `${message}: ${result.attackId}` });
  });
});
export type AttackResult = z.infer<typeof attackResultSchema>;

const duplicatedIds = (ids: string[]): string[] => [
  ...new Set(ids.filter((id, index) => ids.indexOf(id) !== index)),
];

const isDecisiveHit = (result: AttackResult): boolean =>
  result.outcome === "hitConfirmed" && result.decisive;

const isLastHit = (result: AttackResult, lastHit: LastHit | null): boolean =>
  lastHit !== null &&
  isDecisiveHit(result) &&
  result.attackId === lastHit.decisiveAttackId &&
  result.playerId === lastHit.winnerPlayerId;

const snapshotProblemsOf = (boss: BossState, attackResults: AttackResult[]): string[] => {
  const lastHit = boss.lastHit;
  return [
    ...duplicatedIds(attackResults.map((result) => result.attackId)).map(
      (attackId) => `攻撃の結果が重複しています: ${attackId}`,
    ),
    ...attackResults
      .filter((result) => isDecisiveHit(result) && !isLastHit(result, lastHit))
      .map((result) => `勝者の記録と合わない決定打があります: ${result.attackId}`),
    ...(lastHit !== null && !attackResults.some((result) => isLastHit(result, lastHit))
      ? [`勝者の決定打の結果がありません: ${lastHit.decisiveAttackId}`]
      : []),
  ];
};

// 保存先を読み出した時点の確定状態。勝者の根拠は attackResults の決定打から読める
export const confirmedSnapshotSchema = z
  .object({ boss: bossStateSchema, attackResults: z.array(attackResultSchema) })
  .superRefine((snapshot, context) => {
    snapshotProblemsOf(snapshot.boss, snapshot.attackResults).forEach((message) => {
      context.addIssue({ code: "custom", message });
    });
  });
export type ConfirmedSnapshot = z.infer<typeof confirmedSnapshotSchema>;
