import { Hono, type Context } from "hono";
import { submitAttackRequestSchema } from "../../domain/worldBoss/attackSubmission.ts";
import {
  holdAttackRequestSchema,
  releaseAttacksRequestSchema,
  type RefusedOperation,
} from "../../domain/worldBoss/experimentControl.ts";
import { experimentProcedureSchema } from "../../domain/worldBoss/experimentProcedure.ts";
import { parseRequestBody } from "../requestBody.ts";
import { readExperimentRecord } from "./experimentRig.ts";
import { armHold, type RunRefusal } from "./holdGate.ts";
import { runProcedure } from "./procedureRunner.ts";
import type { WorldBossDependencies } from "./runManager.ts";
import {
  pressFromTerminal,
  releaseToTerminals,
  resendDecisiveFromTerminal,
} from "./terminalReflection.ts";

const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;

export type RunRefusalResponder = (context: Context, refusal: RunRefusal) => Response;
type Outcome = { status: string } | RunRefusal | RefusedOperation;

const isRunRefusal = (outcome: Outcome): outcome is RunRefusal =>
  outcome.status === "unknownRun" || outcome.status === "runEnded";

const isRefusedOperation = (outcome: Outcome): outcome is RefusedOperation =>
  outcome.status === "refused" && "problems" in outcome;

export const respondToOutcome = (
  context: Context,
  outcome: Outcome,
  refusedRunResponse: RunRefusalResponder,
): Response => {
  if (isRunRefusal(outcome)) {
    return refusedRunResponse(context, outcome);
  }
  return isRefusedOperation(outcome)
    ? context.json({ error: outcome.problems.join("、") }, HTTP_CONFLICT)
    : context.json(outcome);
};

// 取り付け先からの相対の経路。画面は src/domain/worldBoss/experimentControl.ts の経路を使う
export const createExperimentRoutes = (
  dependencies: WorldBossDependencies,
  refusedRunResponse: RunRefusalResponder,
): Hono => {
  const routes = new Hono();
  const respond = (context: Context, outcome: Outcome): Response =>
    respondToOutcome(context, outcome, refusedRunResponse);
  routes.get("/runs/:runId/experiment", (context) =>
    respond(context, readExperimentRecord(dependencies, context.req.param("runId"))),
  );
  routes.post("/runs/:runId/experiment/holds", async (context) => {
    const parsed = await parseRequestBody(context, holdAttackRequestSchema);
    return parsed.ok
      ? respond(context, armHold(dependencies, context.req.param("runId"), parsed.body))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  routes.post("/runs/:runId/experiment/presses", async (context) => {
    const parsed = await parseRequestBody(context, submitAttackRequestSchema);
    return parsed.ok
      ? respond(
          context,
          await pressFromTerminal(dependencies, context.req.param("runId"), parsed.body),
        )
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  routes.post("/runs/:runId/experiment/releases", async (context) => {
    const parsed = await parseRequestBody(context, releaseAttacksRequestSchema);
    const runId = context.req.param("runId");
    return parsed.ok
      ? respond(context, await releaseToTerminals(dependencies, runId, parsed.body.attackIds))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  routes.post("/runs/:runId/experiment/decisive-resends", async (context) =>
    respond(context, await resendDecisiveFromTerminal(dependencies, context.req.param("runId"))),
  );
  routes.post("/runs/:runId/experiment/procedure", async (context) => {
    const parsed = await parseRequestBody(context, experimentProcedureSchema);
    return parsed.ok
      ? respond(context, await runProcedure(dependencies, context.req.param("runId"), parsed.body))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  return routes;
};
