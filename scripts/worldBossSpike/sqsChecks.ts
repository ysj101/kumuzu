import { SQS, SQS_WITHOUT_ROUTING, type AwsJsonCall, type AwsJsonResponse } from "./awsJson.ts";
import { judged, recorded, type Observation } from "./observation.ts";
import {
  createQueueSchema,
  describeResponse,
  parseBody,
  queueAttributesSchema,
  receiveMessageSchema,
  sendMessageSchema,
  type ReceivedMessage,
} from "./responses.ts";

const VISIBILITY_TIMEOUT_SECONDS = 1;
const NO_WAIT_SECONDS = 0;
const REDELIVERY_WAIT_SECONDS = 1;
const REDELIVERY_ATTEMPTS = 10;
const PAST_VISIBILITY_WAIT_SECONDS = VISIBILITY_TIMEOUT_SECONDS + 1;
const QUEUE_MISSING = "QueueDoesNotExist";
const NOTHING_RECEIVED = "何も受信しない";
const COUNT_ATTRIBUTES = ["ApproximateNumberOfMessages", "ApproximateNumberOfMessagesNotVisible"];

const REDELIVERED_ATTACK = { runId: "run-queue", attackId: "attack-redelivered", playerId: "aoi" };
const DELETED_ATTACK = { runId: "run-queue", attackId: "attack-deleted", playerId: "ren" };
type QueuedAttack = typeof REDELIVERED_ATTACK;

const createQueueClient = (call: AwsJsonCall, queueUrl: string) => {
  const send = (operation: string, input: object): Promise<AwsJsonResponse> =>
    call(SQS, operation, { QueueUrl: queueUrl, ...input });

  const sendOrThrow = async (operation: string, input: object): Promise<unknown> => {
    const response = await send(operation, input);
    if (response.errorType !== undefined) {
      throw new Error(`SQS ${operation} が失敗しました（${queueUrl}）: ${response.errorType}`);
    }
    return response.body;
  };

  const sendAttack = async (attack: QueuedAttack): Promise<string> =>
    parseBody(
      sendMessageSchema,
      await sendOrThrow("SendMessage", {
        MessageBody: JSON.stringify(attack),
        MessageAttributes: { attackId: { DataType: "String", StringValue: attack.attackId } },
      }),
      "SendMessage",
    ).MessageId;

  const receive = async (waitSeconds: number): Promise<ReceivedMessage[]> =>
    parseBody(
      receiveMessageSchema,
      await sendOrThrow("ReceiveMessage", {
        MaxNumberOfMessages: 1,
        WaitTimeSeconds: waitSeconds,
        MessageAttributeNames: ["All"],
        MessageSystemAttributeNames: ["All"],
      }),
      "ReceiveMessage",
    ).Messages ?? [];

  const receiveWithinAttempts = async (
    attemptsLeft: number,
  ): Promise<ReceivedMessage | undefined> => {
    const [message] = await receive(REDELIVERY_WAIT_SECONDS);
    return message !== undefined || attemptsLeft <= 1
      ? message
      : receiveWithinAttempts(attemptsLeft - 1);
  };

  const remainingCounts = async (): Promise<string[]> => {
    const { Attributes } = parseBody(
      queueAttributesSchema,
      await sendOrThrow("GetQueueAttributes", { AttributeNames: COUNT_ATTRIBUTES }),
      "GetQueueAttributes",
    );
    return COUNT_ATTRIBUTES.map((name) => `${name}=${Attributes[name] ?? "なし"}`);
  };

  return { send, sendOrThrow, sendAttack, receive, receiveWithinAttempts, remainingCounts };
};

type QueueClient = ReturnType<typeof createQueueClient>;

const describeMessage = (message: ReceivedMessage | undefined): string =>
  message === undefined
    ? NOTHING_RECEIVED
    : [
        `本文 ${message.Body}`,
        `属性 attackId=${message.MessageAttributes?.attackId?.StringValue ?? "なし"}`,
        `ApproximateReceiveCount=${message.Attributes?.ApproximateReceiveCount ?? "なし"}`,
      ].join("、");

const carries = (message: ReceivedMessage | undefined, attack: QueuedAttack): boolean =>
  message?.Body === JSON.stringify(attack) &&
  message.MessageAttributes?.attackId?.StringValue === attack.attackId;

