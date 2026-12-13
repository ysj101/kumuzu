import { readFile } from "node:fs/promises";
import path from "node:path";
import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import { loadPyodide } from "pyodide";
import { serializedResponseSchema } from "../../src/browserAws/awsWorkerProtocol.ts";
import manifestJson from "../../src/browserAws/distribution/manifest.json" with { type: "json" };
import { distributionManifestSchema } from "../../src/browserAws/distribution/manifestSchema.ts";
import { browserAwsClientConfig, type SendToAws } from "../../src/browserAws/sdkRequestHandler.ts";
import { BROWSER_MOTO_BACKEND } from "../../src/runner/awsBackend.ts";
import type { MessagingGateway } from "../../src/runner/messagingGateway.ts";
import { createSdkGateway } from "../../src/runner/sdkGateway.ts";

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

export const sendToMoto: SendToAws = await startMoto();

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
