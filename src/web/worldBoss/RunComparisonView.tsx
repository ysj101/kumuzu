import { Fragment } from "react";
import { declarationLinesOf } from "../../domain/worldBoss/runDeclaration.ts";
import {
  compareRuns,
  COMPARISON_VERDICT_LABEL,
  type ComparedRun,
  type ComparisonRow,
  type ComparisonSection,
  type RunComparison,
} from "../../domain/worldBoss/runComparison.ts";
import type { Reading } from "../../domain/worldBoss/runReading.ts";
import type { RunRecord } from "../../domain/worldBoss/runRecords.ts";

const COLUMN_COUNT = 4;

type Side = "left" | "right";
const SIDE_LABEL: Record<Side, string> = { left: "左", right: "右" };

type ColumnHeadingProps = { side: Side; compared: ComparedRun; record: RunRecord };

// 列の見出しに、その列の結果がどの構成の、どの実行で生じたかを必ず出す
const ColumnHeading = ({ side, compared, record }: ColumnHeadingProps) => (
  <th scope="col" data-column={side} data-run-id={compared.runId}>
    <span className="column-configuration">
      {SIDE_LABEL[side]}：{compared.configurationSummary ?? "解決できない構成"}の構成で生じた結果
    </span>
    <span className="column-run">
      実行ID <code>{compared.runId}</code>／初期HP {compared.initialHp}
      {compared.rerunOfRunId !== null && (
        <>
          ／再実行元 <code>{compared.rerunOfRunId}</code>
        </>
      )}
    </span>
    <details className="column-declaration">
      <summary>この実行に付けた設計者の宣言</summary>
      <ul>
        {declarationLinesOf(record.run.declaration).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  </th>
);

const ReadingCell = ({ reading }: { reading: Reading }) => (
  <td
    className={reading.status === "unobserved" ? "fact-unobserved" : undefined}
    data-reading={reading.status}
  >
    {reading.status === "unobserved" && "未観察："}
    {reading.text}
  </td>
);

const Row = ({ row }: { row: ComparisonRow }) => (
  <tr data-verdict={row.verdict}>
    <th scope="row">{row.label}</th>
    <ReadingCell reading={row.left} />
    <ReadingCell reading={row.right} />
    <td className="verdict">{COMPARISON_VERDICT_LABEL[row.verdict]}</td>
  </tr>
);

const Section = ({ section }: { section: ComparisonSection }) => (
  <Fragment>
    <tr className="comparison-section" data-section={section.id}>
      <th colSpan={COLUMN_COUNT} scope="colgroup">
        {section.title}
      </th>
    </tr>
    {section.rows.map((row) => (
      <Row key={row.label} row={row} />
    ))}
    {section.rows.length === 0 && (
      <tr data-verdict="unobserved">
        <td colSpan={COLUMN_COUNT} className="fact-unobserved">
          未観察：どちらの実行にも、この記録がありません
        </td>
      </tr>
    )}
  </Fragment>
);

const LineList = ({ side, lines }: { side: Side; lines: string[] }) =>
  lines.length === 0 ? null : (
    <li data-only-in={side}>
      {SIDE_LABEL[side]}の構成にだけある線：{lines.join("、")}
    </li>
  );

const differingRowCountOf = ({ sections }: RunComparison): number =>
  sections.flatMap((section) => section.rows).filter((row) => row.verdict === "different").length;

const Premises = ({ comparison }: { comparison: RunComparison }) => (
  <ul className="comparison-premises">
    <li data-conditions={comparison.conditionDifferences.length === 0 ? "same" : "different"}>
      {comparison.conditionDifferences.length === 0
        ? "入力と制御条件（初期HP と、観測を待つ手順を除く手順）は同じです。"
        : `入力と制御条件が違います：${comparison.conditionDifferences.join("／")}`}
    </li>
    <LineList side="left" lines={comparison.lineDifferences.onlyInLeft} />
    <LineList side="right" lines={comparison.lineDifferences.onlyInRight} />
    {comparison.cautions.map((caution) => (
      <li key={caution} className="comparison-caution">
        {caution}
      </li>
    ))}
  </ul>
);

type RunComparisonViewProps = { left: RunRecord; right: RunRecord; onClose: () => void };

// 二つの実行を横に並べる。観測記録だけから作り、未観察を同じとも違うとも表示しない
export const RunComparisonView = ({ left, right, onClose }: RunComparisonViewProps) => {
  const comparison = compareRuns(left, right);
  return (
    <section className="run-section" aria-labelledby="comparison-heading">
      <div className="comparison-title">
        <h2 id="comparison-heading">二つの実行の比較</h2>
        <button type="button" className="quiet" onClick={onClose}>
          比較を閉じる
        </button>
      </div>
      <Premises comparison={comparison} />
      <p className="hint" data-differing-rows={differingRowCountOf(comparison)}>
        色の付いた行が、二つの実行で違った観察です。各列の見出しが、その列の結果が生じた構成と実行を示します。
      </p>
      <table className="run-comparison">
        <thead>
          <tr>
            <th scope="col">観察したこと</th>
            <ColumnHeading side="left" compared={comparison.left} record={left} />
            <ColumnHeading side="right" compared={comparison.right} record={right} />
            <th scope="col">判定</th>
          </tr>
        </thead>
        <tbody>
          {comparison.sections.map((section) => (
            <Section key={section.id} section={section} />
          ))}
        </tbody>
      </table>
    </section>
  );
};
