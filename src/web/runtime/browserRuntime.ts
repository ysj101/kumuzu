import { createBrowserRunnerApp } from "../../runner/browserRunner.ts";
import type { ExecutionEnvironment } from "./executionEnvironment.ts";
import type { Runtime } from "./runtime.ts";

const NOT_INITIALIZED: ExecutionEnvironment = { state: "preparing", stage: "未初期化" };

// 実行部をタブの中で動かし、依頼を直接渡す。ネットワークやローカル実行部には送らない
export const createBrowserRuntime = (): Runtime => {
  const app = createBrowserRunnerApp();
  return {
    mode: "browser",
    transport: async (request) => app.fetch(request),
    readEnvironment: async () => NOT_INITIALIZED,
    retry: () => undefined,
  };
};
