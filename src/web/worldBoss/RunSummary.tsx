import { RunIcon } from "../RunIcon.tsx";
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
    <section className="run-section boss-run" aria-labelledby="active-run-heading">
      <h2 id="active-run-heading">
        <RunIcon name="observe" />
        {run.endedAt === null ? "実行の管理" : "実行終了"}
      </h2>
      <div className="run-identity">
        {run.endedAt === null && (
          <button type="button" className="quiet" disabled={busy} onClick={onEnd}>
            実行を終了
          </button>
        )}
      </div>
      <details className="run-details">
        <summary data-edited={edited}>実行ID・保存先</summary>
        <p data-run-ended={run.endedAt !== null}>
          実行ID <code>{run.runId}</code>／初期HP {run.initialHp}
          {run.rerunOfRunId !== null && (
            <>
              ／再実行元 <code>{run.rerunOfRunId}</code>
            </>
          )}
        </p>
        {edited && <p>開始時の図で実行しています。</p>}
        <StorageBindingNote run={run} />
      </details>
    </section>
  );
};
