import { browserEngine } from "../../browserAws/engine.ts";
import type { AwsWorkerState } from "../../browserAws/awsWorkerClient.ts";
import { STARTUP_STAGE_LABEL } from "../../browserAws/awsWorkerProtocol.ts";
import type { ExecutionEnvironment, Recovery } from "./executionEnvironment.ts";

const RETRY: Recovery = { kind: "retry" };

export const environmentOfWorkerState = (state: AwsWorkerState): ExecutionEnvironment => {
  if (state.status === "starting") {
    return {
      state: "preparing",
      stage: state.stage === null ? "起動を始めています" : STARTUP_STAGE_LABEL[state.stage],
    };
  }
  if (state.status === "ready") {
    return { state: "ready" };
  }
  return {
    state: "unavailable",
    reason:
      state.status === "failed"
        ? `ブラウザ内の AWS（${browserEngine}）を使えません（${state.reason}）。`
        : `ブラウザ内の AWS（${browserEngine}）が止まっています。`,
    recovery: RETRY,
  };
};
