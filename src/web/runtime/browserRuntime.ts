import type { ExecutionEnvironment } from "./executionEnvironment.ts";
import type { Runtime } from "./runtime.ts";

const NOT_INITIALIZED: ExecutionEnvironment = { state: "preparing", stage: "未初期化" };

export class BrowserRunnerNotReadyError extends Error {
  constructor(path: string) {
    super(`ブラウザ内の実行部はまだ準備できていません（${path}）`);
    this.name = "BrowserRunnerNotReadyError";
  }
}

// ブラウザ内で完結させる。準備ができていなくても、ネットワークやローカル実行部には送らない
export const createBrowserRuntime = (): Runtime => ({
  mode: "browser",
  transport: async (request) => {
    throw new BrowserRunnerNotReadyError(new URL(request.url).pathname);
  },
  readEnvironment: async () => NOT_INITIALIZED,
  retry: () => undefined,
});
