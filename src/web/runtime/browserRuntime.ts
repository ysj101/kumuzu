import { createActivityLog, type ActivityLog } from "../../browserAws/activityLog.ts";
import { createBrowserAws } from "../../browserAws/browserAws.ts";
import { startAwsWorker, type AwsWorkerClient } from "../../browserAws/awsWorkerClient.ts";
import { recordingCalls } from "../../browserAws/callRecording.ts";
import { lifecycleActivityOf, RETRY_ACTIVITY } from "../../browserAws/lifecycleActivity.ts";
import { createBrowserRunnerApp, pauseFor } from "../../runner/browserRunner.ts";
import type { Runtime } from "./runtime.ts";
import { environmentOfWorkerState } from "./workerEnvironment.ts";

// 実行部とブラウザ内の AWS（Wasm の Worker）をタブの中で動かす。ネットワークやローカル実行部には送らない
export const createBrowserRuntime = (
  startWorker: () => AwsWorkerClient = startAwsWorker,
  activity: ActivityLog = createActivityLog(() => Date.now()),
): Runtime => {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const begin = (): AwsWorkerClient => {
    const client = recordingCalls(startWorker(), activity.record);
    activity.record(lifecycleActivityOf(client.state()));
    client.subscribe((state) => activity.record(lifecycleActivityOf(state)));
    client.subscribe(notify);
    return client;
  };
  const current = { client: begin() };
  const app = createBrowserRunnerApp(createBrowserAws(() => current.client, pauseFor));
  return {
    mode: "browser",
    transport: async (request) => app.fetch(request),
    readEnvironment: async () => environmentOfWorkerState(current.client.state()),
    // 止まった、または起動できなかった Worker を捨て、新しい Worker で起動し直す
    retry: () => {
      activity.record(RETRY_ACTIVITY);
      current.client.terminate();
      current.client = begin();
      notify();
    },
    stopAws: () => current.client.terminate(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    activity,
  };
};
