import assert from "node:assert/strict";
import { test } from "node:test";
import { attackMessageBodyOf } from "../src/domain/worldBoss/attackMessage.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import { REFERENCE_ASYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";
import type { MessagingGateway } from "../src/runner/messagingGateway.ts";
import {
  createAsyncPath,
  RECEIVE_RETRY_PAUSE_MS,
  repeatingCycles,
  type TallyCycleOutcome,
} from "../src/runner/worldBoss/asyncPath.ts";
import { receiveAttack } from "../src/runner/worldBoss/attackReception.ts";
import { endRun, startRun } from "../src/runner/worldBoss/runManager.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";
import { createMemoryGateway, type MemoryGateway } from "./memory_gateway.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import { UNREACHABLE_REASON } from "./unreachable_world_boss_store.ts";
import {
  remainingBodiesOf,
  startedAsyncExperiment,
  type AsyncExperiment,
} from "./world_boss_async_harness.ts";
import {
  AOI_ATTACK,
  REN_ATTACK,
  startedExperiment,
  storedSnapshot,
} from "./world_boss_experiment_harness.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID } from "./world_boss_fixtures.ts";
import { worldBossDependencies } from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const confirmedHpOf = async ({ dependencies, runId }: AsyncExperiment): Promise<number> =>
  (await storedSnapshot(dependencies, runId)).boss.confirmedHp;

const observedPointsOf = ({ dependencies, runId }: AsyncExperiment): unknown[] =>
  dependencies.observations
    .read(runId)
    .map((event) => [event.point, event.source, event.outcome.status]);

const nextCycle = ({ dependencies, runId }: AsyncExperiment): Promise<TallyCycleOutcome> =>
  dependencies.asyncPath.runNextCycle(runId);

const lastTroubleOf = ({ dependencies, runId }: AsyncExperiment): string | null | undefined =>
  dependencies.asyncPath.workerStatusOf(runId)?.lastTrouble;

const failingOnce = <Arguments extends unknown[], Result>(
  operation: (...operationArguments: Arguments) => Promise<Result>,
  error: Error,
): ((...operationArguments: Arguments) => Promise<Result>) => {
  const failures = { remaining: 1 };
  return async (...operationArguments) => {
    if (failures.remaining > 0) {
      failures.remaining -= 1;
      throw error;
    }
    return operation(...operationArguments);
  };
};

test("非同期の構成の攻撃は、キューへ登録できた時点で受付済みを返し、確定は待たない", async () => {
  const experiment = await startedAsyncExperiment(3);
  const { dependencies, runId } = experiment;

  const response = await receiveAttack(dependencies, runId, AOI_ATTACK);

  assert.equal(response.status, "accepted");
  assert.deepEqual(Object.keys(response).toSorted(), ["attackId", "messageId", "status"]);
  assert.equal(await confirmedHpOf(experiment), 3);
  assert.deepEqual(observedPointsOf(experiment), [
    ["accepted", "reception", "observed"],
    ["enqueued", "sqs", "observed"],
  ]);
  const [, enqueued] = dependencies.observations.read(runId);
  assert.deepEqual(enqueued?.outcome, {
    status: "observed",
    response: { messageId: response.status === "accepted" ? response.messageId : "" },
  });
  assert.deepEqual(await remainingBodiesOf(experiment), [
    attackMessageBodyOf({ ...AOI_ATTACK, runId }),
  ]);
});

test("集計ワーカーの一巡は、キューの攻撃を確定し、出所 DB の確定を記録して、メッセージを消す", async () => {
  const experiment = await startedAsyncExperiment(3);
  await receiveAttack(experiment.dependencies, experiment.runId, AOI_ATTACK);

  const outcome = await nextCycle(experiment);

  assert.equal(outcome, "processed");
  assert.equal(await confirmedHpOf(experiment), 2);
  assert.deepEqual(observedPointsOf(experiment).at(-1), ["confirmed", "database", "observed"]);
  assert.deepEqual(attackOrdersOf(experiment.dependencies.observations.read(experiment.runId)), {
    pressed: [],
    accepted: [AOI_ATTACK_ID],
    confirmed: [AOI_ATTACK_ID],
  });
  assert.deepEqual(await remainingBodiesOf(experiment), []);
});

