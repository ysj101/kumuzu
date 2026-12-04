import { z } from "zod";
import { playerIdSchema } from "./player.ts";

export const runIdSchema = z.string().min(1);
export type RunId = z.infer<typeof runIdSchema>;

// 通信の再試行では同じ attackId を使う。別の attackId は別の攻撃として数える
export const attackIdSchema = z.string().min(1);
export type AttackId = z.infer<typeof attackIdSchema>;

export const damageSchema = z.int().positive();

export const attackSchema = z.object({
  runId: runIdSchema,
  attackId: attackIdSchema,
  playerId: playerIdSchema,
  damage: damageSchema,
});
export type Attack = z.infer<typeof attackSchema>;
