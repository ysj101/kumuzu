import type { RunId } from "../src/domain/worldBoss/attack.ts";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import { REFERENCE_ASYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { attackQueueNameOf } from "../src/domain/worldBoss/storageBinding.ts";
import type { MessagingGateway } from "../src/runner/messagingGateway.ts";
import { createAsyncPath } from "../src/runner/worldBoss/asyncPath.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { createMemoryGateway, type MemoryGateway } from "./memory_gateway.ts";
import { startedExperiment } from "./world_boss_experiment_harness.ts";

export type AsyncExperiment = {
  dependencies: WorldBossDependencies;
  runId: RunId;
  gateway: MemoryGateway;
  queueUrl: string;
};

type AsyncExperimentOptions = {
  // 集計ワーカーと受付が使う窓口を、記憶上の窓口に被せて差し替える
  gatewayOver?: (gateway: MemoryGateway) => MessagingGateway;
  // true のときだけ、空のキューの受信がメッセージの到着か中断まで待つ
  receiveWaits?: boolean;
  overrides?: Partial<WorldBossDependencies>;
  // キューと集計ワーカーを通す構成。省くと参照の非同期構成
  configuration?: WorldBossConfiguration;
};

const NO_WAIT_SECONDS = 0;

// 一巡ずつ進めるテストが、空のキューを待ち続けて終わらなくなるのを防ぐ
const withoutWaiting = (gateway: MessagingGateway): MessagingGateway => ({
  ...gateway,
  receive: (queueUrl, options) =>
    gateway.receive(queueUrl, { ...options, waitSeconds: NO_WAIT_SECONDS }),
});

// 非同期の構成の実行。集計ワーカーは繰り返さず、asyncPath.runNextCycle で一巡ずつ進める
export const startedAsyncExperiment = async (
  initialHp: number,
  {
    gatewayOver = (gateway) => gateway,
    receiveWaits = false,
    overrides = {},
    configuration = REFERENCE_ASYNC_CONFIGURATION,
  }: AsyncExperimentOptions = {},
): Promise<AsyncExperiment> => {
  const gateway = createMemoryGateway();
  const covered = gatewayOver(gateway);
  const asyncPath = createAsyncPath(receiveWaits ? covered : withoutWaiting(covered), {
    repeat: () => undefined,
  });
  const { dependencies, runId } = await startedExperiment(
    initialHp,
    { asyncPath, ...overrides },
    configuration,
  );
  const { queueUrl } = await gateway.ensureQueue(attackQueueNameOf(runId));
  return { dependencies, runId, gateway, queueUrl };
};

// 可視性タイムアウトが過ぎたことにして、消されずに残っているメッセージの本文を読む
export const remainingBodiesOf = async ({
  gateway,
  queueUrl,
}: AsyncExperiment): Promise<string[]> => {
  gateway.expireVisibility(queueUrl);
  return (await gateway.receive(queueUrl, { waitSeconds: NO_WAIT_SECONDS })).map(
    ({ body }) => body,
  );
};
