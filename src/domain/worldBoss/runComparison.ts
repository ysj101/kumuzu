import type { AttackId, RunId } from "./attack.ts";
import { lineDifferencesOf, type LineDifferences } from "./configurationDifference.ts";
import { isSameWorldBossConfiguration } from "./configurationSnapshot.ts";
import type { ExperimentStep } from "./experimentProcedure.ts";
import { attackOrdersOf, type AttackOrders } from "./observationOrder.ts";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "./player.ts";
import {
  attackIdsAcrossOf,
  attackPlayerOf,
  attackResponseReadingOf,
  configurationSummaryOf,
  confirmedAtReadOf,
  controlStepsOf,
  displayMethodReadingOf,
  executionModeReadingOf,
  inapplicableStepsReadingOf,
  lastConfirmedReadingOf,
  lastTerminalReadingOf,
  stateReadCountOf,
  terminalAtReadOf,
  type Reading,
} from "./runReading.ts";
import type { RunRecord } from "./runRecords.ts";
import { stepSummaryOf } from "./stepSummary.ts";

// unobserved は、片方または両方が未観察。同じとも違うとも言えない
export type ComparisonVerdict = "same" | "different" | "unobserved";

export const COMPARISON_VERDICT_LABEL: Record<ComparisonVerdict, string> = {
  same: "同じ",
  different: "違う",
  unobserved: "片方または両方が未観察",
};

export type ComparisonRow = {
  label: string;
  left: Reading;
  right: Reading;
  verdict: ComparisonVerdict;
};

export type ComparisonSectionId =
  | "configuration"
  | "conditions"
  | "responses"
  | "stateReads"
  | "finalState"
  | "orders"
  | "inapplicable";

export type ComparisonSection = { id: ComparisonSectionId; title: string; rows: ComparisonRow[] };

// その列の結果が、どの構成の、どの実行で生じたか
export type ComparedRun = {
  runId: RunId;
  configurationSummary: string | null;
  initialHp: number;
  rerunOfRunId: RunId | null;
  lastHitRule: string | null;
};

// conditionDifferences が空なら、入力と制御条件は同じ。cautions は、比較を読むときの注意
export type RunComparison = {
  left: ComparedRun;
  right: ComparedRun;
  sameConfiguration: boolean;
  lineDifferences: LineDifferences;
  conditionDifferences: string[];
  sections: ComparisonSection[];
  cautions: string[];
};

export const RACE_CAUTION =
  "並行競争の勝者は毎回同じとは限りません。同時解放を含む実行では、同じ入力と制御条件でも、どちらの攻撃が先に確定するかは実行のたびに変わりえます";
export const DIFFERENT_CONDITIONS_CAUTION =
  "入力と制御条件が違うので、結果の違いが構成の違いによるとは限りません";
export const SAME_CONFIGURATION_CAUTION =
  "二つの実行の構成は同じです。結果の違いは、構成の違いによるものではありません";
export const LOCAL_ONLY_CAUTION =
  "手元の実験で観測した順序と表示の違いです。本番の遅延や収容人数を表すものではありません";

const FIRST_ORDINAL = 1;
const EMPTY_ORDER = "この順序の観測はありません";

const verdictOf = (left: Reading, right: Reading): ComparisonVerdict => {
  if (left.status === "unobserved" || right.status === "unobserved") {
    return "unobserved";
  }
  return left.text === right.text ? "same" : "different";
};

type Records = { left: RunRecord; right: RunRecord };

const rowOf = (
  { left, right }: Records,
  label: string,
  readingOf: (record: RunRecord) => Reading,
): ComparisonRow => {
  const readings = { left: readingOf(left), right: readingOf(right) };
  return { label, ...readings, verdict: verdictOf(readings.left, readings.right) };
};

const observedText = (text: string): Reading => ({ status: "observed", text });

const configurationRowsOf = (records: Records): ComparisonRow[] => [
  rowOf(records, "実行の形（攻撃に何をもって応答するか）", executionModeReadingOf),
  rowOf(records, "表示の作り方（どの HP を端末に見せるか）", displayMethodReadingOf),
];

const stepsReadingOf = ({ executedSteps }: RunRecord): Reading =>
  observedText(controlStepsOf(executedSteps).map(stepSummaryOf).join(" → ") || "操作なし");

const conditionRowsOf = (records: Records): ComparisonRow[] => [
  rowOf(records, "初期HP", ({ run }) => observedText(`初期HP ${run.initialHp}`)),
  rowOf(records, "入力と制御の手順（観測を待つ手順を除く）", stepsReadingOf),
];

const stepTextAt = (steps: ExperimentStep[], index: number): string => {
  const step = steps.at(index);
  return step === undefined ? "手順なし" : `「${stepSummaryOf(step)}」`;
};

const stepDifferencesOf = (left: ExperimentStep[], right: ExperimentStep[]): string[] => {
  const longer = left.length >= right.length ? left : right;
  const index = longer.findIndex(
    (_step, position) => JSON.stringify(left.at(position)) !== JSON.stringify(right.at(position)),
  );
  return index < 0
    ? []
    : [
        `${index + FIRST_ORDINAL} 番目の手順が違います：左は${stepTextAt(left, index)}、右は${stepTextAt(right, index)}`,
      ];
};

// 入力と制御条件の違い。同じなら空
export const conditionDifferencesOf = (left: RunRecord, right: RunRecord): string[] => [
  ...(left.run.initialHp === right.run.initialHp
    ? []
    : [`初期HP が違います：左は ${left.run.initialHp}、右は ${right.run.initialHp}`]),
  ...stepDifferencesOf(controlStepsOf(left.executedSteps), controlStepsOf(right.executedSteps)),
];

