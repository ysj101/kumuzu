import { Hono } from "hono";
import { refreshTerminalsRequestSchema } from "../../domain/worldBoss/terminalControl.ts";
import { parseRequestBody } from "../requestBody.ts";
import { respondToOutcome, type RunRefusalResponder } from "./experimentRoutes.ts";
import { observeConfirmedState } from "./procedureRunner.ts";
import type { WorldBossDependencies } from "./runManager.ts";
import { refreshTerminals } from "./terminalReflection.ts";

const HTTP_BAD_REQUEST = 400;

// 取り付け先からの相対の経路。画面は src/domain/worldBoss/terminalControl.ts の経路を使う
export const createTerminalRoutes = (
  dependencies: WorldBossDependencies,
  refusedRunResponse: RunRefusalResponder,
): Hono => {
  const routes = new Hono();
  routes.post("/runs/:runId/experiment/terminal-refreshes", async (context) => {
    const parsed = await parseRequestBody(context, refreshTerminalsRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const { playerIds } = parsed.body;
    const refreshed = await refreshTerminals(dependencies, context.req.param("runId"), {
      action: "refreshTerminals",
      playerIds,
    });
    return respondToOutcome(context, refreshed, refusedRunResponse);
  });
  routes.post("/runs/:runId/experiment/confirmed-state-reads", async (context) =>
    respondToOutcome(
      context,
      await observeConfirmedState(dependencies, context.req.param("runId")),
      refusedRunResponse,
    ),
  );
  return routes;
};
