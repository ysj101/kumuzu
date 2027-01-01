import { festivalRoutes } from "./festival.ts";
import { apiPath } from "../domain/reservation/model.ts";
import { reservationRoutes, type OpenDatabase } from "./reservation/routes.ts";
import { createOrderRoutes } from "./orders/routes.ts";
import { Hono } from "hono";
import type { EmulatorStatus } from "../domain/emulatorStatus.ts";
import type { RunnerHealth } from "../domain/runnerHealth.ts";
import { PRIVATE_DATABASE_API_BASE } from "../domain/privateDatabase/applyResult.ts";
import { WORLD_BOSS_API_BASE } from "../domain/worldBoss/run.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import type { AwsBackend } from "./awsBackend.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import type { PrivateNetwork } from "./privateDatabase/privateNetwork.ts";
import { createPrivateDatabaseRoutes } from "./privateDatabase/routes.ts";
import { createWorldBossRoutes } from "./worldBoss/routes.ts";
import type { WorldBossDependencies } from "./worldBoss/runManager.ts";

export type RunnerDependencies = {
  backend: AwsBackend;
  checkEmulatorHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  now: () => Date;
  worldBoss: WorldBossDependencies;
  openReservationDb?: OpenDatabase;
  privateNetwork: PrivateNetwork;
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
  openReservationDb,
  privateNetwork,
}: RunnerDependencies): Hono => {
  const app = new Hono();
  if (openReservationDb) app.route("/api/festival", festivalRoutes(openReservationDb));
  if (openReservationDb) app.route(apiPath, reservationRoutes(openReservationDb));
  app.route(WORLD_BOSS_API_BASE, createWorldBossRoutes(worldBoss));
  app.route(PRIVATE_DATABASE_API_BASE, createPrivateDatabaseRoutes(privateNetwork));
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
