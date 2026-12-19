import { instantiateEmulator } from "../../src/browserAws/wasm.ts";
import { readFile } from "node:fs/promises";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { EC2Client } from "@aws-sdk/client-ec2";
import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import { serializedResponseSchema } from "../../src/browserAws/awsWorkerProtocol.ts";
import { browserAwsClientConfig, type SendToAws } from "../../src/browserAws/sdkRequestHandler.ts";
import { BROWSER_WASM_BACKEND } from "../../src/runner/awsBackend.ts";
import type { MessagingGateway } from "../../src/runner/messagingGateway.ts";
import { pauseFor } from "../../src/runner/browserRunner.ts";
import { createSdkGateway } from "../../src/runner/sdkGateway.ts";
import { createSdkWorldBossStore } from "../../src/runner/worldBoss/sdkWorldBossStore.ts";
import type { WorldBossStore } from "../../src/runner/worldBoss/worldBossStore.ts";
import { createPollingReceiveGateway } from "../../src/browserAws/pollingReceiveGateway.ts";
import { createAsyncPath, repeatingCycles } from "../../src/runner/worldBoss/asyncPath.ts";
import { createExperimentRig } from "../../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../../src/runner/worldBoss/observationRecorder.ts";
import type { WorldBossDependencies } from "../../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../../src/runner/worldBoss/runRegistry.ts";

const startWasm = async (): Promise<SendToAws> => {
  const hash = (await readFile(".kumuzu/wasm.sha256", "utf8")).trim();
  const dispatch = await instantiateEmulator(
    new Uint8Array(await readFile("public/browser-aws/" + hash + ".wasm")).buffer,
  );
  return async (service, request) =>
    serializedResponseSchema.parse(JSON.parse(dispatch(service, JSON.stringify(request))));
};
export const sendToWasm: SendToAws = await startWasm();

export const rawWasmGateway = (): MessagingGateway =>
  createSdkGateway({
    backend: BROWSER_WASM_BACKEND,
    checkHealth: async () => ({ reachable: true }),
    openClients: async () => ({
      sqs: new SQSClient(browserAwsClientConfig("sqs", sendToWasm)),
      sns: new SNSClient(browserAwsClientConfig("sns", sendToWasm)),
    }),
  });

// ブラウザ版と同じ受け渡しで、Wasm の EC2 を操作する
export const wasmEc2Client = async (): Promise<EC2Client> =>
  new EC2Client(browserAwsClientConfig("ec2", sendToWasm));

// ブラウザ版（src/browserAws/browserAws.ts）と同じ組み立ての窓口
export const browserWasmGateway = (): MessagingGateway =>
  createPollingReceiveGateway(rawWasmGateway());

// ブラウザ版と同じ組み立ての、Wasm の DynamoDB に置く「最後の一撃は誰のもの？」の記録部
export const wasmWorldBossStore = (): WorldBossStore =>
  createSdkWorldBossStore({
    backend: BROWSER_WASM_BACKEND,
    checkHealth: async () => ({ reachable: true }),
    openClient: async () => new DynamoDBClient(browserAwsClientConfig("dynamodb", sendToWasm)),
    pause: pauseFor,
  });

// ブラウザ版の実行部（src/runner/browserRunner.ts）と同じ組み立てで、保存先と窓口だけを Node の Wasm にする
export const wasmWorldBossDependencies = (
  overrides: Partial<WorldBossDependencies> = {},
): WorldBossDependencies => ({
  backend: BROWSER_WASM_BACKEND,
  checkEmulatorHealth: async () => ({ reachable: true }),
  store: wasmWorldBossStore(),
  registry: createWorldBossRunRegistry(),
  observations: createObservationRecorder(),
  experimentRig: createExperimentRig(),
  asyncPath: createAsyncPath(browserWasmGateway(), {
    repeat: repeatingCycles(pauseFor),
  }),
  issueRunId: () => `wasm-${crypto.randomUUID()}`,
  now: () => new Date(),
  ...overrides,
});
