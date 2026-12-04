import { Hono } from "hono";
import { designSchema } from "../domain/design.ts";
import type { EmulatorStatus } from "../domain/emulatorStatus.ts";
import type { RunnerHealth } from "../domain/runnerHealth.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import { EMULATOR_ENDPOINT, EMULATOR_START_COMMAND } from "../emulator/location.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import { applyDesign } from "./provisioning/applyDesign.ts";
import { parseRequestBody } from "./requestBody.ts";

const HTTP_BAD_REQUEST = 400;

export type RunnerDependencies = {
  checkEmulatorHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
};

const toEmulatorStatus = (health: EmulatorHealth): EmulatorStatus =>
  health.reachable
    ? { reachable: true, endpoint: EMULATOR_ENDPOINT }
    : { reachable: false, reason: health.reason, retryCommand: EMULATOR_START_COMMAND };

export const createRunnerApp = ({ checkEmulatorHealth, gateway }: RunnerDependencies): Hono => {
  const app = new Hono();
  app.get("/api/health", (context) => {
    const health: RunnerHealth = { status: "ok" };
    return context.json(health);
  });
  app.get("/api/emulator", async (context) =>
    context.json(toEmulatorStatus(await checkEmulatorHealth())),
  );
  app.post("/api/design/apply", async (context) => {
    const parsed = await parseRequestBody(context, designSchema);
    return parsed.ok
      ? context.json(await applyDesign(gateway, parsed.body))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  return app;
};
