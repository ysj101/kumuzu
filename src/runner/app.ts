import { Hono } from "hono";
import type { EmulatorStatus } from "../domain/emulatorStatus.ts";
import type { RunnerHealth } from "../domain/runnerHealth.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import { EMULATOR_ENDPOINT, EMULATOR_START_COMMAND } from "../emulator/location.ts";

export type RunnerDependencies = {
  checkEmulatorHealth: () => Promise<EmulatorHealth>;
};

const toEmulatorStatus = (health: EmulatorHealth): EmulatorStatus =>
  health.reachable
    ? { reachable: true, endpoint: EMULATOR_ENDPOINT }
    : { reachable: false, reason: health.reason, retryCommand: EMULATOR_START_COMMAND };

export const createRunnerApp = ({ checkEmulatorHealth }: RunnerDependencies): Hono => {
  const app = new Hono();
  app.get("/api/health", (context) => {
    const health: RunnerHealth = { status: "ok" };
    return context.json(health);
  });
  app.get("/api/emulator", async (context) =>
    context.json(toEmulatorStatus(await checkEmulatorHealth())),
  );
  return app;
};
