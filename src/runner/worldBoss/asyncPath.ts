import type { Attack, RunId } from "../../domain/worldBoss/attack.ts";
import { attackMessageBodyOf } from "../../domain/worldBoss/attackMessage.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import type { TallyWorkerState } from "../../domain/worldBoss/experimentControl.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { attackQueueNameOf, isSqsQueueName } from "../../domain/worldBoss/storageBinding.ts";
import type { AcceptedMessage, MessagingGateway } from "../messagingGateway.ts";
import type { ConfirmationDependencies } from "./attackReception.ts";
import { runTallyCycle, type TallyCycleReport } from "./tallyWorker.ts";

// 確定が遅れても重複排除で確定は一度だけなので、再配信までの時間は短くする
export const ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS = 5;
export const RECEIVE_RETRY_PAUSE_MS = 1000;

export type AsyncPathGateway = Pick<
  MessagingGateway,
  "ensureQueue" | "sendMessage" | "receive" | "deleteMessage" | "deleteQueue"
>;

export type TallyCycleOutcome = TallyCycleReport["outcome"] | "stopped" | "ended";

// stopped と ended の一巡は、キューを受信しない
export type TallyWorkerHandle = {
  runNextCycle: () => Promise<TallyCycleOutcome>;
  whenRunnable: () => Promise<void>;
};

export type TallyWorkerStatus = { state: TallyWorkerState; lastTrouble: string | null };

// 非同期の構成の実行が使う、実行ごとのキューと集計ワーカー。同期の構成の実行は何も持たない
export type AsyncPath = {
  // 非同期の構成の実行なら、キューを作って集計ワーカーを動かし始める。同期の構成では何もしない
  open: (run: WorldBossRun, confirmation: ConfirmationDependencies) => Promise<void>;
  // 集計ワーカーを終わらせてからキューを消す。開いていない実行に対しても成功する
  close: (runId: RunId) => Promise<void>;
  enqueue: (attack: Attack) => Promise<AcceptedMessage>;
  // 戻ったあとは、再開するまで受信しない。受信済みの攻撃は、確定と削除を済ませてから戻る
  stopWorker: (runId: RunId) => Promise<void>;
  resumeWorker: (runId: RunId) => void;
  // 集計ワーカーを持たない実行では undefined
  workerStatusOf: (runId: RunId) => TallyWorkerStatus | undefined;
  runNextCycle: (runId: RunId) => Promise<TallyCycleOutcome>;
};

export type AsyncPathOptions = {
  // 一巡を繰り返す仕組み。テストでは繰り返さずに、runNextCycle で一巡ずつ進められる
  repeat: (worker: TallyWorkerHandle) => void;
};

type Worker = {
  runId: RunId;
  queueUrl: string;
  stopped: boolean;
  ended: boolean;
  lastTrouble: string | null;
  interruptReceive: () => void;
  cycleInFlight: Promise<unknown>;
  runnable: Promise<void>;
  makeRunnable: () => void;
};

const idleWorker = (runId: RunId, queueUrl: string): Worker => ({
  runId,
  queueUrl,
  stopped: false,
  ended: false,
  lastTrouble: null,
  interruptReceive: () => undefined,
  cycleInFlight: Promise.resolve(),
  runnable: Promise.resolve(),
  makeRunnable: () => undefined,
});

const haltReceiving = async (worker: Worker): Promise<void> => {
  worker.interruptReceive();
  await worker.cycleInFlight;
};

const stop = async (worker: Worker): Promise<void> => {
  if (!worker.stopped) {
    worker.stopped = true;
    worker.runnable = new Promise((resolve) => {
      worker.makeRunnable = resolve;
    });
  }
  await haltReceiving(worker);
};

const remembering = (worker: Worker, report: TallyCycleReport): TallyCycleReport["outcome"] => {
  if (report.outcome === "troubled" || report.outcome === "receiveFailed") {
    worker.lastTrouble = report.trouble;
  }
  if (report.outcome === "processed") {
    worker.lastTrouble = null;
  }
  return report.outcome;
};

