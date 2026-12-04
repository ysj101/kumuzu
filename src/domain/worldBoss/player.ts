import { z } from "zod";

export const playerIdSchema = z.enum(["aoi", "ren"]);
export type PlayerId = z.infer<typeof playerIdSchema>;

export const PLAYER_LABEL: Record<PlayerId, string> = { aoi: "アオイ", ren: "レン" };
