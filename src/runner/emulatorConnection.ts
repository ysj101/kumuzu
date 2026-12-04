import { readFile } from "node:fs/promises";
import { parseEmulatorCredentials } from "../emulator/credentials.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import { EMULATOR_ENDPOINT, EMULATOR_REGION, type EmulatorFiles } from "../emulator/location.ts";
import { EmulatorUnreachableError } from "./emulatorUnreachableError.ts";

const CONNECTION_TIMEOUT_MS = 2000;
const REQUEST_TIMEOUT_MS = 10_000;
const SINGLE_ATTEMPT = 1;

export type EmulatorConnectionDependencies = {
  files: EmulatorFiles;
  checkHealth: () => Promise<EmulatorHealth>;
};

// エミュレーターは起動のたびに証明書と認証情報を作り直すので、操作ごとに読み直す
export const readEmulatorClientConfig = async (files: EmulatorFiles) => {
  const [caCertificate, credentialsText] = await Promise.all([
    readFile(files.caCertificatePath),
    readFile(files.credentialsPath, "utf8"),
  ]);
  return {
    endpoint: EMULATOR_ENDPOINT,
    region: EMULATOR_REGION,
    credentials: parseEmulatorCredentials(credentialsText),
    maxAttempts: SINGLE_ATTEMPT,
    disableHostPrefix: true,
    requestHandler: {
      httpsAgent: { ca: caCertificate },
      connectionTimeout: CONNECTION_TIMEOUT_MS,
      requestTimeout: REQUEST_TIMEOUT_MS,
    },
  };
};

export const reportingUnreachable = async <Result>(
  checkHealth: () => Promise<EmulatorHealth>,
  operation: () => Promise<Result>,
): Promise<Result> => {
  try {
    return await operation();
  } catch (error) {
    const health = await checkHealth();
    if (!health.reachable) {
      throw new EmulatorUnreachableError(health.reason);
    }
    throw error;
  }
};
