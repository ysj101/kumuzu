import type { Hono } from "hono";
import { BROWSER_MOTO_BACKEND } from "./awsBackend.ts";
import { composeRunnerApp } from "./composeRunner.ts";
import { unavailableGateway, unavailableWorldBossStore } from "./unavailableAws.ts";

const AWS_NOT_STARTED = "まだ起動していません";

const pauseFor = (durationMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, durationMs));

// タブの中で動く実行部。ブラウザ内の AWS をつなぐまでは、AWS を使う操作を届かない失敗として断る
export const createBrowserRunnerApp = (): Hono =>
  composeRunnerApp({
    backend: BROWSER_MOTO_BACKEND,
    checkHealth: async () => ({ reachable: false, reason: AWS_NOT_STARTED }),
    gateway: unavailableGateway(AWS_NOT_STARTED, BROWSER_MOTO_BACKEND),
    store: unavailableWorldBossStore(AWS_NOT_STARTED, BROWSER_MOTO_BACKEND),
    pause: pauseFor,
    issueRunId: () => crypto.randomUUID(),
    now: () => new Date(),
  });
