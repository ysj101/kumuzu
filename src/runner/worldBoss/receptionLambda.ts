import { z } from "zod";
import { submitAttackRequestSchema } from "../../domain/worldBoss/attackSubmission.ts";
import type { RunId } from "../../domain/worldBoss/attack.ts";
import { receiveAttack } from "./attackReception.ts";
import type { WorldBossDependencies } from "./runManager.ts";

// 関数URLのイベントのうち、攻撃受付で使うJSON POSTだけをアプリ内で扱う。
// 実行IDは呼び出し先で固定し、リクエスト本文から変更させない。
type AttackHttpEvent = {
  requestContext: { http: { method: string } };
  body: string;
};

export const invokeReceptionLambda = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  event: AttackHttpEvent,
) => {
  if (event.requestContext.http.method !== "POST") {
    return { status: "invalidRequest", error: "攻撃はPOSTで送信してください" } as const;
  }
  let body: unknown;
  try {
    body = JSON.parse(event.body);
  } catch {
    return { status: "invalidRequest", error: "攻撃の本文がJSONではありません" } as const;
  }
  const parsed = submitAttackRequestSchema.safeParse(body);
  if (!parsed.success) {
    return { status: "invalidRequest", error: z.prettifyError(parsed.error) } as const;
  }
  return receiveAttack(dependencies, runId, parsed.data);
};
