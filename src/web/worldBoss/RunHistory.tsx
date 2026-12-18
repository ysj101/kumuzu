import { RunIcon } from "../runs/RunIcon.tsx";
import { useState } from "react";
import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { ReferenceConfiguration } from "../../domain/worldBoss/experimentExpectation.ts";
import { referenceConfigurationSchema } from "../../domain/worldBoss/experimentExpectation.ts";
import { REFERENCE_CONFIGURATION_LABEL } from "../../domain/worldBoss/referenceConfigurations.ts";
import { rerunPlanOf } from "../../domain/worldBoss/rerunPlan.ts";
import { UNDECLARED_LABEL } from "../../domain/worldBoss/runDeclaration.ts";
import { configurationSummaryOf, lastWinnerReadingOf } from "../../domain/worldBoss/runReading.ts";
import type { RunRecord } from "../../domain/worldBoss/runRecords.ts";
import type { RerunReport } from "./useWorldBossRun.ts";

const RUN_ID_HEAD_LENGTH = 8;
const DRAWN_TARGET = "drawn";

// 流し直す先。いまの図の構成か、参照構成
export type RerunTarget = typeof DRAWN_TARGET | ReferenceConfiguration;

export type ComparedPair = { leftRunId: RunId | null; rightRunId: RunId | null };
type Side = keyof ComparedPair;

const SIDE_LABEL: Record<Side, string> = { leftRunId: "左", rightRunId: "右" };
const SIDES: Side[] = ["leftRunId", "rightRunId"];

export const RunIdCode = ({ runId }: { runId: RunId }) => (
  <code title={runId}>{runId.slice(0, RUN_ID_HEAD_LENGTH)}</code>
);

const isRerunTarget = (value: string): value is RerunTarget =>
  value === DRAWN_TARGET || referenceConfigurationSchema.safeParse(value).success;

// drawnSummary は、いまの図から解決できた構成の呼び名。解決できていなければ null
type TargetChoiceProps = {
  target: RerunTarget;
  drawnSummary: string | null;
  onChoose: (target: RerunTarget) => void;
};

const TargetChoice = ({ target, drawnSummary, onChoose }: TargetChoiceProps) => (
  <label className="field rerun-target">
    <span>流し直す先の構成</span>
    <select
      value={target}
      data-rerun-target={target}
      onChange={(event) => isRerunTarget(event.target.value) && onChoose(event.target.value)}
    >
      <option value={DRAWN_TARGET}>
        いまの図の構成（{drawnSummary ?? "設定不足：実行先を解決できません"}）
      </option>
      {referenceConfigurationSchema.options.map((reference) => (
        <option key={reference} value={reference}>
          {REFERENCE_CONFIGURATION_LABEL[reference]}（図をこの構成に置き換えます）
        </option>
      ))}
    </select>
  </label>
);

type RowProps = {
  record: RunRecord;
  active: boolean;
  pair: ComparedPair;
  rerunBlocked: boolean;
  rerunLabel: string;
  onSelect: (side: Side, runId: RunId) => void;
  onRerun: (runId: RunId) => void;
};

const WinnerCell = ({ record }: { record: RunRecord }) => {
  const winner = lastWinnerReadingOf(record);
  return (
    <td className={winner.status === "unobserved" ? "fact-unobserved" : undefined}>
      <span data-winner-status={winner.status}>{winner.text}</span>
    </td>
  );
};

const RerunCell = ({ record, rerunBlocked, rerunLabel, onRerun }: RowProps) => {
  const plan = rerunPlanOf(record);
  const problems = plan.status === "reproducible" ? plan.notes : plan.reasons;
  return (
    <td>
      <button
        type="button"
        className="quiet"
        disabled={rerunBlocked || plan.status === "notReproducible"}
        data-rerun-source={record.run.runId}
        onClick={() => onRerun(record.run.runId)}
      >
        {rerunLabel}
      </button>
      {problems.length > 0 && (
        <ul className="rerun-notes" data-rerun-plan={plan.status}>
          {problems.map((problem) => (
            <li key={problem}>
              {plan.status === "notReproducible" ? "流し直せません：" : "注意："}
              {problem}
            </li>
          ))}
        </ul>
      )}
    </td>
  );
};

