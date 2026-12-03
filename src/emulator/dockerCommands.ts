import { EMULATOR_CONTAINER, EMULATOR_HOST, EMULATOR_IMAGE, EMULATOR_PORT } from "./location.ts";

const STATE_DIRECTORY_IN_CONTAINER = "/home/emulator/.aws/emulator";
const MEMORY_LIMIT = "2g";

const RPM_ARCHITECTURE_BY_NODE_ARCH: Record<string, string> = {
  arm64: "aarch64",
  x64: "x86_64",
};

export const rpmArchitecture = (nodeArch: string): string => {
  const architecture = Object.hasOwn(RPM_ARCHITECTURE_BY_NODE_ARCH, nodeArch)
    ? RPM_ARCHITECTURE_BY_NODE_ARCH[nodeArch]
    : undefined;
  if (architecture === undefined) {
    throw new Error(`AWS Emulator のパッケージが無い CPU アーキテクチャです: ${nodeArch}`);
  }
  return architecture;
};

export const buildImageArgs = (nodeArch: string, dockerfileDirectory: string): string[] => [
  "build",
  "--build-arg",
  `RPM_ARCHITECTURE=${rpmArchitecture(nodeArch)}`,
  "-t",
  EMULATOR_IMAGE,
  dockerfileDirectory,
];

export type ContainerUser = { uid: number; gid: number };

// Linux の Docker は bind mount をホストの所有者のまま見せるので、ホストの利用者で動かさないと書き込めない
const userArgs = (hostUser: ContainerUser | undefined): string[] =>
  hostUser === undefined ? [] : ["--user", `${hostUser.uid}:${hostUser.gid}`];

export const runContainerArgs = (
  stateDirectory: string,
  hostUser: ContainerUser | undefined,
): string[] => [
  "run",
  "--detach",
  "--rm",
  "--name",
  EMULATOR_CONTAINER,
  ...userArgs(hostUser),
  "--env",
  "EMULATOR_TELEMETRY=off",
  `--memory=${MEMORY_LIMIT}`,
  `--memory-swap=${MEMORY_LIMIT}`,
  "--publish",
  `${EMULATOR_HOST}:${EMULATOR_PORT}:${EMULATOR_PORT}`,
  "--volume",
  `${stateDirectory}:${STATE_DIRECTORY_IN_CONTAINER}`,
  EMULATOR_IMAGE,
  "--port",
  String(EMULATOR_PORT),
];

export const stopContainerArgs = (): string[] => ["stop", EMULATOR_CONTAINER];

export const listRunningContainerArgs = (): string[] => [
  "ps",
  "--quiet",
  "--filter",
  `name=^${EMULATOR_CONTAINER}$`,
];
