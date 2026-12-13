import path from "node:path";
import type { ContainerTarget } from "../../src/emulator/dockerCommands.ts";
import {
  EMULATOR_HEALTH_PATH,
  EMULATOR_HOST,
  EMULATOR_IMAGE,
} from "../../src/emulator/emulatorAddress.ts";

const SPIKE_PORT = 9397;
const STATE_DIRECTORY_IN_REPOSITORY = path.join(".kumuzu", "world-boss-spike");

export const SPIKE_ENDPOINT = `https://${EMULATOR_HOST}:${SPIKE_PORT}`;
export const SPIKE_HEALTH_URL = `${SPIKE_ENDPOINT}${EMULATOR_HEALTH_PATH}`;

// 共用のコンテナは署名を検証するので、署名なしで呼ぶ確認には別の名前と口で起動する
export const SPIKE_TARGET: ContainerTarget = {
  container: "kumuzu-world-boss-spike",
  port: SPIKE_PORT,
  emulatorOptions: ["--auth", "off"],
};

export const versionArgs = (): string[] => [
  "run",
  "--rm",
  "--entrypoint",
  "aws-emulator",
  EMULATOR_IMAGE,
  "-v",
];

export type SpikeFiles = { stateDirectory: string; caCertificatePath: string };

export const spikeFiles = (repositoryRoot: string): SpikeFiles => {
  const stateDirectory = path.join(repositoryRoot, STATE_DIRECTORY_IN_REPOSITORY);
  return {
    stateDirectory,
    caCertificatePath: path.join(stateDirectory, String(SPIKE_PORT), "ca.pem"),
  };
};
