import type { RunId } from "../../domain/worldBoss/attack.ts";
import { attackOfMessageBody } from "../../domain/worldBoss/attackMessage.ts";
import { runFailureReasonOf } from "../../domain/worldBoss/runFailureReason.ts";
import { describeError } from "../describeError.ts";
import type { HeldMessage, MessagingGateway } from "../messagingGateway.ts";
import { confirmAndRecord, type ConfirmationDependencies } from "./attackReception.ts";

// 中断すれば止められるので、待ち受けは長くてよい。エミュレーターへの要求の時間切れよりは短くする
export const RECEIVE_WAIT_SECONDS = 5;

export type TallyQueueGateway = Pick<MessagingGateway, "receive" | "deleteMessage">;

export type TallyCycleDependencies = ConfirmationDependencies & { gateway: TallyQueueGateway };

export type TallyQueue = { runId: RunId; queueUrl: string };

// interrupted は、待ち受けを中断されて何も受信しなかった一巡
export type TallyCycleReport =
  | { outcome: "interrupted" }
  | { outcome: "idle" }
  | { outcome: "processed" }
  | { outcome: "receiveFailed"; trouble: string }
  | { outcome: "troubled"; trouble: string };

const NO_TROUBLE = null;

// 確定できた攻撃のメッセージだけを消す。確定できなかった攻撃は消さず、再配信でもう一度確定を試みる
const confirmThenDelete = async (
  dependencies: TallyCycleDependencies,
  { runId, queueUrl }: TallyQueue,
  message: HeldMessage,
): Promise<string | null> => {
  const reading = attackOfMessageBody(message.body, runId);
  if (!reading.readable) {
    await dependencies.gateway.deleteMessage(queueUrl, message.receiptHandle);
    return `読めないメッセージ ${message.messageId} を破棄しました: ${reading.reason}`;
  }
  const response = await confirmAndRecord(dependencies, reading.attack, "worker");
  if (response.status !== "confirmed") {
    return `攻撃 ${reading.attack.attackId} を確定できなかったので、メッセージ ${message.messageId} を削除せず再配信に任せます: ${runFailureReasonOf(response)}`;
  }
  await dependencies.gateway.deleteMessage(queueUrl, message.receiptHandle);
  return NO_TROUBLE;
};

const troubleOfMessage = async (
  dependencies: TallyCycleDependencies,
  queue: TallyQueue,
  message: HeldMessage,
): Promise<string | null> => {
  try {
    return await confirmThenDelete(dependencies, queue, message);
  } catch (error) {
    return `メッセージ ${message.messageId} を削除できませんでした。再配信されます: ${describeError(error)}`;
  }
};

const settleInOrder = async (
  dependencies: TallyCycleDependencies,
  queue: TallyQueue,
  messages: HeldMessage[],
): Promise<string[]> => {
  const troubles: string[] = [];
  for (const message of messages) {
    const trouble = await troubleOfMessage(dependencies, queue, message);
    if (trouble !== NO_TROUBLE) {
      troubles.push(trouble);
    }
  }
  return troubles;
};

const reportOf = (messages: HeldMessage[], troubles: string[]): TallyCycleReport => {
  if (troubles.length > 0) {
    return { outcome: "troubled", trouble: troubles.join(" / ") };
  }
  return messages.length === 0 ? { outcome: "idle" } : { outcome: "processed" };
};

// キューを一度受信し、受信した攻撃を順に確定する。失敗は投げずに結果として返す
export const runTallyCycle = async (
  dependencies: TallyCycleDependencies,
  queue: TallyQueue,
  signal: AbortSignal,
): Promise<TallyCycleReport> => {
  const { gateway } = dependencies;
  try {
    const messages = await gateway.receive(queue.queueUrl, {
      waitSeconds: RECEIVE_WAIT_SECONDS,
      signal,
    });
    return reportOf(messages, await settleInOrder(dependencies, queue, messages));
  } catch (error) {
    return signal.aborted
      ? { outcome: "interrupted" }
      : {
          outcome: "receiveFailed",
          trouble: `実行 ${queue.runId} のキュー ${queue.queueUrl} を受信できませんでした: ${describeError(error)}`,
        };
  }
};
