import type { AttackId } from "./attack.ts";
import type { ConfirmedSnapshot } from "./bossState.ts";
import { latestConfirmedObservationOf } from "./confirmedObservation.ts";
import { EXECUTION_MODE_LABEL, type ResolvedExecution } from "./configurationResolution.ts";
import { DISPLAY_METHOD_LABEL } from "./displayResolution.ts";
import type { ExperimentStep } from "./experimentProcedure.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { PLAYER_LABEL, type PlayerId } from "./player.ts";
import type { RunRecord } from "./runRecords.ts";
import { executionOfRun, inapplicableReasonOf } from "./stepApplicability.ts";
import { stepSummaryOf } from "./stepSummary.ts";
import {
  ATTACK_DISPLAY_STATUS_LABEL,
  type AttackDisplayStatus,
  type TerminalDisplay,
} from "./terminalDisplay.ts";
import { terminalReadingOf } from "./terminalDisplayLog.ts";

// 記録から読めた事実か、読めなかった（未観察）か。未観察の text は、読めなかった理由
export type Reading = { status: "observed" | "unobserved"; text: string };

const observed = (text: string): Reading => ({ status: "observed", text });
const unobserved = (text: string): Reading => ({ status: "unobserved", text });

const UNRESOLVED_EXECUTION = "構成の記録から実行の形を解決できません";
const NEVER_READ = "この実行では、DB を読み出していません";
const NO_SUCH_READ = "この実行に、この回の読出しはありません";
const NOT_IN_THIS_RUN = "この攻撃は、この実行にはありません";
const NO_ATTACK_SHOWN = "攻撃なし";
const NO_INAPPLICABLE_STEP = "なし";
const SEPARATOR = "／";

const MODE_DETAIL: Record<ResolvedExecution["mode"], string> = {
  sync: "Lambda（受付）が確定結果を待って応答",
  async: "Lambda（受付）はSQSへの登録で応答し、Lambda（集計）が確定",
};

const DISPLAY_DETAIL: Record<ResolvedExecution["display"]["method"], string> = {
  reread: "各端末が確定状態を読み直す",
  notification: "AppSync Eventsが届けた最新バージョンを表示",
};

// 端末に返った応答の読み方。確定を待った応答か、受付済みかを区別する
const RESPONSE_TEXT: Record<AttackDisplayStatus, string> = {
  sending: "応答なし（送信中のまま。受付に届いていない）",
  accepted: "受付済み（確定を待たずに応答）",
  hitConfirmed: "確定を待った応答：命中確定",
  rejectedAfterDefeat: "確定を待った応答：討伐後のため不成立",
  failed: "失敗（成功の応答は返っていない）",
};

// 「同期・読直し」のような、実行の形と表示の作り方の短い呼び名。解決できなければ null
export const configurationSummaryOf = ({ run }: RunRecord): string | null => {
  const execution = executionOfRun(run.configuration);
  return execution === undefined
    ? null
    : [EXECUTION_MODE_LABEL[execution.mode], DISPLAY_METHOD_LABEL[execution.display.method]].join(
        "・",
      );
};

export const executionModeReadingOf = ({ run }: RunRecord): Reading => {
  const execution = executionOfRun(run.configuration);
  return execution === undefined
    ? unobserved(UNRESOLVED_EXECUTION)
    : observed(`${EXECUTION_MODE_LABEL[execution.mode]}（${MODE_DETAIL[execution.mode]}）`);
};

export const displayMethodReadingOf = ({ run }: RunRecord): Reading => {
  const method = executionOfRun(run.configuration)?.display.method;
  return method === undefined
    ? unobserved(UNRESOLVED_EXECUTION)
    : observed(`${DISPLAY_METHOD_LABEL[method]}（${DISPLAY_DETAIL[method]}）`);
};

// 入力と制御条件。観測を待つ手順は、順序を保つための補いなので含めない
export const controlStepsOf = (steps: ExperimentStep[]): ExperimentStep[] =>
  steps.filter((step) => step.action !== "awaitObservation");

const winnerTextOf = ({ boss }: ConfirmedSnapshot): string =>
  boss.lastHit === null
    ? "勝者 未確定"
    : `勝者 ${PLAYER_LABEL[boss.lastHit.winnerPlayerId]}（決定打 攻撃ID ${boss.lastHit.decisiveAttackId}）`;

const confirmedTextOf = (confirmed: ConfirmedSnapshot): string =>
  [
    `確定HP ${confirmed.boss.confirmedHp}`,
    `状態バージョン ${confirmed.boss.stateVersion}`,
    winnerTextOf(confirmed),
  ].join(SEPARATOR);

const displayTextOf = ({ displayedHp, lastReceivedVersion, attacks }: TerminalDisplay): string =>
  [
    `表示HP ${displayedHp}`,
    `最終受信バージョン ${lastReceivedVersion}`,
    attacks.length === 0
      ? NO_ATTACK_SHOWN
      : attacks
          .map(
            ({ attackId, status }) =>
              `攻撃ID ${attackId} は「${ATTACK_DISPLAY_STATUS_LABEL[status]}」`,
          )
          .join("、"),
  ].join(SEPARATOR);

type StateReadEvent = Extract<ObservationEvent, { point: "confirmedStateRead" }>;

