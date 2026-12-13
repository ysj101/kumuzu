import type { Hono } from "hono";
import type { EmulatorHealth } from "../emulator/health.ts";
import { BROWSER_MOTO_BACKEND } from "./awsBackend.ts";
import { composeRunnerApp } from "./composeRunner.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import type { WorldBossStore } from "./worldBoss/worldBossStore.ts";

export const pauseFor = (durationMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, durationMs));

export type BrowserRunnerAws = {
  checkHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  store: WorldBossStore;
};

// タブの中で動く実行部。AWS への届け方は、ブラウザ内の AWS（Moto）を渡す
export const createBrowserRunnerApp = ({ checkHealth, gateway, store }: BrowserRunnerAws): Hono =>
  composeRunnerApp({
    backend: BROWSER_MOTO_BACKEND,
    checkHealth,
    gateway,
    store,
    pause: pauseFor,
    issueRunId: () => crypto.randomUUID(),
    now: () => new Date(),
  });