test("メッセージを消すのは、結果が確定したあと", async () => {
  const steps: string[] = [];
  const store = createMemoryWorldBossStore();
  const recordingStore: WorldBossStore = {
    ...store,
    commitVerdict: async (runId, verdict) => {
      const commit = await store.commitVerdict(runId, verdict);
      steps.push(`確定:${commit.status}`);
      return commit;
    },
  };
  const experiment = await startedAsyncExperiment(3, {
    overrides: { store: recordingStore },
    gatewayOver: (gateway) => ({
      ...gateway,
      deleteMessage: async (queueUrl, receiptHandle) => {
        steps.push("削除");
        return gateway.deleteMessage(queueUrl, receiptHandle);
      },
    }),
  });
  await receiveAttack(experiment.dependencies, experiment.runId, AOI_ATTACK);

  await nextCycle(experiment);

  assert.deepEqual(steps, ["確定:committed", "削除"]);
});

test("確定に失敗した攻撃のメッセージは消さず、再配信で一度だけ確定する", async () => {
  const store = createMemoryWorldBossStore();
  const flaky: WorldBossStore = {
    ...store,
    commitVerdict: failingOnce(store.commitVerdict, new Error("保存先が応答しません")),
  };
  const experiment = await startedAsyncExperiment(3, { overrides: { store: flaky } });
  const { dependencies, runId, gateway, queueUrl } = experiment;
  await receiveAttack(dependencies, runId, AOI_ATTACK);

  const failed = await nextCycle(experiment);
  const hpAfterFailure = await confirmedHpOf(experiment);
  const troubleAfterFailure = lastTroubleOf(experiment);
  gateway.expireVisibility(queueUrl);
  const retried = await nextCycle(experiment);

  assert.deepEqual([failed, retried], ["troubled", "processed"]);
  assert.equal(hpAfterFailure, 3);
  assert.match(
    troubleAfterFailure ?? "",
    new RegExp(`攻撃 ${AOI_ATTACK_ID} を確定できなかった.*再配信に任せます.*保存先が応答しません`),
  );
  assert.equal(await confirmedHpOf(experiment), 2);
  assert.deepEqual(observedPointsOf(experiment).slice(2), [
    ["confirmed", "worker", "failed"],
    ["confirmed", "database", "observed"],
  ]);
  assert.equal(lastTroubleOf(experiment), null);
  assert.deepEqual(await remainingBodiesOf(experiment), []);
});

test("確定のあとの削除に失敗して再配信されても、二重に確定しない", async () => {
  const experiment = await startedAsyncExperiment(3, {
    gatewayOver: (gateway) => ({
      ...gateway,
      deleteMessage: failingOnce(gateway.deleteMessage, new Error("削除が届きません")),
    }),
  });
  const { dependencies, runId, gateway, queueUrl } = experiment;
  await receiveAttack(dependencies, runId, AOI_ATTACK);

  const first = await nextCycle(experiment);
  const troubleAfterFirst = lastTroubleOf(experiment);
  gateway.expireVisibility(queueUrl);
  const second = await nextCycle(experiment);

  assert.deepEqual([first, second], ["troubled", "processed"]);
  assert.match(troubleAfterFirst ?? "", /削除できませんでした。再配信されます: 削除が届きません/);
  const confirmed = await storedSnapshot(dependencies, runId);
  assert.equal(confirmed.boss.confirmedHp, 2);
  assert.equal(confirmed.attackResults.length, 1);
  assert.deepEqual(attackOrdersOf(dependencies.observations.read(runId)).confirmed, [
    AOI_ATTACK_ID,
  ]);
  assert.deepEqual(await remainingBodiesOf(experiment), []);
});