const responseLabelOf = (records: Records, attackId: AttackId): string => {
  const playerId = attackPlayerOf([records.left, records.right], attackId);
  const owner = playerId === null ? "" : `${PLAYER_LABEL[playerId]}の`;
  return `${owner}攻撃（攻撃ID ${attackId}）への応答`;
};

const responseRowsOf = (records: Records): ComparisonRow[] =>
  attackIdsAcrossOf(records.left, records.right).map((attackId) =>
    rowOf(records, responseLabelOf(records, attackId), (record) =>
      attackResponseReadingOf(record, attackId),
    ),
  );

const terminalLabelOf = (playerId: PlayerId): string => `${PLAYER_LABEL[playerId]}の端末の表示`;

const rowsAtReadOf = (records: Records, readIndex: number): ComparisonRow[] => {
  const moment = `${readIndex + FIRST_ORDINAL} 回目に DB を読み出した時点`;
  return [
    rowOf(records, `${moment}：DB の確定HP・勝者`, (record) =>
      confirmedAtReadOf(record, readIndex),
    ),
    ...playerIdSchema.options.map((playerId) =>
      rowOf(records, `${moment}：${terminalLabelOf(playerId)}`, (record) =>
        terminalAtReadOf(record, readIndex, playerId),
      ),
    ),
  ];
};

const stateReadRowsOf = (records: Records): ComparisonRow[] => {
  const readCount = Math.max(stateReadCountOf(records.left), stateReadCountOf(records.right));
  return Array.from({ length: readCount }, (_unused, readIndex) =>
    rowsAtReadOf(records, readIndex),
  ).flat();
};

const finalStateRowsOf = (records: Records): ComparisonRow[] => [
  rowOf(records, "最後に観察した確定HP・勝者・決定打", lastConfirmedReadingOf),
  ...playerIdSchema.options.map((playerId) =>
    rowOf(records, `${terminalLabelOf(playerId)}（最後）`, (record) =>
      lastTerminalReadingOf(record, playerId),
    ),
  ),
];

const ORDER_LABEL: Record<keyof AttackOrders, string> = {
  pressed: "押した順",
  accepted: "受付に届いた順",
  confirmed: "確定した順",
};

const ORDER_POINTS: (keyof AttackOrders)[] = ["pressed", "accepted", "confirmed"];

const orderReadingOf = (record: RunRecord, point: keyof AttackOrders): Reading => {
  const attackIds = attackOrdersOf(record.observations)[point];
  const names = attackIds.map((attackId) => {
    const playerId = attackPlayerOf([record], attackId);
    return playerId === null ? attackId : `${PLAYER_LABEL[playerId]}（${attackId}）`;
  });
  return names.length === 0
    ? { status: "unobserved", text: EMPTY_ORDER }
    : observedText(names.join(" → "));
};

const orderRowsOf = (records: Records): ComparisonRow[] =>
  ORDER_POINTS.map((point) =>
    rowOf(records, ORDER_LABEL[point], (record) => orderReadingOf(record, point)),
  );

const sectionsOf = (records: Records): ComparisonSection[] => [
  { id: "configuration", title: "構成の違い", rows: configurationRowsOf(records) },
  { id: "conditions", title: "入力と制御条件", rows: conditionRowsOf(records) },
  { id: "responses", title: "各攻撃への応答", rows: responseRowsOf(records) },
  { id: "stateReads", title: "DB を読み出した時点ごとの状態", rows: stateReadRowsOf(records) },
  { id: "finalState", title: "最後の状態", rows: finalStateRowsOf(records) },
  { id: "orders", title: "攻撃の順序", rows: orderRowsOf(records) },
  {
    id: "inapplicable",
    title: "その構成では適用不能だった手順",
    rows: [rowOf(records, "適用不能だった手順", inapplicableStepsReadingOf)],
  },
];

const comparedRunOf = (record: RunRecord): ComparedRun => ({
  runId: record.run.runId,
  configurationSummary: configurationSummaryOf(record),
  initialHp: record.run.initialHp,
  rerunOfRunId: record.run.rerunOfRunId,
  lastHitRule: record.run.declaration.lastHitRule ?? null,
});

const releasesTogether = ({ executedSteps }: RunRecord): boolean =>
  executedSteps.some((step) => step.action === "releaseTogether");

const cautionsOf = (
  { left, right }: Records,
  sameConfiguration: boolean,
  conditionDifferences: string[],
): string[] => [
  ...(releasesTogether(left) || releasesTogether(right) ? [RACE_CAUTION] : []),
  ...(conditionDifferences.length > 0 ? [DIFFERENT_CONDITIONS_CAUTION] : []),
  ...(sameConfiguration ? [SAME_CONFIGURATION_CAUTION] : []),
  LOCAL_ONLY_CAUTION,
];

// 二つの実行の記録を並べる。未観察は、同じとも違うとも判定しない
export const compareRuns = (left: RunRecord, right: RunRecord): RunComparison => {
  const records = { left, right };
  const sameConfiguration = isSameWorldBossConfiguration(
    left.run.configuration,
    right.run.configuration,
  );
  const conditionDifferences = conditionDifferencesOf(left, right);
  return {
    left: comparedRunOf(left),
    right: comparedRunOf(right),
    sameConfiguration,
    lineDifferences: lineDifferencesOf(left.run.configuration, right.run.configuration),
    conditionDifferences,
    sections: sectionsOf(records),
    cautions: cautionsOf(records, sameConfiguration, conditionDifferences),
  };
};
