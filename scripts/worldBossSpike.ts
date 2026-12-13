import { execFile } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import tls from "node:tls";
import { promisify } from "node:util";
import {
  listRunningContainerArgs,
  runContainerArgs,
  stopContainerArgs,
  type ContainerUser,
} from "../src/emulator/dockerCommands.ts";
import { EMULATOR_START_COMMAND } from "../src/emulator/emulatorAddress.ts";
import { createAwsJsonCall, type AwsJsonCall } from "./worldBossSpike/awsJson.ts";
import {
  SPIKE_ENDPOINT,
  SPIKE_HEALTH_URL,
  SPIKE_TARGET,
  spikeFiles,
  versionArgs,
} from "./worldBossSpike/container.ts";
import { createDynamoStore, type DynamoStore } from "./worldBossSpike/dynamoStore.ts";
import {
  formatSections,
  hasUnexpected,
  type ObservationSection,
} from "./worldBossSpike/observation.ts";
import { CROWD_SIZE, PAIR_SIZE, raceChecks } from "./worldBossSpike/raceChecks.ts";
import { sqsChecks } from "./worldBossSpike/sqsChecks.ts";
import { tableChecks } from "./worldBossSpike/tableChecks.ts";
import { conditionalUpdateChecks, transactionChecks } from "./worldBossSpike/writeChecks.ts";

const READINESS_ATTEMPTS = 120;
const READINESS_INTERVAL_MS = 500;
const HEALTH_TIMEOUT_MS = 2000;
const DOCKER_COMMAND_TIMEOUT_MS = 60_000;
const NAME_RADIX = 36;

const execFileAsync = promisify(execFile);
const files = spikeFiles(path.resolve(import.meta.dirname, ".."));

const docker = async (args: string[]): Promise<string> => {
  try {
    const { stdout } = await execFileAsync("docker", args, { timeout: DOCKER_COMMAND_TIMEOUT_MS });
    return stdout.trim();
  } catch (error) {
    throw new Error(
      `docker ${args.join(" ")} が失敗しました。イメージが無いときは先に ${EMULATOR_START_COMMAND} を実行してください`,
      { cause: error },
    );
  }
};

const hostUser = (): ContainerUser | undefined =>
  process.platform === "linux" && process.getuid !== undefined && process.getgid !== undefined
    ? { uid: process.getuid(), gid: process.getgid() }
    : undefined;

const isHealthy = async (): Promise<boolean> => {
  try {
    // 証明書は起動のたびに作り直されるので、問い合わせのたびに読み直して信頼する
    const caCertificate = await readFile(files.caCertificatePath, "utf8");
    tls.setDefaultCACertificates([...tls.getCACertificates("default"), caCertificate]);
    const response = await fetch(SPIKE_HEALTH_URL, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
};

const waitUntilHealthy = async (attemptsLeft = READINESS_ATTEMPTS): Promise<void> => {
  if (await isHealthy()) {
    return;
  }
  if (attemptsLeft <= 1) {
    throw new Error(
      `確認用の AWS Emulator が応答しません（${SPIKE_ENDPOINT}）。docker logs ${SPIKE_TARGET.container} で状態を確認してください`,
    );
  }
  await sleep(READINESS_INTERVAL_MS);
  return waitUntilHealthy(attemptsLeft - 1);
};

const startContainer = async (): Promise<void> => {
  if ((await docker(listRunningContainerArgs(SPIKE_TARGET.container))) === "") {
    await mkdir(files.stateDirectory, { recursive: true });
    await docker(runContainerArgs(files.stateDirectory, hostUser(), SPIKE_TARGET));
  }
  await waitUntilHealthy();
};

const stopContainer = async (): Promise<void> => {
  if ((await docker(listRunningContainerArgs(SPIKE_TARGET.container))) !== "") {
    await docker(stopContainerArgs(SPIKE_TARGET.container));
  }
};

const dynamoSections = async (
  store: DynamoStore,
  prefix: string,
): Promise<ObservationSection[]> => {
  const tables = { firstTable: `${prefix}-first`, secondTable: `${prefix}-second` };
  const location = (runId: string) => ({ tableName: tables.firstTable, runId });
  return [
    { title: "DynamoDB：テーブル", observations: await tableChecks(store, tables) },
    {
      title: "DynamoDB：条件付き更新",
      observations: await conditionalUpdateChecks(store, location("run-conditional")),
    },
    {
      title: "DynamoDB：トランザクションと再送",
      observations: await transactionChecks(store, location("run-transaction")),
    },
    {
      title: "DynamoDB：2 人の競合",
      observations: await raceChecks(store, {
        tableName: tables.firstTable,
        contenderCount: PAIR_SIZE,
      }),
    },
    {
      title: "DynamoDB：大人数の競合",
      observations: await raceChecks(store, {
        tableName: tables.firstTable,
        contenderCount: CROWD_SIZE,
      }),
    },
  ];
};

const verify = async (call: AwsJsonCall): Promise<ObservationSection[]> => {
  const prefix = `kumuzu-spike-${Date.now().toString(NAME_RADIX)}`;
  return [
    ...(await dynamoSections(createDynamoStore(call), prefix)),
    { title: "SQS", observations: await sqsChecks(call, `${prefix}-attacks`) },
  ];
};

const main = async (): Promise<void> => {
  console.log(await docker(versionArgs()));
  try {
    await startContainer();
    const sections = await verify(createAwsJsonCall(SPIKE_ENDPOINT));
    console.log(`\n${formatSections(sections)}`);
    process.exitCode = hasUnexpected(sections) ? 1 : 0;
  } finally {
    await stopContainer();
  }
};

await main();
