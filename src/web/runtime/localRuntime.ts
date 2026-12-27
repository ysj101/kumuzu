import { createActivityLog } from "../../browserAws/activityLog.ts";
import { emulatorStatusSchema } from "../../domain/emulatorStatus.ts";
import { environmentOfEmulatorStatus, LOCAL_RUNNER_DOWN } from "./executionEnvironment.ts";
import { requestThrough } from "./runnerRequest.ts";
import type { Runtime, RunnerTransport } from "./runtime.ts";

const networkTransport: RunnerTransport = (request) => fetch(request);

// Vite の /api 中継を通して、手元で起動したローカル実行部と Docker の AWS Emulator を使う
export const createLocalRuntime = (pageOrigin: string): Runtime => ({
  mode: "local",
  transport: networkTransport,
  readEnvironment: async () => {
    try {
      const status = await requestThrough(
        networkTransport,
        new URL("/api/emulator", pageOrigin).href,
        emulatorStatusSchema,
      );
      return environmentOfEmulatorStatus(status);
    } catch {
      return LOCAL_RUNNER_DOWN;
    }
  },
  retry: () => undefined,
  subscribe: () => () => undefined,
  stopAws: null,
  activity: createActivityLog(() => Date.now()),
});