const RunRow = (props: RowProps) => {
  const { record, active, pair, onSelect } = props;
  const { run } = record;
  return (
    <tr data-run-id={run.runId} data-active={active}>
      <td>
        <RunIdCode runId={run.runId} />
        <span className="run-state">{run.endedAt === null ? "進行中" : "終了"}</span>
        {active && <span className="run-state">下に表示中</span>}
      </td>
      <td data-configuration-summary>{configurationSummaryOf(record) ?? "解決できません"}</td>
      <td>{run.initialHp}</td>
      <td>{run.declaration.lastHitRule ?? UNDECLARED_LABEL}</td>
      <WinnerCell record={record} />
      <td>{run.rerunOfRunId === null ? "—" : <RunIdCode runId={run.rerunOfRunId} />}</td>
      <td className="compare-choice">
        {SIDES.map((side) => (
          <label key={side}>
            <input
              type="radio"
              name={`compare-${side}`}
              checked={pair[side] === run.runId}
              onChange={() => onSelect(side, run.runId)}
            />
            {SIDE_LABEL[side]}
          </label>
        ))}
      </td>
      <RerunCell {...props} />
    </tr>
  );
};

const RerunResult = ({ report }: { report: RerunReport }) => (
  <div className="fact fact-observed" data-rerun-report={report.runId}>
    <p>
      実行 <RunIdCode runId={report.sourceRunId} /> の入力と制御条件を、新しい実行{" "}
      <RunIdCode runId={report.runId} />{" "}
      に流し直しました。元の実行は終了し、記録だけが残っています。
    </p>
    {report.haltReason !== null && (
      <p className="fact-failed" data-rerun-halted="true">
        実行失敗：流し直しは途中で止まりました（{report.haltReason}）
      </p>
    )}
    {report.notes.map((note) => (
      <p key={note} className="hint">
        注意：{note}
      </p>
    ))}
  </div>
);

type RunHistoryProps = {
  records: RunRecord[] | null;
  activeRunId: RunId | null;
  drawnSummary: string | null;
  busy: boolean;
  pair: ComparedPair;
  rerunReport: RerunReport | null;
  onSelect: (side: Side, runId: RunId) => void;
  onRerun: (sourceRunId: RunId, target: RerunTarget) => void;
  onReload: () => void;
};

const UnreadRuns = ({ busy, onReload }: Pick<RunHistoryProps, "busy" | "onReload">) => (
  <>
    <p className="fact fact-unobserved" data-runs-unread="true">
      未観察：実行の記録を、ローカル実行部から読み出せていません。前に読み出した一覧と比較は表示しません。
    </p>
    <button type="button" className="quiet" disabled={busy} onClick={onReload}>
      実行の記録を読み直す
    </button>
  </>
);

const HEADINGS = [
  "実行ID",
  "構成",
  "初期HP",
  "宣言した「最後」",
  "勝者（最後に DB を読み出した時点）",
  "再実行元",
  "比較に置く",
  "同じ入力を別の構成で",
];

// この画面を開いてから始めた実行。終了した実行も、実行部が覚えているあいだは残る
export const RunHistory = (props: RunHistoryProps) => {
  const { records, activeRunId, drawnSummary, busy, pair, rerunReport, onSelect, onRerun } = props;
  const [target, setTarget] = useState<RerunTarget>(DRAWN_TARGET);
  const rerunLabel =
    target === DRAWN_TARGET
      ? "この実行の入力を、いまの図の構成で流し直す"
      : `この実行の入力を、${REFERENCE_CONFIGURATION_LABEL[target]}で流し直す`;
  return (
    <section className="run-section" aria-labelledby="runs-heading">
      <h2 id="runs-heading">
        <RunIcon name="history" />
        実行の一覧と、構成をまたぐ流し直し
      </h2>
      {rerunReport !== null && <RerunResult report={rerunReport} />}
      {records === null && <UnreadRuns busy={busy} onReload={props.onReload} />}
      {records !== null && records.length === 0 && (
        <p className="hint">
          この画面を開いてから始めた実行が、ここに並びます。図を編集してから「流し直す」と、同じ入力と制御条件を別の構成で試せます。
        </p>
      )}
      {records !== null && records.length > 0 && (
        <>
          <div className="rerun-controls">
            <TargetChoice target={target} drawnSummary={drawnSummary} onChoose={setTarget} />
            <p className="hint">
              流し直しは、新しい実行ID
              と同じ初期HPで始めます。再現するのは入力と制御条件（保留・解放・停止の位置）で、前の実行の
              HP・通知・キューは持ち込みません。進行中の実行は終了し、記録だけを残します。
            </p>
          </div>
          <table className="world-boss-runs">
            <thead>
              <tr>
                {HEADINGS.map((heading) => (
                  <th key={heading} scope="col">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <RunRow
                  key={record.run.runId}
                  record={record}
                  active={record.run.runId === activeRunId}
                  pair={pair}
                  rerunBlocked={busy || (target === DRAWN_TARGET && drawnSummary === null)}
                  rerunLabel={rerunLabel}
                  onSelect={onSelect}
                  onRerun={(runId) => onRerun(runId, target)}
                />
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
};
