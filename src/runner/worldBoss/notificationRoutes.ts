import { Hono } from "hono";
import { notificationTargetRequestSchema } from "../../domain/worldBoss/notificationControl.ts";
import { parseRequestBody } from "../requestBody.ts";
import { respondToOutcome, type RunRefusalResponder } from "./experimentRoutes.ts";
import {
  holdNotifications,
  readNotificationStatus,
  releaseNotifications,
} from "./notificationHold.ts";
import type { WorldBossDependencies } from "./runManager.ts";

const HTTP_BAD_REQUEST = 400;

// 取り付け先からの相対の経路。画面は src/domain/worldBoss/notificationControl.ts の経路を使う
export const createNotificationRoutes = (
  dependencies: WorldBossDependencies,
  refusedRunResponse: RunRefusalResponder,
): Hono => {
  const routes = new Hono();
  routes.get("/runs/:runId/experiment/notifications", (context) =>
    respondToOutcome(
      context,
      readNotificationStatus(dependencies, context.req.param("runId")),
      refusedRunResponse,
    ),
  );
  routes.post("/runs/:runId/experiment/notifications/holds", async (context) => {
    const parsed = await parseRequestBody(context, notificationTargetRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const held = holdNotifications(dependencies, context.req.param("runId"), parsed.body.playerId);
    return respondToOutcome(context, held, refusedRunResponse);
  });
  routes.post("/runs/:runId/experiment/notifications/releases", async (context) => {
    const parsed = await parseRequestBody(context, notificationTargetRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const { playerId } = parsed.body;
    const released = releaseNotifications(dependencies, context.req.param("runId"), playerId);
    return respondToOutcome(context, released, refusedRunResponse);
  });
  return routes;
};
