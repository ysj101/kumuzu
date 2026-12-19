import { waitUntilTableActive } from "../../src/runner/worldBoss/tableReadiness.ts";
import * as q from "@aws-sdk/client-sqs";
import * as n from "@aws-sdk/client-sns";
import * as d from "@aws-sdk/client-dynamodb";
import { queuePolicyAllowingTopics } from "../../src/runner/queuePolicy.ts";
import { observeMessage } from "../../src/runner/orders/runs/observeMessage.ts";
import { judgeAttack } from "../../src/domain/worldBoss/attackJudgement.ts";
import { initialBossItem, bossItemKey } from "../../src/runner/worldBoss/storedItems.ts";
import { toAttributeItem } from "../../src/runner/worldBoss/attributeValues.ts";
import {
  ITEM_IS_NEW,
  verdictTransaction,
  readCancellation,
} from "../../src/runner/worldBoss/verdictTransaction.ts";

export async function probe(
  config: (service: string) => q.SQSClientConfig & n.SNSClientConfig & d.DynamoDBClientConfig,
  report: (name: string, ok: boolean) => void,
  note: (message: string) => void,
) {
  async function check<T>(
    name: string,
    call: () => Promise<T>,
    valid: (value: T) => boolean = () => true,
  ) {
    try {
      const result = await call();
      report(name, valid(result));
      return result;
    } catch (e) {
      report(name, false);
      console.error(name, String(e));
      return undefined;
    }
  }
  const sqs = new q.SQSClient(config("sqs"));
  const sns = new n.SNSClient(config("sns"));
  const db = new d.DynamoDBClient(config("dynamodb"));
  const QueueUrl = (
    await check(
      "CreateQueue",
      () =>
        sqs.send(
          new q.CreateQueueCommand({
            QueueName: "shipping",
            Attributes: { VisibilityTimeout: "5" },
          }),
        ),
      (x) => !!x.QueueUrl,
    )
  )?.QueueUrl;
  const arn =
    (
      await check(
        "GetQueueAttributes",
        () => sqs.send(new q.GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["QueueArn"] })),
        (x) => !!x.Attributes?.QueueArn,
      )
    )?.Attributes?.QueueArn ?? "";
  const TopicArn =
    (
      await check(
        "CreateTopic",
        () => sns.send(new n.CreateTopicCommand({ Name: "orders" })),
        (x) => !!x.TopicArn,
      )
    )?.TopicArn ?? "";
  await check("SetQueueAttributes", () =>
    sqs.send(
      new q.SetQueueAttributesCommand({
        QueueUrl,
        Attributes: { Policy: queuePolicyAllowingTopics(arn, [TopicArn]) },
      }),
    ),
  );
  const SubscriptionArn = (
    await check(
      "Subscribe",
      () =>
        sns.send(
          new n.SubscribeCommand({
            TopicArn,
            Protocol: "sqs",
            Endpoint: arn,
            ReturnSubscriptionArn: true,
          }),
        ),
      (x) => !!x.SubscriptionArn,
    )
  )?.SubscriptionArn;
  const list = () => sns.send(new n.ListSubscriptionsByTopicCommand({ TopicArn }));
  await check("ListSubscriptionsByTopic", list, (x) => x.Subscriptions?.[0]?.Endpoint === arn);
  const Message = "order-101";
  const sent = await check(
    "SendMessage",
    () => sqs.send(new q.SendMessageCommand({ QueueUrl, MessageBody: Message })),
    (x) => !!x.MessageId,
  );
  const receive = (WaitTimeSeconds: number) =>
    sqs.send(new q.ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 10, WaitTimeSeconds }));
  const remove = (ReceiptHandle?: string) =>
    sqs.send(new q.DeleteMessageCommand({ QueueUrl, ReceiptHandle }));
  const direct = await check(
    "ReceiveMessage",
    () => receive(0),
    (x) => x.Messages?.[0]?.Body === Message && x.Messages[0].MessageId === sent?.MessageId,
  );
  await check("DeleteMessage", () => remove(direct?.Messages?.[0]?.ReceiptHandle));
  await check(
    "ReceiveMessage after delete",
    () => receive(0),
    (x) => !x.Messages?.length,
  );
  const published = await check(
    "Publish",
    () => sns.send(new n.PublishCommand({ TopicArn, Message })),
    (x) => !!x.MessageId,
  );
  const delivered = await check(
    "SNS → SQS",
    () => receive(0),
    (x) => {
      const msg = x.Messages?.[0];
      const observed = observeMessage({ messageId: msg?.MessageId ?? "", body: msg?.Body ?? "" });
      return (
        observed.payload === Message &&
        observed.deliveredBy?.topicArn === TopicArn &&
        observed.deliveredBy.publishedMessageId === published?.MessageId
      );
    },
  );
  await check("DeleteMessage (SNS)", () => remove(delivered?.Messages?.[0]?.ReceiptHandle));
  await check("SetQueueAttributes (clear policy)", () =>
    sqs.send(new q.SetQueueAttributesCommand({ QueueUrl, Attributes: { Policy: "" } })),
  );
  await sns.send(new n.PublishCommand({ TopicArn, Message: "policy-test" }));
  const unexpected = (await receive(0)).Messages ?? [];
  note(unexpected.length ? "DIFF  Policy 解除後も配送あり" : "OK  Policy 解除後は配送なし");
  for (const message of unexpected) await remove(message.ReceiptHandle);
  await check(
    "Unsubscribe",
    async () => {
      await sns.send(new n.UnsubscribeCommand({ SubscriptionArn }));
      return list();
    },
    (x) => !x.Subscriptions?.length,
  );
  await check(
    "ReceiveMessage (empty)",
    () => receive(0),
    (x) => !x.Messages?.length,
  );
  await check("DeleteQueue", () => sqs.send(new q.DeleteQueueCommand({ QueueUrl })));
  const TableName = "WorldBoss",
    runId = "probe";
  const Key = toAttributeItem(bossItemKey(runId));
  await check("CreateTable", () =>
    db.send(
      new d.CreateTableCommand({
        TableName,
        BillingMode: "PAY_PER_REQUEST",
        AttributeDefinitions: Object.keys(Key).map((AttributeName) => ({
          AttributeName,
          AttributeType: "S",
        })),
        KeySchema: [
          { AttributeName: "runId", KeyType: "HASH" },
          { AttributeName: "itemId", KeyType: "RANGE" },
        ],
      }),
    ),
  );
  await check("DescribeTable", () =>
    waitUntilTableActive({
      tableName: TableName,
      readStatus: async () =>
        (await db.send(new d.DescribeTableCommand({ TableName }))).Table?.TableStatus,
      pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    }),
  );
  const put = () =>
    db.send(
      new d.PutItemCommand({
        TableName,
        Item: toAttributeItem(initialBossItem(runId, 1)),
        ConditionExpression: ITEM_IS_NEW,
      }),
    );
  await check("PutItem", put);
  await check(
    "PutItem (duplicate)",
    () =>
      put().then(
        () => false,
        (e) => e instanceof d.ConditionalCheckFailedException,
      ),
    Boolean,
  );
  const get = () => db.send(new d.GetItemCommand({ TableName, Key, ConsistentRead: true }));
  await check("GetItem", get, (x) => x.Item?.confirmedHp?.N === "1");
  const attack = { attackId: "first", playerId: "aoi", damage: 1 } satisfies Parameters<
    typeof judgeAttack
  >[1];
  const hit = judgeAttack({ confirmedHp: 1, stateVersion: 0, lastHit: null }, attack);
  if (hit.outcome !== "hitConfirmed") throw Error("hit");
  const transact = () =>
    db.send(new d.TransactWriteItemsCommand(verdictTransaction(TableName, runId, hit)));
  await check("TransactWriteItems (Update + Put)", transact);
  await check(
    "TransactWriteItems (duplicate)",
    () =>
      transact().then(
        () => false,
        (e) =>
          e instanceof d.TransactionCanceledException &&
          readCancellation(e.CancellationReasons ?? []).status === "alreadyRecorded",
      ),
    Boolean,
  );
  const stale = judgeAttack(
    { confirmedHp: 1, stateVersion: 0, lastHit: null },
    { ...attack, attackId: "stale" },
  );
  if (stale.outcome !== "hitConfirmed") throw Error("stale");
  await check(
    "TransactWriteItems (stale)",
    () =>
      db.send(new d.TransactWriteItemsCommand(verdictTransaction(TableName, runId, stale))).then(
        () => false,
        (e) =>
          e instanceof d.TransactionCanceledException &&
          readCancellation(e.CancellationReasons ?? []).status === "bossChanged",
      ),
    Boolean,
  );
  const rejected = judgeAttack(hit.bossAfterHit, { ...attack, attackId: "late" });
  if (rejected.outcome !== "rejectedAfterDefeat") throw Error("late");
  await check("TransactWriteItems (ConditionCheck + Put)", () =>
    db.send(new d.TransactWriteItemsCommand(verdictTransaction(TableName, runId, rejected))),
  );
  await check(
    "Query",
    () =>
      db.send(
        new d.QueryCommand({
          TableName,
          KeyConditionExpression: "#runId = :runId",
          ExpressionAttributeNames: { "#runId": "runId" },
          ExpressionAttributeValues: { ":runId": { S: runId } },
          ConsistentRead: true,
        }),
      ),
    (x) =>
      x.Count === 3 &&
      !!x.Items?.some((i) => i.confirmedHp?.N === "0" && i.winnerPlayerId?.S === "aoi"),
  );
  await check(
    "DeleteItem",
    async () => {
      await db.send(new d.DeleteItemCommand({ TableName, Key }));
      return get();
    },
    (x) => !x.Item,
  );
}
