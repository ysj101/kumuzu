import type { AttackId } from "./attack.ts";
import { attackProgressesOf, type AttackProgress } from "./attackProgress.ts";
import type { AttackResult, BossState, ConfirmedSnapshot } from "./bossState.ts";
import { HOLD_POINT_LABEL } from "./experimentProcedure.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { attackOrdersOf, type AttackOrders } from "./observationOrder.ts";
import {
  OBSERVATION_SOURCE_LABEL,
  type ObservationPoint,
  type ObservationSource,
} from "./observationPoint.ts";
import { PLAYER_LABEL, type PlayerId } from "./player.ts";
import { ATTACK_DISPLAY_STATUS_LABEL, type TerminalDisplay } from "./terminalDisplay.ts";

type ObservationStatus = ObservationEvent["outcome"]["status"];

// 観測記録の 1 行。provenance は「どこで何をして分かったか」（実験装置で保留、DB で確認 など）
export type HistoryRow = {
  sequence: number;
  point: ObservationPoint;
  source: ObservationSource;
  status: ObservationStatus;
  provenance: string;
  playerId: PlayerId | null;
  attackId: AttackId | null;
  detail: string;
};

const ENDS_WITH_ASCII = /[A-Za-z]$/;

const PROVENANCE_ACT: Record<ObservationPoint, string> = {
  pressed: "で押下",
  held: "で保留",
  released: "で解放",
  accepted: "に到達",
  enqueued: "への送信成功",
  confirmed: "で確認",
  terminalReflected: "に表示",
  confirmedStateRead: "で確認",
  workerStopped: "で集計ワーカーを停止",
  workerResumed: "で集計ワーカーを再開",
  notificationHoldArmed: "で通知の保留を開始",
  notificationHeld: "で保留",
  notificationReleased: "で通知を解放",
  notificationDelivered: "から端末へ配送",
};

const FAILED_ACT = "で失敗";

export const provenanceOf = (
  source: ObservationSource,
  point: ObservationPoint,
  status: ObservationStatus,
): string => {
  const label = OBSERVATION_SOURCE_LABEL[source];
  const spacing = ENDS_WITH_ASCII.test(label) ? " " : "";
  return `${label}${spacing}${status === "observed" ? PROVENANCE_ACT[point] : FAILED_ACT}`;
};

const DECISIVE_MARK = "・決定打";

const resultDetailOf = (result: AttackResult): string => {
  const decisive = result.outcome === "hitConfirmed" && result.decisive;
  return [
    `${ATTACK_DISPLAY_STATUS_LABEL[result.outcome]}${decisive ? DECISIVE_MARK : ""}`,
    `確定HP ${result.confirmedHp}`,
    `状態バージョン ${result.stateVersion}`,
  ].join("／");
};

const displayDetailOf = (display: TerminalDisplay, attackId: AttackId | null): string => {
  const shown = display.attacks.find((attack) => attack.attackId === attackId);
  return [
    ...(shown === undefined ? [] : [`攻撃は「${ATTACK_DISPLAY_STATUS_LABEL[shown.status]}」`]),
    `表示HP ${display.displayedHp}`,
    `最終受信バージョン ${display.lastReceivedVersion}`,
  ].join("／");
};

export const winnerTextOf = ({ lastHit }: BossState): string =>
  lastHit === null
    ? "「最後の一撃」は未確定"
    : `「最後の一撃」は${PLAYER_LABEL[lastHit.winnerPlayerId]}（決定打の攻撃ID ${lastHit.decisiveAttackId}）`;

const snapshotDetailOf = ({ boss }: ConfirmedSnapshot): string =>
  [`確定HP ${boss.confirmedHp}`, `状態バージョン ${boss.stateVersion}`, winnerTextOf(boss)].join(
    "／",
  );

const updateDetailOf = (update: BossState): string =>
  [
    `確定HP ${update.confirmedHp}`,
    `状態バージョン ${update.stateVersion}`,
    winnerTextOf(update),
  ].join("／");

const releasedDetailOf = (releasedVersions: number[]): string =>
  releasedVersions.length === 0
    ? "溜まっていた通知はありません"
    : `溜まっていた通知を、溜まった順に届けます：${releasedVersions
        .map((version) => `状態バージョン ${version}`)
        .join("、")}`;

