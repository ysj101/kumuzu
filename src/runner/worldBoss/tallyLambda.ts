import type { RunId } from "../../domain/worldBoss/attack.ts";
import { attackOfMessageBody } from "../../domain/worldBoss/attackMessage.ts";
import { runFailureReasonOf } from "../../domain/worldBoss/runFailureReason.ts";
import type { ReceivedMessage } from "../messagingGateway.ts";
import { confirmAndRecord, type ConfirmationDependencies } from "./attackReception.ts";

// SQSイベントのうち集計関数が使う項目。削除と再配信は呼び出し側に任せる。
type TallyEvent = { Records: readonly ReceivedMessage[] };

export async function invokeTallyLambda(
  dependencies: ConfirmationDependencies,
  runId: RunId,
  event: TallyEvent,
) {
  const batchItemFailures: { itemIdentifier: string }[] = [];
  const troubles: string[] = [];
  for (const { body, messageId } of event.Records) {
    const reading = attackOfMessageBody(body, runId);
    if (!reading.readable) {
      // 本文不正は再試行しても処理できないため、従来通り破棄して記録する。
      troubles.push(`読めないメッセージ ${messageId} を破棄しました: ${reading.reason}`);
      continue;
    }
    const response = await confirmAndRecord(dependencies, reading.attack, "worker");
    if (response.status !== "confirmed") {
      batchItemFailures.push({ itemIdentifier: messageId });
      troubles.push(
        `攻撃 ${reading.attack.attackId} を確定できなかったので、メッセージ ${messageId} を削除せず再配信に任せます: ${runFailureReasonOf(response)}`,
      );
    }
  }
  return { batchItemFailures, troubles };
}
