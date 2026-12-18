import { Hono } from "hono";
import { designSchema, findNode } from "../domain/orders/design.ts";
import type { EmulatorStatus } from "../domain/emulatorStatus.ts";
import { canReceiveFrom } from "../domain/orders/nodeOperations.ts";
import { inputRequestSchema, receiveRequestSchema } from "../domain/orders/runRecord.ts";
import type { RunnerHealth } from "../domain/runnerHealth.ts";
import { WORLD_BOSS_API_BASE } from "../domain/worldBoss/run.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import type { AwsBackend } from "./awsBackend.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import { applyDesign } from "./provisioning/applyDesign.ts";
import { parseRequestBody } from "./requestBody.ts";
import { executeInput, executeReceive } from "./runs/executeRun.ts";
import type { RunHistory } from "./runs/runHistory.ts";
import { createWorldBossRoutes } from "./worldBoss/routes.ts";
import type { WorldBossDependencies } from "./worldBoss/runManager.ts";

const HTTP_BAD_REQUEST = 400;
const NODE_NOT_IN_DESIGN = "対象のノードが構成にありません";
const CANNOT_RECEIVE_FROM_NODE =
  "トピックはメッセージを保持しないので受信できません。購読しているキューを調べてください";

export type RunnerDependencies = {
  backend: AwsBackend;
  checkEmulatorHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  history: RunHistory;
  worldBoss: WorldBossDependencies;
};

const toEmulatorStatus = (health: EmulatorHealth, backend: AwsBackend): EmulatorStatus =>
  health.reachable
    ? { reachable: true, endpoint: backend.endpoint }
    : { reachable: false, reason: health.reason, retryCommand: backend.retryCommand };

export const createRunnerApp = ({
  backend,
  checkEmulatorHealth,
  gateway,
  history,
  worldBoss,
}: RunnerDependencies): Hono => {
  const app = new Hono();
  app.route(WORLD_BOSS_API_BASE, createWorldBossRoutes(worldBoss));
  app.get("/api/health", (context) => {
    const health: RunnerHealth = { status: "ok" };
    return context.json(health);
  });
  app.get("/api/emulator", async (context) =>
    context.json(toEmulatorStatus(await checkEmulatorHealth(), backend)),
  );
  app.post("/api/design/apply", async (context) => {
    const parsed = await parseRequestBody(context, designSchema);
    return parsed.ok
      ? context.json(await applyDesign(gateway, parsed.body))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  app.get("/api/runs", (context) => context.json(history.list()));
  app.post("/api/runs/input", async (context) => {
    const parsed = await parseRequestBody(context, inputRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const { design, nodeId, payload } = parsed.body;
    const node = findNode(design, nodeId);
    return node === undefined
      ? context.json({ error: NODE_NOT_IN_DESIGN }, HTTP_BAD_REQUEST)
      : context.json(await executeInput({ gateway, history }, design, node, payload));
  });
  app.post("/api/runs/receive", async (context) => {
    const parsed = await parseRequestBody(context, receiveRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const { design, nodeId } = parsed.body;
    const node = findNode(design, nodeId);
    if (node === undefined) {
      return context.json({ error: NODE_NOT_IN_DESIGN }, HTTP_BAD_REQUEST);
    }
    return canReceiveFrom(node.kind)
      ? context.json(await executeReceive({ gateway, history }, design, node))
      : context.json({ error: CANNOT_RECEIVE_FROM_NODE }, HTTP_BAD_REQUEST);
  });
  return app;
};
