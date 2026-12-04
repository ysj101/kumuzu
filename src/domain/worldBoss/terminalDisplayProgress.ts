import type { AttackId } from "./attack.ts";
import type { SubmitAttackResponse } from "./attackSubmission.ts";
import { INITIAL_STATE_VERSION, type BossState, type ConfirmedSnapshot } from "./bossState.ts";
import type { PlayerId } from "./player.ts";
import type { AttackDisplayStatus, TerminalDisplay } from "./terminalDisplay.ts";

// 端末が受け取ったもの。端末の表示は、その端末が受け取ったものだけから進む。
// attackStatusResponded は、応答から攻撃の状態だけを受け取る（通知で表示を作る端末の受け取り方）。
// confirmedStateNotified は、通知配送が届けた確定状態の更新
export type TerminalReception =
  | { kind: "attackPressed"; attackId: AttackId }
  | { kind: "attackResponded"; attackId: AttackId; response: SubmitAttackResponse }
  | { kind: "attackStatusResponded"; attackId: AttackId; response: SubmitAttackResponse }
  | { kind: "confirmedStateRead"; confirmed: ConfirmedSnapshot }
  | { kind: "confirmedStateNotified"; state: BossState };

type ReceivedState = { confirmedHp: number; stateVersion: number };

// state は、その応答が端末に伝えた確定状態。伝えていなければ null
export type ReceivedAttack = { status: AttackDisplayStatus; state: ReceivedState | null };

type ResponseStatusWithoutResult = Exclude<SubmitAttackResponse["status"], "confirmed">;

// 確定結果を持たない応答を、端末が攻撃の状態としてどう見せるか。応答の状態を足すときは、ここに足す
const STATUS_WITHOUT_RESULT: Record<ResponseStatusWithoutResult, AttackDisplayStatus> = {
  accepted: "accepted",
  emulatorUnreachable: "failed",
  failed: "failed",
};

const STATUS_BY_RESPONSE_STATUS = new Map<string, AttackDisplayStatus>(
  Object.entries(STATUS_WITHOUT_RESULT),
);

// 知らない状態の応答は、成功として見せない
export const attackStatusWithoutResult = (responseStatus: string): AttackDisplayStatus =>
  STATUS_BY_RESPONSE_STATUS.get(responseStatus) ?? "failed";

export const receivedAttackOf = (response: SubmitAttackResponse): ReceivedAttack => {
  if (response.status !== "confirmed") {
    return { status: attackStatusWithoutResult(response.status), state: null };
  }
  const { outcome, confirmedHp, stateVersion } = response.result;
  return { status: outcome, state: { confirmedHp, stateVersion } };
};

export const initialTerminalDisplayOf = (
  playerId: PlayerId,
  initialHp: number,
): TerminalDisplay => ({
  playerId,
  displayedHp: initialHp,
  lastReceivedVersion: INITIAL_STATE_VERSION,
  attacks: [],
});

const SETTLED_STATUSES: ReadonlySet<AttackDisplayStatus> = new Set([
  "hitConfirmed",
  "rejectedAfterDefeat",
]);

// 確定を見せた攻撃の状態は、再送の送信中や失敗で戻さない
const withAttackStatus = (
  display: TerminalDisplay,
  attackId: AttackId,
  status: AttackDisplayStatus,
): TerminalDisplay => {
  const shown = display.attacks.find((attack) => attack.attackId === attackId);
  if (shown === undefined) {
    return { ...display, attacks: [...display.attacks, { attackId, status }] };
  }
  if (SETTLED_STATUSES.has(shown.status)) {
    return display;
  }
  const attacks = display.attacks.map((attack) =>
    attack.attackId === attackId ? { attackId, status } : attack,
  );
  return { ...display, attacks };
};

// 受け取り済みのバージョンより新しいときだけ進める。遅れて届いた古い状態では巻き戻さない
const withReceivedState = (
  display: TerminalDisplay,
  state: ReceivedState | null,
): TerminalDisplay =>
  state === null || state.stateVersion <= display.lastReceivedVersion
    ? display
    : { ...display, displayedHp: state.confirmedHp, lastReceivedVersion: state.stateVersion };

const afterResponse = (
  display: TerminalDisplay,
  attackId: AttackId,
  response: SubmitAttackResponse,
): TerminalDisplay => {
  const received = receivedAttackOf(response);
  return withReceivedState(withAttackStatus(display, attackId, received.status), received.state);
};

// 読み直しで分かるのは、ボスの確定状態と、この端末が送った攻撃の結果だけ
const afterStateRead = (
  display: TerminalDisplay,
  { boss, attackResults }: ConfirmedSnapshot,
): TerminalDisplay => {
  const ownResults = attackResults.filter((result) =>
    display.attacks.some((attack) => attack.attackId === result.attackId),
  );
  const settled = ownResults.reduce(
    (shown, result) => withAttackStatus(shown, result.attackId, result.outcome),
    display,
  );
  return withReceivedState(settled, boss);
};

export const advanceTerminalDisplay = (
  display: TerminalDisplay,
  reception: TerminalReception,
): TerminalDisplay => {
  switch (reception.kind) {
    case "attackPressed":
      return withAttackStatus(display, reception.attackId, "sending");
    case "attackResponded":
      return afterResponse(display, reception.attackId, reception.response);
    case "attackStatusResponded":
      return withAttackStatus(
        display,
        reception.attackId,
        receivedAttackOf(reception.response).status,
      );
    case "confirmedStateRead":
      return afterStateRead(display, reception.confirmed);
    case "confirmedStateNotified":
      return withReceivedState(display, reception.state);
  }
};
