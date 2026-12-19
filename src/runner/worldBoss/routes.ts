import { Hono, type Context } from "hono";
import { invokeReceptionLambda } from "./receptionLambda.ts";
import { startRunRequestSchema } from "../../domain/worldBoss/run.ts";
import { rerunRequestSchema } from "../../domain/worldBoss/runRecords.ts";
import { parseRequestBody } from "../requestBody.ts";
import { readObservations } from "./attackReception.ts";
import { listRunRecords } from "./experimentRig.ts";
import { createExperimentRoutes } from "./experimentRoutes.ts";
import { createNotificationRoutes } from "./notificationRoutes.ts";
import { rerunFrom } from "./rerun.ts";
import { createWorkerRoutes } from "./workerRoutes.ts";
import {
  endRun,
  readRunState,
  startRun,
  type RunAlreadyEnded,
  type UnknownRun,
  type WorldBossDependencies,
} from "./runManager.ts";
import { createTerminalRoutes } from "./terminalRoutes.ts";

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

const unknownRunResponse = (context: Context, { runId }: UnknownRun): Response =>
  context.json({ error: `実行 ${runId} はありません` }, HTTP_NOT_FOUND);

const refusedRunResponse = (context: Context, refusal: UnknownRun | RunAlreadyEnded): Response =>
  refusal.status === "unknownRun"
    ? unknownRunResponse(context, refusal)
    : context.json({ error: `実行 ${refusal.run.runId} は終了しています` }, HTTP_CONFLICT);

// 取り付け先からの相対の経路。画面は src/domain/worldBoss/ の経路を使う
export const createWorldBossRoutes = (dependencies: WorldBossDependencies): Hono => {
  const routes = new Hono();
  routes.route("/", createExperimentRoutes(dependencies, refusedRunResponse));
  routes.route("/", createTerminalRoutes(dependencies, refusedRunResponse));
  routes.route("/", createWorkerRoutes(dependencies, refusedRunResponse));
  routes.route("/", createNotificationRoutes(dependencies, refusedRunResponse));
  routes.post("/runs", async (context) => {
    const parsed = await parseRequestBody(context, startRunRequestSchema);
    return parsed.ok
      ? context.json(await startRun(dependencies, parsed.body))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  routes.get("/runs", (context) => context.json(listRunRecords(dependencies)));
  routes.post("/runs/:runId/reruns", async (context) => {
    const parsed = await parseRequestBody(context, rerunRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const result = await rerunFrom(dependencies, context.req.param("runId"), parsed.body);
    return result.status === "unknownRun"
      ? unknownRunResponse(context, result)
      : context.json(result);
  });
  routes.get("/runs/:runId/confirmed", async (context) => {
    const result = await readRunState(dependencies, context.req.param("runId"));
    return result.status === "unknownRun" || result.status === "runEnded"
      ? refusedRunResponse(context, result)
      : context.json(result);
  });
  routes.post("/runs/:runId/attacks", async (context) => {
    const result = await invokeReceptionLambda(dependencies, context.req.param("runId"), {
      requestContext: { http: { method: context.req.method } },
      body: await context.req.text(),
    });
    if (result.status === "invalidRequest")
      return context.json({ error: result.error }, HTTP_BAD_REQUEST);
    return result.status === "unknownRun" || result.status === "runEnded"
      ? refusedRunResponse(context, result)
      : context.json(result);
  });
  routes.get("/runs/:runId/observations", (context) => {
    const result = readObservations(dependencies, context.req.param("runId"));
    return result.status === "unknownRun"
      ? unknownRunResponse(context, result)
      : context.json(result);
  });
  routes.post("/runs/:runId/end", async (context) => {
    const result = await endRun(dependencies, context.req.param("runId"));
    return result.status === "unknownRun"
      ? unknownRunResponse(context, result)
      : context.json(result);
  });
  return routes;
};