test("同じ攻撃ID を端末が送り直すと別のメッセージになるが、確定は一度だけ", async () => {
  const experiment = await startedAsyncExperiment(3);
  const { dependencies, runId } = experiment;
  const first = await receiveAttack(dependencies, runId, AOI_ATTACK);
  const resent = await receiveAttack(dependencies, runId, AOI_ATTACK);
  await receiveAttack(dependencies, runId, REN_ATTACK);

  const outcome = await nextCycle(experiment);

  assert.equal(outcome, "processed");
  assert.notDeepEqual(first, resent);
  const confirmed = await storedSnapshot(dependencies, runId);
  assert.equal(confirmed.boss.confirmedHp, 1);
  assert.deepEqual(
    confirmed.attackResults.map((result) => result.attackId),
    [AOI_ATTACK_ID, REN_ATTACK_ID],
  );
  assert.deepEqual(await remainingBodiesOf(experiment), []);
});

test("読めないメッセージは確定させずに破棄し、理由を集計ワーカーの問題として残す", async () => {
  const experiment = await startedAsyncExperiment(3);
  const { dependencies, runId, gateway, queueUrl } = experiment;
  const unreadableBodies = [
    "not json",
    "{}",
    JSON.stringify({ ...AOI_ATTACK, runId, damage: 0 }),
    attackMessageBodyOf({ ...AOI_ATTACK, runId: "another-run" }),
  ];
  for (const body of unreadableBodies) {
    await gateway.sendMessage(queueUrl, body);
  }
  await receiveAttack(dependencies, runId, REN_ATTACK);

  const outcome = await nextCycle(experiment);

  assert.equal(outcome, "troubled");
  const trouble = lastTroubleOf(experiment) ?? "";
  assert.equal(trouble.match(/読めないメッセージ \S+ を破棄しました/g)?.length, 4);
  assert.match(trouble, /本文が JSON ではありません/);
  assert.match(trouble, /本文が攻撃の形ではありません/);
  assert.match(trouble, /別の実行 another-run の攻撃です/);
  const confirmed = await storedSnapshot(dependencies, runId);
  assert.deepEqual(
    confirmed.attackResults.map((result) => result.attackId),
    [REN_ATTACK_ID],
  );
  assert.deepEqual(await remainingBodiesOf(experiment), []);
});

const countingReceives =
  (counter: { receives: number }): ((gateway: MemoryGateway) => MessagingGateway) =>
  (gateway) => ({
    ...gateway,
    receive: async (queueUrl, options) => {
      counter.receives += 1;
      return gateway.receive(queueUrl, options);
    },
  });

test("止めた集計ワーカーの一巡は受信せず、再開したあとの一巡で確定する", async () => {
  const counter = { receives: 0 };
  const experiment = await startedAsyncExperiment(3, { gatewayOver: countingReceives(counter) });
  const { dependencies, runId } = experiment;

  await dependencies.asyncPath.stopWorker(runId);
  await receiveAttack(dependencies, runId, AOI_ATTACK);
  const whileStopped = [await nextCycle(experiment), await nextCycle(experiment)];
  const stateWhileStopped = dependencies.asyncPath.workerStatusOf(runId)?.state;
  const hpWhileStopped = await confirmedHpOf(experiment);
  dependencies.asyncPath.resumeWorker(runId);
  const afterResume = await nextCycle(experiment);

  assert.deepEqual(whileStopped, ["stopped", "stopped"]);
  assert.equal(stateWhileStopped, "stopped");
  assert.equal(hpWhileStopped, 3);
  assert.equal(afterResume, "processed");
  assert.equal(counter.receives, 1);
  assert.equal(dependencies.asyncPath.workerStatusOf(runId)?.state, "running");
  assert.equal(await confirmedHpOf(experiment), 2);
});

test("停止は、待ち受け中の受信を打ち切り、受信済みの攻撃の確定を済ませてから戻る", async () => {
  const experiment = await startedAsyncExperiment(3, { receiveWaits: true });
  const { dependencies, runId } = experiment;

  const waiting = nextCycle(experiment);
  await dependencies.asyncPath.stopWorker(runId);
  const interrupted = await waiting;
  dependencies.asyncPath.resumeWorker(runId);
  const processing = nextCycle(experiment);
  await receiveAttack(dependencies, runId, AOI_ATTACK);
  await dependencies.asyncPath.stopWorker(runId);

  assert.equal(interrupted, "interrupted");
  assert.equal(await confirmedHpOf(experiment), 2);
  assert.equal(await processing, "processed");
});

