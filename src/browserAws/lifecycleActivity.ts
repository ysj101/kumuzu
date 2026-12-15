import type { AwsActivity } from "./awsActivity.ts";
import { TERMINATED_REASON, type AwsWorkerState } from "./awsWorkerClient.ts";
import { STARTUP_STAGE_LABEL } from "./awsWorkerProtocol.ts";

export const RETRY_ACTIVITY: AwsActivity = {
  kind: "lifecycle",
  text: "再試行：古い Worker を捨て、新しい Worker で起動し直します",
  tone: "info",
};

const readyText = (state: Extract<AwsWorkerState, { status: "ready" }>): string => {
  const { distributionVersion, fromCache, fetched, refetched } = state.distribution;
  return `準備できました（配布物 ${distributionVersion}：キャッシュから ${fromCache} 件・取得 ${fetched} 件・取り直し ${refetched} 件）`;
};

export const lifecycleActivityOf = (state: AwsWorkerState): AwsActivity => {
  if (state.status === "starting") {
    const text = state.stage === null ? "起動を始めています" : STARTUP_STAGE_LABEL[state.stage];
    return { kind: "lifecycle", text, tone: "info" };
  }
  if (state.status === "ready") {
    return { kind: "lifecycle", text: readyText(state), tone: "ready" };
  }
  const text = state.status === "failed" ? state.reason : TERMINATED_REASON;
  return { kind: "lifecycle", text, tone: "failed" };
};
