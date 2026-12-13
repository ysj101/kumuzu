import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import {
  listExistingContainerArgs,
  listRunningContainerArgs,
  runContainerArgs,
  runningVersionArgs,
  stopContainerArgs,
  type ContainerTarget,
  type ContainerUser,
} from "../../src/emulator/dockerCommands.ts";
import type { EmulatorHealth } from "../../src/emulator/health.ts";
import { EMULATOR_START_COMMAND } from "../../src/emulator/emulatorAddress.ts";

const POLL_ATTEMPTS = 120;
const POLL_INTERVAL_MS = 500;
const DOCKER_COMMAND_TIMEOUT_MS = 60_000;

const execFileAsync = promisify(execFile);

// target を省くと、pnpm emulator:start のコンテナ
export type EmulatorContainer = {
  target?: ContainerTarget;
  stateDirectory: string;
  checkHealth: () => Promise<EmulatorHealth>;
};

const docker = async (args: string[]): Promise<string> => {
  try {
    const { stdout } = await execFileAsync("docker", args, { timeout: DOCKER_COMMAND_TIMEOUT_MS });
    return stdout.trim();
  } catch (error) {
    throw new Error(`docker ${args.join(" ")} が失敗しました`, { cause: error });
  }
};

const hostUser = (): ContainerUser | undefined =>
  process.platform === "linux" && process.getuid !== undefined && process.getgid !== undefined
    ? { uid: process.getuid(), gid: process.getgid() }
    : undefined;

const waitUntil = async (
  holds: () => Promise<boolean>,
  awaited: string,
  attemptsLeft = POLL_ATTEMPTS,
): Promise<void> => {
  if (await holds()) {
    return;
  }
  if (attemptsLeft <= 1) {
    throw new Error(`${awaited}のを待ちましたが、そうなりませんでした`);
  }
  await sleep(POLL_INTERVAL_MS);
  return waitUntil(holds, awaited, attemptsLeft - 1);
};

export const isRunning = async ({ target }: EmulatorContainer): Promise<boolean> =>
  (await docker(listRunningContainerArgs(target?.container))) !== "";

export const runningVersionOf = ({ target }: EmulatorContainer): Promise<string> =>
  docker(runningVersionArgs(target?.container));

// 止めて、届かなくなり、同じ名前でもう一度起動できるようになるまで待つ
export const stopAndWait = async (container: EmulatorContainer): Promise<void> => {
  const name = container.target?.container;
  if (await isRunning(container)) {
    await docker(stopContainerArgs(name));
  }
  await waitUntil(
    async () => !(await container.checkHealth()).reachable,
    "エミュレーターが応答しなくなる",
  );
  await waitUntil(
    async () => (await docker(listExistingContainerArgs(name))) === "",
    "止めたコンテナが片付く",
  );
};

// イメージは作り直さない。版を変えずに、同じイメージから起動し直す
export const startAndWait = async (container: EmulatorContainer): Promise<void> => {
  if (!(await isRunning(container))) {
    await mkdir(container.stateDirectory, { recursive: true });
    try {
      await docker(runContainerArgs(container.stateDirectory, hostUser(), container.target));
    } catch (error) {
      throw new Error(
        `エミュレーターを起動し直せません。${EMULATOR_START_COMMAND} で起動してください`,
        { cause: error },
      );
    }
  }
  await waitUntil(
    async () => (await container.checkHealth()).reachable,
    "エミュレーターが応答する",
  );
};