const stateReadsOf = (events: ObservationEvent[]): StateReadEvent[] =>
  events
    .flatMap((event) => (event.point === "confirmedStateRead" ? [event] : []))
    .toSorted((earlier, later) => earlier.sequence - later.sequence);

export const stateReadCountOf = ({ observations }: RunRecord): number =>
  stateReadsOf(observations).length;

// readIndex 回目（0 始まり）に DB を読み出した結果
export const confirmedAtReadOf = ({ observations }: RunRecord, readIndex: number): Reading => {
  const read = stateReadsOf(observations).at(readIndex);
  if (read === undefined) {
    return unobserved(NO_SUCH_READ);
  }
  return read.outcome.status === "observed"
    ? observed(confirmedTextOf(read.outcome.response))
    : unobserved(`読出しに失敗しました（${read.outcome.reason}）`);
};

// readIndex 回目（0 始まり）に DB を読み出した時点で、その端末が見せていた内容
export const terminalAtReadOf = (
  { run, observations }: RunRecord,
  readIndex: number,
  playerId: PlayerId,
): Reading => {
  const read = stateReadsOf(observations).at(readIndex);
  if (read === undefined) {
    return unobserved(NO_SUCH_READ);
  }
  const earlier = observations.filter((event) => event.sequence < read.sequence);
  return observed(displayTextOf(terminalReadingOf(run.initialHp, earlier, playerId).display));
};

// 最後に観察した確定状態。最後の読出しが失敗していれば、その前に読めた状態は返さない
export const lastConfirmedReadingOf = ({ observations }: RunRecord): Reading => {
  const latest = latestConfirmedObservationOf(observations);
  if (latest.status === "unobserved") {
    return unobserved(NEVER_READ);
  }
  return latest.status === "observed"
    ? observed(confirmedTextOf(latest.confirmed))
    : unobserved(`最後の読出しに失敗しました（${latest.reason}）。前に読めた状態は示しません`);
};

// 最後に観察した確定状態の勝者だけを読む。一覧に出す
export const lastWinnerReadingOf = ({ observations }: RunRecord): Reading => {
  const latest = latestConfirmedObservationOf(observations);
  return latest.status === "observed"
    ? observed(
        `${winnerTextOf(latest.confirmed)}${SEPARATOR}確定HP ${latest.confirmed.boss.confirmedHp}`,
      )
    : unobserved("未観察");
};

export const lastTerminalReadingOf = (
  { run, observations }: RunRecord,
  playerId: PlayerId,
): Reading => {
  const { display, failedRefresh } = terminalReadingOf(run.initialHp, observations, playerId);
  const failure =
    failedRefresh === null ? [] : [`最後の表示の更新は失敗（${failedRefresh.reason}）`];
  return observed([displayTextOf(display), ...failure].join(SEPARATOR));
};

const pressedAttackIdsOf = ({ observations }: RunRecord): AttackId[] => [
  ...new Set(
    observations
      .toSorted((earlier, later) => earlier.sequence - later.sequence)
      .flatMap(({ point, attackId }) =>
        point === "pressed" && attackId !== null ? [attackId] : [],
      ),
  ),
];

// 二つの実行のどちらかで押された攻撃。左の実行で押した順、続けて右の実行だけにある攻撃
export const attackIdsAcrossOf = (left: RunRecord, right: RunRecord): AttackId[] => [
  ...new Set([...pressedAttackIdsOf(left), ...pressedAttackIdsOf(right)]),
];

export const attackPlayerOf = (records: RunRecord[], attackId: AttackId): PlayerId | null =>
  records
    .flatMap(({ observations }) => observations)
    .flatMap((event) =>
      event.point === "pressed" && event.attackId === attackId ? [event.terminalPlayerId] : [],
    )
    .at(0) ?? null;

const shownStatusesOf = (events: ObservationEvent[], attackId: AttackId): AttackDisplayStatus[] =>
  events
    .toSorted((earlier, later) => earlier.sequence - later.sequence)
    .flatMap((event) =>
      event.point === "terminalReflected" &&
      event.attackId === attackId &&
      event.outcome.status === "observed"
        ? event.outcome.response.attacks.filter((attack) => attack.attackId === attackId)
        : [],
    )
    .map(({ status }) => status);

// その攻撃に、端末へ最初に返った応答。保留中で応答が返っていなければ「送信中のまま」
export const attackResponseReadingOf = (record: RunRecord, attackId: AttackId): Reading => {
  if (!pressedAttackIdsOf(record).includes(attackId)) {
    return unobserved(NOT_IN_THIS_RUN);
  }
  const statuses = shownStatusesOf(record.observations, attackId);
  const responded = statuses.find((status) => status !== "sending");
  return observed(RESPONSE_TEXT[responded ?? "sending"]);
};

// この実行の構成では適用不能だった手順
export const inapplicableStepsReadingOf = ({ run, executedSteps }: RunRecord): Reading => {
  const execution = executionOfRun(run.configuration);
  if (execution === undefined) {
    return unobserved(UNRESOLVED_EXECUTION);
  }
  const summaries = executedSteps
    .filter((step) => inapplicableReasonOf(step, execution) !== null)
    .map(stepSummaryOf);
  return observed(summaries.length === 0 ? NO_INAPPLICABLE_STEP : summaries.join("、"));
};
