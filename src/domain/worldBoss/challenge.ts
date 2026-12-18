import { z } from "zod";
import { damageSchema } from "./attack.ts";
import { playerIdSchema } from "./player.ts";

export const ATTACK_DAMAGE = 1;

// 初期HP はお題では決めず、実験ごとに決める
export const initialHpSchema = z.int().positive();

// 設計者が実験の前に宣言すること。達成の判断材料であり、教材は採点に使わない
export const designerDeclarationSchema = z.object({
  lastHitRule: z.string().min(1),
  attackButtonPromise: z.string().min(1),
  displayDelayTolerance: z.string().min(1),
});
export type DesignerDeclaration = z.infer<typeof designerDeclarationSchema>;

// 実行に付けて保存する宣言。書かなかった項目は持たない。採点に使わないので、未記入でも実験は始められる
export const runDeclarationSchema = designerDeclarationSchema.partial();
export type RunDeclaration = z.infer<typeof runDeclarationSchema>;

export const DECLARATION_PROMPT: Record<keyof DesignerDeclaration, string> = {
  lastHitRule: "あなたのいう「最後」とは何ですか",
  attackButtonPromise: "攻撃ボタンは何を約束しますか",
  displayDelayTolerance: "表示の遅れをどこまで許しますか",
};

export const worldBossChallengeSchema = z.object({
  title: z.string().min(1),
  brief: z.string().min(1),
  addedConditions: z.array(z.string().min(1)),
  players: z.array(playerIdSchema),
  attackDamage: damageSchema,
});
export type WorldBossChallenge = z.infer<typeof worldBossChallengeSchema>;

export const WORLD_BOSS_CHALLENGE: WorldBossChallenge = {
  title: "世界ボス戦の攻撃を受け付けよう",
  brief:
    "世界中のプレイヤーが一体のボスを攻撃します。攻撃ボタンにはすぐ手応えがほしい。仲間と同じHPを削っている様子も見たい。そして討伐時には「最後の一撃」の称号を一人に贈りたい。あなたなら、攻撃の受付、HPの更新、称号の確定をどう設計しますか？",
  addedConditions: ["一方のプレイヤーだけ通知が遅れたら？", "最後の二人が同時に押したら？"],
  players: [...playerIdSchema.options],
  attackDamage: ATTACK_DAMAGE,
};

export const WORLD_BOSS_SUMMARY = "HPの計算が止まっている間も、攻撃を受け付けるには？";