const redeliveryChecks = async (queue: QueueClient): Promise<Observation[]> => {
  const sentMessageId = await queue.sendAttack(REDELIVERED_ATTACK);
  const [first] = await queue.receive(NO_WAIT_SECONDS);
  const [whileInvisible] = await queue.receive(NO_WAIT_SECONDS);
  const redelivered = await queue.receiveWithinAttempts(REDELIVERY_ATTEMPTS);
  const deleted = await queue.send("DeleteMessage", { ReceiptHandle: redelivered?.ReceiptHandle });
  const countsAfterDelete = await queue.remainingCounts();
  return [
    judged(
      "本文とメッセージ属性に attackId を載せて `SendMessage` → `ReceiveMessage`",
      `${describeMessage(first)}。MessageId は送信の応答と${first?.MessageId === sentMessageId ? "同じ" : "違う"}`,
      carries(first, REDELIVERED_ATTACK) && first?.MessageId === sentMessageId,
    ),
    judged(
      "削除せずに、すぐもう一度 `ReceiveMessage`",
      describeMessage(whileInvisible),
      whileInvisible === undefined,
    ),
    judged(
      "削除しないまま、短い待ち受けの `ReceiveMessage` を繰り返す（可視性タイムアウトはキューの属性で短くしてある）",
      `${describeMessage(redelivered)}。MessageId は 1 回目と${redelivered?.MessageId === first?.MessageId ? "同じ" : "違う"}、ReceiptHandle は${redelivered?.ReceiptHandle === first?.ReceiptHandle ? "同じ" : "違う"}`,
      carries(redelivered, REDELIVERED_ATTACK) &&
        redelivered?.MessageId === sentMessageId &&
        redelivered.ReceiptHandle !== first?.ReceiptHandle,
    ),
    judged(
      "再配信で受け取った ReceiptHandle で `DeleteMessage` し、`GetQueueAttributes` で残りを読む",
      `${describeResponse(deleted)}。${countsAfterDelete.join("、")}`,
      deleted.errorType === undefined && countsAfterDelete.every((count) => count.endsWith("=0")),
    ),
  ];
};

const deletionChecks = async (queue: QueueClient): Promise<Observation[]> => {
  await queue.sendAttack(DELETED_ATTACK);
  const [received] = await queue.receive(NO_WAIT_SECONDS);
  const deleted = await queue.send("DeleteMessage", { ReceiptHandle: received?.ReceiptHandle });
  const [afterTimeout] = await queue.receive(PAST_VISIBILITY_WAIT_SECONDS);
  return [
    judged(
      "別の攻撃を送信 → 受信 → すぐ `DeleteMessage`",
      `${describeMessage(received)}。削除は${describeResponse(deleted)}`,
      carries(received, DELETED_ATTACK) && deleted.errorType === undefined,
    ),
    judged(
      "削除のあと、可視性タイムアウトより長く待ち受ける `ReceiveMessage`",
      describeMessage(afterTimeout),
      afterTimeout === undefined,
    ),
  ];
};

const queueRemovalCheck = async (queue: QueueClient): Promise<Observation> => {
  await queue.sendOrThrow("DeleteQueue", {});
  const sendToDeleted = await queue.send("SendMessage", { MessageBody: "{}" });
  return judged(
    "`DeleteQueue` のあとで `SendMessage`",
    describeResponse(sendToDeleted),
    sendToDeleted.errorType === QUEUE_MISSING,
  );
};

export const sqsChecks = async (call: AwsJsonCall, queueName: string): Promise<Observation[]> => {
  const creation = {
    QueueName: queueName,
    Attributes: { VisibilityTimeout: String(VISIBILITY_TIMEOUT_SECONDS) },
  };
  const unrouted = await call(SQS_WITHOUT_ROUTING, "CreateQueue", creation);
  const created = await call(SQS, "CreateQueue", creation);
  const { QueueUrl } = parseBody(createQueueSchema, created.body, `CreateQueue ${queueName}`);
  const queue = createQueueClient(call, QueueUrl);
  return [
    recorded("Authorization ヘッダー無しで `CreateQueue`", describeResponse(unrouted)),
    judged(
      "サービス名 sqs を含む Authorization ヘッダー（署名は偽）を付けて `CreateQueue`（`VisibilityTimeout` を属性で指定）",
      describeResponse(created),
      created.errorType === undefined,
    ),
    ...(await redeliveryChecks(queue)),
    ...(await deletionChecks(queue)),
    await queueRemovalCheck(queue),
  ];
};