test("キューへの送信に失敗した攻撃は、受付済みにせず、失敗を返して受付が見た失敗として残す", async () => {
  const experiment = await startedAsyncExperiment(3, {
    gatewayOver: (gateway) => ({
      ...gateway,
      sendMessage: async () => {
        throw new Error("キューが応答しません");
      },
    }),
  });
  const { dependencies, runId } = experiment;

  const response = await receiveAttack(dependencies, runId, AOI_ATTACK);

  assert.equal(response.status, "failed");
  assert.match(
    JSON.stringify(response),
    new RegExp(`${runId}.*${AOI_ATTACK_ID}.*キューへの登録.*キューが応答しません`),
  );
  assert.deepEqual(observedPointsOf(experiment), [
    ["accepted", "reception", "observed"],
    ["enqueued", "reception", "failed"],
  ]);
  assert.deepEqual(await remainingBodiesOf(experiment), []);
  assert.equal(await confirmedHpOf(experiment), 3);
});

test("エミュレーターに届かない送信は、接続失敗と起動方法を返す", async () => {
  const experiment = await startedAsyncExperiment(3, {
    gatewayOver: (gateway) => ({
      ...gateway,
      sendMessage: async () => {
        throw new EmulatorUnreachableError(UNREACHABLE_REASON, LOCAL_EMULATOR_BACKEND);
      },
    }),
  });

  const response = await receiveAttack(experiment.dependencies, experiment.runId, AOI_ATTACK);

  assert.deepEqual(response, {
    status: "emulatorUnreachable",
    reason: UNREACHABLE_REASON,
    retryCommand: "pnpm emulator:start",
  });
  assert.deepEqual(observedPointsOf(experiment).at(-1), ["enqueued", "reception", "failed"]);
});

test("受信の失敗は投げずに、実行とキューを含む問題として残す", async () => {
  const experiment = await startedAsyncExperiment(3, {
    gatewayOver: (gateway) => ({
      ...gateway,
      receive: async () => {
        throw new Error("キューが応答しません");
      },
    }),
  });

  const outcome = await nextCycle(experiment);

  assert.equal(outcome, "receiveFailed");
  assert.match(
    lastTroubleOf(experiment) ?? "",
    new RegExp(
      `実行 ${experiment.runId} のキュー \\S+ を受信できませんでした: キューが応答しません`,
    ),
  );
});

test("実行の終了は、集計ワーカーを終わらせ、その実行のキューを消す", async () => {
  const experiment = await startedAsyncExperiment(3);
  const { dependencies, runId, gateway, queueUrl } = experiment;
  await receiveAttack(dependencies, runId, AOI_ATTACK);
  const waiting = nextCycle(experiment);

  const ended = await endRun(dependencies, runId);

  assert.equal(ended.status, "ended");
  assert.equal(await waiting, "processed");
  assert.equal(dependencies.asyncPath.workerStatusOf(runId), undefined);
  await assert.rejects(gateway.sendMessage(queueUrl, "x"), /QueueDoesNotExist/);
  await assert.rejects(dependencies.asyncPath.runNextCycle(runId), /通す構成ではありません/);
  assert.equal((await endRun(dependencies, runId)).status, "ended");
});

test("キューを消せなかった終了は失敗を返し、実行を終了済みにしない", async () => {
  const experiment = await startedAsyncExperiment(3, {
    gatewayOver: (gateway) => ({
      ...gateway,
      deleteQueue: failingOnce(gateway.deleteQueue, new Error("キューを消せません")),
    }),
  });
  const { dependencies, runId } = experiment;

  const failed = await endRun(dependencies, runId);
  const retried = await endRun(dependencies, runId);

  assert.equal(failed.status, "failed");
  assert.match(JSON.stringify(failed), new RegExp(`実行 ${runId} の終了.*キューを消せません`));
  assert.equal(retried.status, "ended");
});

