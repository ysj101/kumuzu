import type { OpenDatabase } from "./reservation/routes.ts";
import type { Hono } from "hono";
import type { EmulatorHealth } from "../emulator/health.ts";
import { BROWSER_WASM_BACKEND } from "./awsBackend.ts";
import { composeRunnerApp, type RunnerHost } from "./composeRunner.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import type { PrivateNetwork } from "./privateDatabase/privateNetwork.ts";
import type { WorldBossStore } from "./worldBoss/worldBossStore.ts";

export const pauseFor = (durationMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, durationMs));

export type BrowserRunnerAws = {
  checkHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  store: WorldBossStore;
  openReservationDb?: OpenDatabase;
  privateNetwork: PrivateNetwork;
};

export const browserRunnerHost = ({
  checkHealth,
  gateway,
  store,
  openReservationDb,
  privateNetwork,
}: BrowserRunnerAws): RunnerHost => ({
  backend: BROWSER_WASM_BACKEND,
  checkHealth,
  gateway,
  store,
  openReservationDb,
  privateNetwork,
  pause: pauseFor,
  issueRunId: () => crypto.randomUUID(),
  now: () => new Date(),
});

// タブの中で動く実行部。AWS への届け方は、ブラウザ内の AWS（AWS Emulator WASM）を渡す
export const createBrowserRunnerApp = (aws: BrowserRunnerAws): Hono =>
  composeRunnerApp(browserRunnerHost(aws));
