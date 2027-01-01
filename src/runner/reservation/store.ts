import {
  DescribeTableCommand,
  CreateTableCommand,
  GetItemCommand,
  PutItemCommand,
  type DynamoDBClient,
  type AttributeValue,
} from "@aws-sdk/client-dynamodb";
import { slot, type Slot, type Guards } from "../../domain/reservation/model.ts";
export const TableName = "kumuzu-reservation-lab";
export async function prepare(db: DynamoDBClient) {
  try {
    await db.send(
      new CreateTableCommand({
        TableName,
        BillingMode: "PAY_PER_REQUEST",
        AttributeDefinitions: [{ AttributeName: "runId", AttributeType: "S" }],
        KeySchema: [{ AttributeName: "runId", KeyType: "HASH" }],
      }),
    );
  } catch (error) {
    if (!(error instanceof Error && error.name === "ResourceInUseException")) throw error;
  }
  // ローカル環境では作成受付から利用可能になるまで時間がかかる。
  for (let attempt = 0; attempt < 50; attempt++) {
    const { Table } = await db.send(new DescribeTableCommand({ TableName }));
    if (Table?.TableStatus === "ACTIVE") return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("予約テーブルの準備が終わりませんでした");
}

// 各試行と図のテーブルを別の名前空間に置く。購入者が交代しても商品キーは共通。
export function inventory(db: DynamoDBClient, trial: string, table: string) {
  const key = { runId: { S: trial + "/" + table + "/last" } };
  const read = async () => {
    const { Item } = await db.send(
      new GetItemCommand({ TableName, Key: key, ConsistentRead: true }),
    );
    return Item ? slot.parse(JSON.parse(Item.payload?.S ?? "null")) : null;
  };
  const write = async (next: Slot, check?: { before: Slot; guards: Guards; now: number }) => {
    const terms: string[] = [];
    const values: Record<string, AttributeValue> = {};
    if (check) {
      const { guards: g, before, now } = check;
      if (g.version) {
        terms.push("revision = :v");
        values[":v"] = { N: String(before.revision) };
      }
      if (g.identity) {
        terms.push("reservationId = :id");
        values[":id"] = { S: before.reservation };
      }
      if (g.active) {
        terms.push("slotState = :held");
        values[":held"] = { S: "held" };
      }
      if (g.deadline) {
        terms.push("expiresAt > :now");
        values[":now"] = { N: String(now) };
      }
    }
    try {
      await db.send(
        new PutItemCommand({
          TableName,
          Item: {
            ...key,
            revision: { N: String(next.revision) },
            reservationId: { S: next.reservation },
            slotState: { S: next.state },
            expiresAt: { N: String(next.expires) },
            payload: { S: JSON.stringify(next) },
          },
          ...(terms.length
            ? { ConditionExpression: terms.join(" AND "), ExpressionAttributeValues: values }
            : {}),
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof Error && error.name === "ConditionalCheckFailedException") return false;
      throw error;
    }
  };
  return { read, write };
}
