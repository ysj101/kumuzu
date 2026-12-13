import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import type { EmulatorHealth } from "../emulator/health.ts";
import { BROWSER_MOTO_BACKEND } from "../runner/awsBackend.ts";
import type { MessagingGateway } from "../runner/messagingGateway.ts";
import { createSdkGateway } from "../runner/sdkGateway.ts";
import { createSdkWorldBossStore } from "../runner/worldBoss/sdkWorldBossStore.ts";
import type { WorldBossStore } from "../runner/worldBoss/worldBossStore.ts";
import { STARTUP_STAGE_LABEL } from "./awsWorkerProtocol.ts";
import type { AwsWorkerClient, AwsWorkerState } from "./awsWorkerClient.ts";
import { createPermissionAwareGateway } from "./permissionAwareGateway.ts";
import { createPollingReceiveGateway } from "./pollingReceiveGateway.ts";
import { browserAwsClientConfig, type SendToAws } from "./sdkRequestHandler.ts";

export type BrowserAws = {
  checkHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  store: WorldBossStore;
};

export const healthOfWorkerState = (state: AwsWorkerState): EmulatorHealth => {
  if (state.status === "ready") {
    return { reachable: true };
  }
  if (state.status === "starting") {
    const stage = state.stage === null ? "起動を始めています" : STARTUP_STAGE_LABEL[state.stage];
    return { reachable: false, reason: `準備中です（${stage}）` };
  }
  return { reachable: false, reason: state.status === "failed" ? state.reason : "止まっています" };
};

// 依頼のたびに、そのときの Worker へ渡す。再試行で Worker を作り直しても、組み立て直さずに済む
export const createBrowserAws = (
  currentClient: () => AwsWorkerClient,
  pause: (durationMs: number) => Promise<void>,
): BrowserAws => {
  const send: SendToAws = (service, request, signal) =>
    currentClient().send(service, request, signal);
  const checkHealth = async () => healthOfWorkerState(currentClient().state());
  const connection = { checkHealth, backend: BROWSER_MOTO_BACKEND };
  return {
    checkHealth,
    gateway: createPollingReceiveGateway(
      createPermissionAwareGateway(
        createSdkGateway({
          ...connection,
          openClients: async () => ({
            sqs: new SQSClient(browserAwsClientConfig("sqs", send)),
            sns: new SNSClient(browserAwsClientConfig("sns", send)),
          }),
        }),
      ),
    ),
    store: createSdkWorldBossStore({
      ...connection,
      openClient: async () => new DynamoDBClient(browserAwsClientConfig("dynamodb", send)),
      pause,
    }),
  };
};
