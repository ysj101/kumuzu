import { Hono, type Context } from "hono";
import type {
  RefusedOperation,
  WorkerControlResponse,
  WorkerStatusResponse,
} from "../../domain/worldBoss/experimentControl.ts";
import type { RunRefusal } from "./holdGate.ts";
import type { WorldBossDependencies } from "./runManager.ts";
import { readTallyWorkerStatus, resumeTallyWorker, stopTallyWorker } from "./workerControl.ts";

const HTTP_CONFLICT = 409;

type RunRefusalResponder = (context: Context, refusal: RunRefusal) => Response;
type Outcome = WorkerControlResponse | WorkerStatusResponse | RunRefusal;

const isRunRefusal = (outcome: Outcome): outcome is RunRefusal =>
  outcome.status === "unknownRun" || outcome.status === "runEnded";

const isRefusedOperation = (outcome: Outcome): outcome is RefusedOperation =>
  outcome.status === "refused";

// 取り付け先からの相対の経路。画面は src/domain/worldBoss/experimentControl.ts の経路を使う
export const createWorkerRoutes = (
  dependencies: WorldBossDependencies,
  refusedRunResponse: RunRefusalResponder,
): Hono => {
  const routes = new Hono();
  const respond = (context: Context, outcome: Outcome): Response => {
    if (isRunRefusal(outcome)) {
      return refusedRunResponse(context, outcome);
    }
    return isRefusedOperation(outcome)
      ? context.json({ error: outcome.problems.join("、") }, HTTP_CONFLICT)
      : context.json(outcome);
  };
  routes.get("/runs/:runId/experiment/worker", (context) =>
    respond(context, readTallyWorkerStatus(dependencies, context.req.param("runId"))),
  );
  routes.post("/runs/:runId/experiment/worker/stop", async (context) =>
    respond(context, await stopTallyWorker(dependencies, context.req.param("runId"))),
  );
  routes.post("/runs/:runId/experiment/worker/resume", (context) =>
    respond(context, resumeTallyWorker(dependencies, context.req.param("runId"))),
  );
  return routes;
};
