import type { RunId } from "../../domain/worldBoss/attack.ts";
import { invokeTallyLambda } from "./tallyLambda.ts";
import { describeError } from "../describeError.ts";
import type { HeldMessage, MessagingGateway } from "../messagingGateway.ts";
import type { ConfirmationDependencies } from "./attackReception.ts";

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

// SQSのイベントソースマッピングを模擬し、再試行が必要な項目だけを残す。
const settleInOrder = async (
  dependencies: TallyCycleDependencies,
  { runId, queueUrl }: TallyQueue,
  messages: HeldMessage[],
): Promise<string[]> => {
  if (!messages.length) return [];
  const { batchItemFailures, troubles } = await invokeTallyLambda(dependencies, runId, {
    Records: messages,
  });
  const retry = new Set(batchItemFailures.map((item) => item.itemIdentifier));
  for (const message of messages) {
    if (retry.has(message.messageId)) continue;
    try {
      await dependencies.gateway.deleteMessage(queueUrl, message.receiptHandle);
    } catch (error) {
      troubles.push(
        `メッセージ ${message.messageId} を削除できませんでした。再配信されます: ${describeError(error)}`,
      );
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
