import {
  DescribeTableCommand,
  CreateTableCommand,
  GetItemCommand,
  PutItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { Hono } from "hono";
import {
  advance,
  commandSchema,
  saleSchema,
  options,
  initial,
  type Sale,
} from "../../domain/reservation/sale.ts";

const TableName = "kumuzu-reservation-runs";
export type OpenDatabase = () => Promise<DynamoDBClient>;

async function prepare(db: DynamoDBClient) {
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
  // ローカル版は作成受付から利用可能になるまで時間がかかる。
  for (let attempt = 0; attempt < 50; attempt++) {
    const { Table } = await db.send(new DescribeTableCommand({ TableName }));
    if (Table?.TableStatus === "ACTIVE") return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("予約テーブルの準備が終わりませんでした");
}

// 同じ実験の在庫・申込・記録を1項目にまとめ、読み込んだ版に対してだけ更新する。
export function reservationRoutes(open: OpenDatabase) {
  return new Hono().post("/", async (c) => {
    const parsed = commandSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.text("操作を確認してください", 400);
    const { id, method, version, action } = parsed.data;
    const db = await open();
    try {
      if (version === 0) await prepare(db);
      const Key = { runId: { S: id } };
      const { Item } = await db.send(new GetItemCommand({ TableName, Key, ConsistentRead: true }));
      const current: Sale = Item
        ? saleSchema.parse(JSON.parse(Item.data?.S ?? "null"))
        : { method, history: [] };
      if (current.method !== method) return c.text("方式が異なります", 409);
      // 応答を失って同じ操作を再試行しても抽選や決済を繰り返さない。
      if (current.history[version]?.action === action) return c.json(current);
      if (
        version !== current.history.length ||
        !options(current.history.at(-1) ?? initial).includes(action)
      )
        return c.text("操作順が異なります", 409);
      const updated = advance(current, action, Math.random() < 0.5 ? "A" : "B");
      await db.send(
        new PutItemCommand({
          TableName,
          Item: {
            ...Key,
            data: { S: JSON.stringify(updated) },
            revision: { N: String(version + 1) },
          },
          ConditionExpression:
            version === 0 ? "attribute_not_exists(runId)" : "revision = :expected",
          ExpressionAttributeValues:
            version === 0 ? undefined : { ":expected": { N: String(version) } },
        }),
      );
      return c.json(updated);
    } catch (error) {
      if (error instanceof Error && error.name === "ConditionalCheckFailedException")
        return c.text("更新が競合しました", 409);

      return c.text("予約記録を読み書きできませんでした", 503);
    } finally {
      db.destroy();
    }
  });
}
