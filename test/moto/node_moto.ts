import { instantiateEmulator } from "../../src/browserAws/wasm.ts";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { EC2Client } from "@aws-sdk/client-ec2";
import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import { loadPyodide } from "pyodide";
import { serializedResponseSchema } from "../../src/browserAws/awsWorkerProtocol.ts";
import manifestJson from "../../src/browserAws/distribution/manifest.json" with { type: "json" };
import { distributionManifestSchema } from "../../src/browserAws/distribution/manifestSchema.ts";
import { browserAwsClientConfig, type SendToAws } from "../../src/browserAws/sdkRequestHandler.ts";
import { BROWSER_MOTO_BACKEND } from "../../src/runner/awsBackend.ts";
import type { MessagingGateway } from "../../src/runner/messagingGateway.ts";
import { pauseFor } from "../../src/runner/browserRunner.ts";
import { createSdkGateway } from "../../src/runner/sdkGateway.ts";
import { createSdkWorldBossStore } from "../../src/runner/worldBoss/sdkWorldBossStore.ts";
import type { WorldBossStore } from "../../src/runner/worldBoss/worldBossStore.ts";
import { createPermissionAwareGateway } from "../../src/browserAws/permissionAwareGateway.ts";
import { createPollingReceiveGateway } from "../../src/browserAws/pollingReceiveGateway.ts";
import { createAsyncPath, repeatingCycles } from "../../src/runner/worldBoss/asyncPath.ts";
import { createExperimentRig } from "../../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../../src/runner/worldBoss/observationRecorder.ts";
import type { WorldBossDependencies } from "../../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../../src/runner/worldBoss/runRegistry.ts";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const manifest = distributionManifestSchema.parse(manifestJson);
const distributionDirectory = path.join(
  repositoryRoot,
  "public",
  "browser-aws",
  manifest.distributionVersion,
);

type Dispatch = (service: string, requestJson: string) => unknown;
const isDispatch = (value: unknown): value is Dispatch => typeof value === "function";

// ブラウザの Worker と同じ配布物と同じ受け渡し口（bridge.py）で、Node の中に Moto を起こす
const startMoto = async (): Promise<SendToAws> => {
  const lockFile = path.join(distributionDirectory, manifest.lockFile.fileName);
  await readFile(lockFile).catch(() => {
    throw new Error(`${lockFile} がありません。先に pnpm browser-aws:vendor を実行してください`);
  });
  const python = await loadPyodide({ lockFileURL: lockFile });
  await python.loadPackage(manifest.packages.map(({ name }) => name));
  python.runPython(
    await readFile(path.join(repositoryRoot, "src", "browserAws", "bridge.py"), "utf8"),
  );
  const dispatch: unknown = python.globals.get("dispatch");
  if (!isDispatch(dispatch)) {
    throw new Error("Moto への受け渡し口を用意できません");
  }
  return async (service, request) =>
    serializedResponseSchema.parse(JSON.parse(String(dispatch(service, JSON.stringify(request)))));
};

const wasm = process.env.VITE_BROWSER_AWS === "wasm";
const startWasm = async (): Promise<SendToAws> => {
  const hash = (await readFile(".kumuzu/wasm.sha256", "utf8")).trim();
  const dispatch = await instantiateEmulator(
    new Uint8Array(await readFile("public/browser-aws/" + hash + ".wasm")).buffer,
  );
  return async (service, request) =>
    serializedResponseSchema.parse(JSON.parse(dispatch(service, JSON.stringify(request))));
};
export const sendToMoto: SendToAws = wasm ? await startWasm() : await startMoto();

// Moto をそのまま SDK で操作する窓口（ブラウザ版で包む前のもの）
export const rawMotoGateway = (): MessagingGateway =>
  createSdkGateway({
    backend: BROWSER_MOTO_BACKEND,
    checkHealth: async () => ({ reachable: true }),
    openClients: async () => ({
      sqs: new SQSClient(browserAwsClientConfig("sqs", sendToMoto)),
      sns: new SNSClient(browserAwsClientConfig("sns", sendToMoto)),
    }),
  });

// ブラウザ版と同じ受け渡しで、Moto の EC2 を操作する
export const motoEc2Client = async (): Promise<EC2Client> =>
  new EC2Client(browserAwsClientConfig("ec2", sendToMoto));

// ブラウザ版（src/browserAws/browserAws.ts）と同じ組み立ての窓口
export const browserMotoGateway = (): MessagingGateway =>
  createPollingReceiveGateway(
    wasm ? rawMotoGateway() : createPermissionAwareGateway(rawMotoGateway()),
  );

// ブラウザ版と同じ組み立ての、Moto の DynamoDB に置く世界ボス戦の記録部
export const motoWorldBossStore = (): WorldBossStore =>
  createSdkWorldBossStore({
    backend: BROWSER_MOTO_BACKEND,
    checkHealth: async () => ({ reachable: true }),
    openClient: async () => new DynamoDBClient(browserAwsClientConfig("dynamodb", sendToMoto)),
    pause: pauseFor,
  });

// ブラウザ版の実行部（src/runner/browserRunner.ts）と同じ組み立てで、保存先と窓口だけを Node の Moto にする
export const motoWorldBossDependencies = (
  overrides: Partial<WorldBossDependencies> = {},
): WorldBossDependencies => ({
  backend: BROWSER_MOTO_BACKEND,
  checkEmulatorHealth: async () => ({ reachable: true }),
  store: motoWorldBossStore(),
  registry: createWorldBossRunRegistry(),
  observations: createObservationRecorder(),
  experimentRig: createExperimentRig(),
  asyncPath: createAsyncPath(browserMotoGateway(), {
    repeat: repeatingCycles(pauseFor),
  }),
  issueRunId: () => `moto-${crypto.randomUUID()}`,
  now: () => new Date(),
  ...overrides,
});
