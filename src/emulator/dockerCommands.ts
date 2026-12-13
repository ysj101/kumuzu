import {
  EMULATOR_CONTAINER,
  EMULATOR_HOST,
  EMULATOR_IMAGE,
  EMULATOR_PORT,
} from "./emulatorAddress.ts";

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

export type ContainerTarget = { container: string; port: number; emulatorOptions: string[] };

const SHARED_TARGET: ContainerTarget = {
  container: EMULATOR_CONTAINER,
  port: EMULATOR_PORT,
  emulatorOptions: [],
};

export const runContainerArgs = (
  stateDirectory: string,
  hostUser: ContainerUser | undefined,
  target: ContainerTarget = SHARED_TARGET,
): string[] => [
  "run",
  "--detach",
  "--rm",
  "--name",
  target.container,
  ...userArgs(hostUser),
  "--env",
  "EMULATOR_TELEMETRY=off",
  `--memory=${MEMORY_LIMIT}`,
  `--memory-swap=${MEMORY_LIMIT}`,
  "--publish",
  `${EMULATOR_HOST}:${target.port}:${target.port}`,
  "--volume",
  `${stateDirectory}:${STATE_DIRECTORY_IN_CONTAINER}`,
  EMULATOR_IMAGE,
  "--port",
  String(target.port),
  ...target.emulatorOptions,
];

export const stopContainerArgs = (container: string = EMULATOR_CONTAINER): string[] => [
  "stop",
  container,
];

export const listRunningContainerArgs = (container: string = EMULATOR_CONTAINER): string[] => [
  "ps",
  "--quiet",
  "--filter",
  `name=^${container}$`,
];

// 止めた直後は、片付けが済むまで同じ名前で起動できない。片付け中のコンテナも数える
export const listExistingContainerArgs = (container: string = EMULATOR_CONTAINER): string[] => [
  "ps",
  "--all",
  "--quiet",
  "--filter",
  `name=^${container}$`,
];

export const runningVersionArgs = (container: string = EMULATOR_CONTAINER): string[] => [
  "exec",
  container,
  "aws-emulator",
  "-v",
];
