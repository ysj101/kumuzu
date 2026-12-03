import { Hono } from "hono";
import type { RunnerHealth } from "../domain/runnerHealth.ts";

export const createRunnerApp = (): Hono => {
  const app = new Hono();
  app.get("/api/health", (context) => {
    const health: RunnerHealth = { status: "ok" };
    return context.json(health);
  });
  return app;
};
