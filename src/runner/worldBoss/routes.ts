import { Hono } from "hono";
import { startRunRequestSchema } from "../../domain/worldBoss/run.ts";
import { parseRequestBody } from "../requestBody.ts";
import { endRun, readRunState, startRun, type WorldBossDependencies } from "./runManager.ts";

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

const unknownRunError = (runId: string) => ({ error: `実行 ${runId} はありません` });

// 取り付け先からの相対の経路。画面は src/domain/worldBoss/run.ts の経路を使う
export const createWorldBossRoutes = (dependencies: WorldBossDependencies): Hono => {
  const routes = new Hono();
  routes.post("/runs", async (context) => {
    const parsed = await parseRequestBody(context, startRunRequestSchema);
    return parsed.ok
      ? context.json(await startRun(dependencies, parsed.body))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  routes.get("/runs/:runId/confirmed", async (context) => {
    const result = await readRunState(dependencies, context.req.param("runId"));
    if (result.status === "unknownRun") {
      return context.json(unknownRunError(result.runId), HTTP_NOT_FOUND);
    }
    return result.status === "runEnded"
      ? context.json({ error: `実行 ${result.run.runId} は終了しています` }, HTTP_CONFLICT)
      : context.json(result);
  });
  routes.post("/runs/:runId/end", async (context) => {
    const result = await endRun(dependencies, context.req.param("runId"));
    return result.status === "unknownRun"
      ? context.json(unknownRunError(result.runId), HTTP_NOT_FOUND)
      : context.json(result);
  });
  return routes;
};