const queueNameFor = (runId: RunId): string => {
  const queueName = attackQueueNameOf(runId);
  if (!isSqsQueueName(queueName)) {
    throw new Error(
      `実行 ${runId} のキュー名 ${queueName} は SQS の名前の制約（英数字・ハイフン・下線、長さの上限）に収まりません`,
    );
  }
  return queueName;
};

const usesAsyncPath = (run: WorldBossRun): boolean => {
  const resolution = resolveConfiguration(run.configuration);
  return resolution.status === "resolved" && resolution.execution.mode === "async";
};

// 失敗した受信のあとだけ間を空ける。それ以外は、待ち受けつきの受信そのものが次の一巡までの待ちになる
export const repeatingCycles =
  (pause: (durationMs: number) => Promise<void>) =>
  (worker: TallyWorkerHandle): void => {
    const repeat = async (): Promise<void> => {
      while (true) {
        const outcome = await worker.runNextCycle();
        if (outcome === "ended") {
          return;
        }
        if (outcome === "stopped") {
          await worker.whenRunnable();
        }
        if (outcome === "receiveFailed") {
          await pause(RECEIVE_RETRY_PAUSE_MS);
        }
      }
    };
    void repeat();
  };

type OpenedRun = { worker: Worker; runNextCycle: () => Promise<TallyCycleOutcome> };

const cycleOf =
  (gateway: AsyncPathGateway, worker: Worker, confirmation: ConfirmationDependencies) =>
  async (): Promise<TallyCycleOutcome> => {
    if (worker.ended || worker.stopped) {
      return worker.ended ? "ended" : "stopped";
    }
    const receiving = new AbortController();
    worker.interruptReceive = () => receiving.abort();
    const cycle = runTallyCycle({ ...confirmation, gateway }, worker, receiving.signal);
    worker.cycleInFlight = cycle;
    return remembering(worker, await cycle);
  };

const end = async (gateway: AsyncPathGateway, worker: Worker): Promise<void> => {
  worker.ended = true;
  worker.makeRunnable();
  await haltReceiving(worker);
  await gateway.deleteQueue(worker.queueUrl);
};

export const createAsyncPath = (
  gateway: AsyncPathGateway,
  { repeat }: AsyncPathOptions,
): AsyncPath => {
  const openedByRunId = new Map<RunId, OpenedRun>();
  const openedOf = (runId: RunId): OpenedRun => {
    const opened = openedByRunId.get(runId);
    if (opened === undefined) {
      throw new Error(`実行 ${runId} は、キューと集計ワーカーを通す構成ではありません`);
    }
    return opened;
  };
  const open = async (run: WorldBossRun, confirmation: ConfirmationDependencies) => {
    const { queueUrl } = await gateway.ensureQueue(queueNameFor(run.runId), {
      visibilityTimeoutSeconds: ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS,
    });
    const worker = idleWorker(run.runId, queueUrl);
    const runNextCycle = cycleOf(gateway, worker, confirmation);
    openedByRunId.set(run.runId, { worker, runNextCycle });
    repeat({ runNextCycle, whenRunnable: () => worker.runnable });
  };
  return {
    open: async (run, confirmation) => {
      if (usesAsyncPath(run)) {
        await open(run, confirmation);
      }
    },
    close: async (runId) => {
      const opened = openedByRunId.get(runId);
      if (opened !== undefined) {
        await end(gateway, opened.worker);
        openedByRunId.delete(runId);
      }
    },
    enqueue: async (attack) =>
      gateway.sendMessage(openedOf(attack.runId).worker.queueUrl, attackMessageBodyOf(attack)),
    stopWorker: async (runId) => stop(openedOf(runId).worker),
    resumeWorker: (runId) => {
      const { worker } = openedOf(runId);
      worker.stopped = false;
      worker.makeRunnable();
    },
    workerStatusOf: (runId) => {
      const worker = openedByRunId.get(runId)?.worker;
      return worker === undefined
        ? undefined
        : { state: worker.stopped ? "stopped" : "running", lastTrouble: worker.lastTrouble };
    },
    runNextCycle: async (runId) => openedOf(runId).runNextCycle(),
  };
};
