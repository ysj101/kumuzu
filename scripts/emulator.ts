import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import {
  buildImageArgs,
  listRunningContainerArgs,
  runContainerArgs,
  stopContainerArgs,
  type ContainerUser,
} from "../src/emulator/dockerCommands.ts";
import { checkEmulatorHealth } from "../src/emulator/health.ts";
import { EMULATOR_ENDPOINT } from "../src/emulator/emulatorAddress.ts";
import { emulatorFiles } from "../src/emulator/location.ts";

const READINESS_ATTEMPTS = 60;
const READINESS_INTERVAL_MS = 1000;
const DOCKER_BUILD_TIMEOUT_MS = 600_000;
const DOCKER_COMMAND_TIMEOUT_MS = 60_000;

const execFileAsync = promisify(execFile);
const repositoryRoot = path.resolve(import.meta.dirname, "..");
const files = emulatorFiles(repositoryRoot);

const docker = async (args: string[], timeoutMs = DOCKER_COMMAND_TIMEOUT_MS): Promise<string> => {
  try {
    const { stdout } = await execFileAsync("docker", args, { timeout: timeoutMs });
    return stdout.trim();
  } catch (error) {
    throw new Error(`docker ${args.join(" ")} が失敗しました`, { cause: error });
  }
};

const isContainerRunning = async (): Promise<boolean> =>
  (await docker(listRunningContainerArgs())) !== "";

const hostUser = (): ContainerUser | undefined =>
  process.platform === "linux" && process.getuid !== undefined && process.getgid !== undefined
    ? { uid: process.getuid(), gid: process.getgid() }
    : undefined;

const waitUntilReachable = async (attemptsLeft = READINESS_ATTEMPTS): Promise<void> => {
  const health = await checkEmulatorHealth(files.caCertificatePath);
  if (health.reachable) {
    return;
  }
  if (attemptsLeft <= 1) {
    throw new Error(
      `AWS Emulator が応答しません（${EMULATOR_ENDPOINT}）: ${health.reason}。docker logs で状態を確認してください`,
    );
  }
  await sleep(READINESS_INTERVAL_MS);
  return waitUntilReachable(attemptsLeft - 1);
};

const start = async (): Promise<void> => {
  if (!(await isContainerRunning())) {
    console.log("AWS Emulator のイメージを用意しています…");
    const dockerfileDirectory = path.join(repositoryRoot, "src", "emulator");
    await docker(buildImageArgs(process.arch, dockerfileDirectory), DOCKER_BUILD_TIMEOUT_MS);
    await mkdir(files.stateDirectory, { recursive: true });
    await docker(runContainerArgs(files.stateDirectory, hostUser()));
  }
  await waitUntilReachable();
  console.log(`AWS Emulator が起動しています: ${EMULATOR_ENDPOINT}`);
};

const stop = async (): Promise<void> => {
  if (await isContainerRunning()) {
    await docker(stopContainerArgs());
  }
  console.log("AWS Emulator は停止しています");
};

const status = async (): Promise<void> => {
  const health = await checkEmulatorHealth(files.caCertificatePath);
  console.log(health.reachable ? `起動中: ${EMULATOR_ENDPOINT}` : `停止中: ${health.reason}`);
};

const COMMANDS: Record<string, () => Promise<void>> = { start, stop, status };

const commandName = process.argv[2] ?? "";
const command = Object.hasOwn(COMMANDS, commandName) ? COMMANDS[commandName] : undefined;
if (command === undefined) {
  console.error("使い方: node scripts/emulator.ts <start|stop|status>");
  process.exitCode = 1;
} else {
  await command();
}