test("実行ごとのキューは分かれていて、一方の実行の攻撃はもう一方で確定しない", async () => {
  const first = await startedAsyncExperiment(3);
  const second = await startedAsyncExperiment(3, {
    overrides: { issueRunId: () => "run-other" },
  });
  await receiveAttack(first.dependencies, first.runId, AOI_ATTACK);
  await receiveAttack(second.dependencies, second.runId, REN_ATTACK);

  await nextCycle(first);

  assert.notEqual(first.queueUrl, second.queueUrl);
  assert.equal(await confirmedHpOf(first), 2);
  assert.equal(await confirmedHpOf(second), 3);
});

test("同期の構成の実行は、キューも集計ワーカーも持たない", async () => {
  const queueNames: string[] = [];
  const gateway = createMemoryGateway();
  const watching: MessagingGateway = {
    ...gateway,
    ensureQueue: async (queueName, options) => {
      queueNames.push(queueName);
      return gateway.ensureQueue(queueName, options);
    },
  };
  const asyncPath = createAsyncPath(watching, { repeat: () => undefined });

  const { dependencies, runId } = await startedExperiment(3, { asyncPath });

  assert.deepEqual(queueNames, []);
  assert.equal(asyncPath.workerStatusOf(runId), undefined);
  await assert.rejects(asyncPath.stopWorker(runId), /通す構成ではありません/);
  await assert.rejects(asyncPath.runNextCycle(runId), /通す構成ではありません/);
  assert.equal((await endRun(dependencies, runId)).status, "ended");
});

test("SQS の名前に収まらない実行ID の非同期の実行は、理由を返して開始しない", async () => {
  const dependencies = worldBossDependencies({ issueRunId: () => "run 1" });

  const started = await startRun(dependencies, {
    initialHp: 3,
    configuration: REFERENCE_ASYNC_CONFIGURATION,
  });

  assert.equal(started.status, "failed");
  assert.match(JSON.stringify(started), /実行 run 1 のキュー名 .* は SQS の名前の制約/);
  assert.deepEqual(dependencies.registry.list(), []);
});

test("繰り返しは、終了まで一巡を続け、停止中は再開を待ち、受信に失敗したあとだけ間を空ける", async () => {
  const outcomes: TallyCycleOutcome[] = ["idle", "receiveFailed", "stopped", "processed", "ended"];
  const calls: string[] = [];
  const finished = new Promise<void>((resolve) => {
    repeatingCycles(async (durationMs) => {
      calls.push(`間を空ける:${durationMs}`);
    })({
      runNextCycle: async () => {
        const outcome = outcomes.shift() ?? "ended";
        calls.push(outcome);
        if (outcome === "ended") {
          resolve();
        }
        return outcome;
      },
      whenRunnable: async () => {
        calls.push("再開を待つ");
      },
    });
  });

  await finished;

  assert.deepEqual(calls, [
    "idle",
    "receiveFailed",
    `間を空ける:${RECEIVE_RETRY_PAUSE_MS}`,
    "stopped",
    "再開を待つ",
    "processed",
    "ended",
  ]);
});

test("集計Lambdaは同じバッチ内で確定に失敗した攻撃だけを再試行する", async () => {
  const store = createMemoryWorldBossStore();
  const experiment = await startedAsyncExperiment(3, {
    overrides: {
      store: { ...store, commitVerdict: failingOnce(store.commitVerdict, new Error("一時停止")) },
    },
  });
  const { runId, dependencies, gateway, queueUrl } = experiment;
  await receiveAttack(dependencies, runId, AOI_ATTACK);
  await receiveAttack(dependencies, runId, REN_ATTACK);
  assert.equal(await nextCycle(experiment), "troubled");
  assert.equal(await confirmedHpOf(experiment), 2);
  assert.deepEqual(await remainingBodiesOf(experiment), [
    attackMessageBodyOf({ ...AOI_ATTACK, runId }),
  ]);
  gateway.expireVisibility(queueUrl);
  assert.equal(await nextCycle(experiment), "processed");
  assert.equal(await confirmedHpOf(experiment), 1);
  assert.deepEqual(await remainingBodiesOf(experiment), []);
});
