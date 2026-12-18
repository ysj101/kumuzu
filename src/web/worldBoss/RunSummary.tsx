import { RunIcon } from "../runs/RunIcon.tsx";
import { COMPONENT_KIND_LABEL } from "../../domain/worldBoss/component.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import {
  isSameWorldBossConfiguration,
  type WorldBossConfigurationSnapshot,
} from "../../domain/worldBoss/configurationSnapshot.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { storageBindingOf } from "../../domain/worldBoss/storageBinding.ts";

const StorageBindingNote = ({ run }: { run: WorldBossRun }) => {
  const resolution = resolveConfiguration(run.configuration);
  if (resolution.status === "unresolved") {
    return null;
  }
  const binding = storageBindingOf(resolution.execution, run.runId);
  const table = run.configuration.nodes.find((node) => node.id === binding.tableNodeId);
  return (
    <p className="fact" data-binding-node-id={binding.tableNodeId}>
      図の「{table?.label}」（{COMPONENT_KIND_LABEL.dynamoDbTable}）の保存先：テーブル{" "}
      <code>{binding.tableName}</code> のうち、実行ID <code>{binding.runId}</code> の項目
    </p>
  );
};

type RunSummaryProps = {
  run: WorldBossRun;
  current: WorldBossConfigurationSnapshot;
  busy: boolean;
  onEnd: () => void;
};

export const RunSummary = ({ run, current, busy, onEnd }: RunSummaryProps) => {
  const edited = !isSameWorldBossConfiguration(run.configuration, current);
  return (
    <section className="run-section" aria-labelledby="active-run-heading">
      <h2 id="active-run-heading">
        <RunIcon name="observe" />
        {run.endedAt === null ? "実行中の実行" : "終了した実行"}
      </h2>
      <div className="run-identity">
        <p className="fact" data-run-ended={run.endedAt !== null}>
          実行ID <code>{run.runId}</code>／初期HP {run.initialHp}
          {run.rerunOfRunId !== null && (
            <>
              ／再実行元 <code>{run.rerunOfRunId}</code>
            </>
          )}
        </p>
        {run.endedAt === null && (
          <button type="button" className="quiet" disabled={busy} onClick={onEnd}>
            この実行を終了する
          </button>
        )}
      </div>
      {run.endedAt !== null && (
        <p className="hint">
          この実行は終了しました。キュー、集計ワーカー、保存先の項目は片付けてあり、操作はできません。下の端末の表示と履歴は、残っている観測記録から作っています。
        </p>
      )}
      <details className="run-details" open={edited}>
        <summary data-edited={edited}>
          この実行の構成と保存先{edited && "（いまの図は、この実行の構成から変わっています）"}
        </summary>
        <p className="fixed-configuration" data-edited={edited}>
          この実行の構成は、開始したときの図の版に固定されています。図の編集は次の実行に適用されます。
          {edited
            ? "いまの図は、この実行の構成から変わっています。"
            : "いまの図は、この実行の構成と同じです。"}
        </p>
        <StorageBindingNote run={run} />
      </details>
    </section>
  );
};