const detailOf = (event: ObservationEvent): string => {
  if (event.outcome.status === "failed") {
    return event.outcome.reason;
  }
  switch (event.point) {
    case "pressed":
      return `ダメージ ${event.outcome.response.damage}`;
    case "held":
    case "released":
      return `保留点：${HOLD_POINT_LABEL[event.outcome.response.holdPoint]}`;
    case "accepted":
    case "workerStopped":
    case "workerResumed":
      return "";
    case "notificationHoldArmed":
      return "この端末への通知は、解放するまで配送されずに溜まります";
    case "notificationHeld":
      return `通知を配送せずに保留：${updateDetailOf(event.outcome.response)}`;
    case "notificationReleased":
      return releasedDetailOf(event.outcome.response.releasedVersions);
    case "notificationDelivered":
      return `通知：${updateDetailOf(event.outcome.response)}`;
    case "enqueued":
      return `MessageId ${event.outcome.response.messageId}`;
    case "confirmed":
      return resultDetailOf(event.outcome.response);
    case "terminalReflected":
      return displayDetailOf(event.outcome.response, event.attackId);
    case "confirmedStateRead":
      return snapshotDetailOf(event.outcome.response);
  }
};

const rowOf = (event: ObservationEvent): HistoryRow => ({
  sequence: event.sequence,
  point: event.point,
  source: event.source,
  status: event.outcome.status,
  provenance: provenanceOf(event.source, event.point, event.outcome.status),
  playerId: event.terminalPlayerId,
  attackId: event.attackId,
  detail: detailOf(event),
});

// 押下・保留・解放・受付・確定・通知・端末反映・確定状態の読出しを、観測番号の順に並べる
export const historyRowsOf = (events: ObservationEvent[]): HistoryRow[] =>
  events.toSorted((earlier, later) => earlier.sequence - later.sequence).map(rowOf);

type OrderPoint = keyof AttackOrders;

export type AttackOrderEntry = { attackId: AttackId; playerId: PlayerId; sequence: number };

// headline は、二つ以上の攻撃が並んだときに「誰が先だったか」を一文にしたもの
export type AttackOrderLine = {
  point: OrderPoint;
  label: string;
  entries: AttackOrderEntry[];
  headline: string | null;
};

const ORDER_POINTS: OrderPoint[] = ["pressed", "accepted", "confirmed"];

const ORDER_LABEL: Record<OrderPoint, string> = {
  pressed: "押した順",
  accepted: "受付に届いた順",
  confirmed: "確定した順",
};

const ORDER_ACT: Record<OrderPoint, string> = {
  pressed: "押した",
  accepted: "受付に届いた",
  confirmed: "確定した",
};

const MIN_ENTRIES_TO_COMPARE = 2;

const entriesOf = (
  progresses: AttackProgress[],
  point: OrderPoint,
  attackId: AttackId,
): AttackOrderEntry[] => {
  const progress = progresses.find((candidate) => candidate.attackId === attackId);
  const stage = progress?.stages.find(
    (candidate) => candidate.point === point && candidate.status === "observed",
  );
  return progress === undefined || stage === undefined
    ? []
    : [{ attackId, playerId: progress.playerId, sequence: stage.sequence }];
};

const headlineOf = (point: OrderPoint, entries: AttackOrderEntry[]): string | null => {
  const first = entries.at(0);
  return first === undefined || entries.length < MIN_ENTRIES_TO_COMPARE
    ? null
    : `${PLAYER_LABEL[first.playerId]}が先に${ORDER_ACT[point]}`;
};

// 押した順・受付に届いた順・確定した順を、同じ実行の観測記録から並べて読める形にする
export const attackOrderLinesOf = (events: ObservationEvent[]): AttackOrderLine[] => {
  const orders = attackOrdersOf(events);
  const progresses = attackProgressesOf(events);
  return ORDER_POINTS.map((point) => {
    const entries = orders[point].flatMap((attackId) => entriesOf(progresses, point, attackId));
    return { point, label: ORDER_LABEL[point], entries, headline: headlineOf(point, entries) };
  });
};
