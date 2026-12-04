import { z } from "zod";
import { attackIdSchema } from "./attack.ts";
import { hpSchema, stateVersionSchema } from "./bossState.ts";
import { playerIdSchema } from "./player.ts";

export const attackDisplayStatusSchema = z.enum([
  "sending",
  "accepted",
  "hitConfirmed",
  "rejectedAfterDefeat",
  "failed",
]);
export type AttackDisplayStatus = z.infer<typeof attackDisplayStatusSchema>;

export const ATTACK_DISPLAY_STATUS_LABEL: Record<AttackDisplayStatus, string> = {
  sending: "送信中",
  accepted: "受付済み",
  hitConfirmed: "命中確定",
  rejectedAfterDefeat: "討伐後のため不成立",
  failed: "失敗",
};

export const attackDisplaySchema = z.object({
  attackId: attackIdSchema,
  status: attackDisplayStatusSchema,
});
export type AttackDisplay = z.infer<typeof attackDisplaySchema>;

// 端末が見せている内容。確定状態とは別に進み、遅れることも食い違うこともある
export const terminalDisplaySchema = z
  .object({
    playerId: playerIdSchema,
    displayedHp: hpSchema,
    lastReceivedVersion: stateVersionSchema,
    attacks: z.array(attackDisplaySchema),
  })
  .superRefine((display, context) => {
    const attackIds = display.attacks.map((attack) => attack.attackId);
    if (new Set(attackIds).size !== attackIds.length) {
      context.addIssue({ code: "custom", message: "同じ攻撃の表示が重複しています" });
    }
  });
export type TerminalDisplay = z.infer<typeof terminalDisplaySchema>;
