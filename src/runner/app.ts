import { createOrderRoutes } from "./orders/routes.ts";
import { Hono } from "hono";
import type { EmulatorStatus } from "../domain/emulatorStatus.ts";
import type { RunnerHealth } from "../domain/runnerHealth.ts";
import { WORLD_BOSS_API_BASE } from "../domain/worldBoss/run.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import type { AwsBackend } from "./awsBackend.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import { createWorldBossRoutes } from "./worldBoss/routes.ts";
import type { WorldBossDependencies } from "./worldBoss/runManager.ts";

export type RunnerDependencies = {
  backend: AwsBackend;
  checkEmulatorHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  now: () => Date;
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
  now,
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
  app.route("/api", createOrderRoutes(gateway, now));
  return app;
};
