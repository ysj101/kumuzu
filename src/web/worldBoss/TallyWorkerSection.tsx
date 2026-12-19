import { COMPONENT_KIND_LABEL } from "../../domain/worldBoss/component.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import {
  TALLY_WORKER_STATE_LABEL,
  type TallyWorkerState,
  type WorkerStatusResponse,
} from "../../domain/worldBoss/experimentControl.ts";
import { OBSERVATION_SOURCE_LABEL } from "../../domain/worldBoss/observationPoint.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { queueBindingOf } from "../../domain/worldBoss/storageBinding.ts";
import { useTallyWorker } from "./useTallyWorker.ts";

const STATE_NOTE: Record<TallyWorkerState, string> = {
  running: "キューを待ち受けていて、届いた攻撃を確定します。",
  stopped: "再開するまでキューを受信しません。攻撃は受付済みのまま、キューに残ります。",
};

const QueueBindingNote = ({ run }: { run: WorldBossRun }) => {
  const resolution = resolveConfiguration(run.configuration);
  const binding =
    resolution.status === "resolved" ? queueBindingOf(resolution.execution, run.runId) : undefined;
  if (binding === undefined) {
    return null;
  }
  const queue = run.configuration.nodes.find((node) => node.id === binding.queueNodeId);
  return (
    <p className="fact" data-binding-node-id={binding.queueNodeId}>
      図の「{queue?.label}」（{COMPONENT_KIND_LABEL.sqsQueue}）の実体：この実行のためだけのキュー{" "}
      <code>{binding.queueName}</code>
    </p>
  );
};

const WorkerFact = ({ status }: { status: WorkerStatusResponse | null }) => {
  if (status === null) {
    return <p className="fact fact-unobserved">未観察：集計ワーカーの状態を読み出せていません。</p>;
  }
  if (status.status === "notApplicable") {
    return (
      <p className="fact fact-unobserved" data-worker-state="notApplicable">
        適用不能：{status.reason}
      </p>
    );
  }
  return (
    <div className="fact fact-observed" data-worker-state={status.state}>
      <p>
        {TALLY_WORKER_STATE_LABEL[status.state]}：{STATE_NOTE[status.state]}
      </p>
      {status.lastTrouble !== null && (
        <p className="fact-failed">最後に出会った問題：{status.lastTrouble}</p>
      )}
    </div>
  );
};

const stateOf = (status: WorkerStatusResponse | null): TallyWorkerState | null =>
  status?.status === "read" ? status.state : null;

// 集計ワーカーの停止と再開は、AWS の動作ではなく実験装置の操作
type TallyWorkerSectionProps = { run: WorldBossRun; onOperated: () => void };

export const TallyWorkerSection = ({ run, onOperated }: TallyWorkerSectionProps) => {
  const worker = useTallyWorker(run.runId, onOperated);
  const state = stateOf(worker.status);

  return (
    <section className="run-section" aria-labelledby="tally-worker-heading">
      <h2 id="tally-worker-heading">
        {COMPONENT_KIND_LABEL.tallyWorker} の集計ワーカー（{OBSERVATION_SOURCE_LABEL.experimentRig}
        で停止・再開）
      </h2>
      <QueueBindingNote run={run} />
      <WorkerFact status={worker.status} />
      <div className="attack-buttons">
        <button
          type="button"
          className="quiet"
          disabled={worker.busy || state !== "running"}
          onClick={() => void worker.stop()}
        >
          集計ワーカーを停止
        </button>
        <button
          type="button"
          className="quiet"
          disabled={worker.busy || state !== "stopped"}
          onClick={() => void worker.resume()}
        >
          集計ワーカーを再開
        </button>
      </div>
      {worker.failure !== null && (
        <p className="fact fact-failed" role="alert">
          {worker.failure}
        </p>
      )}
    </section>
  );
};
