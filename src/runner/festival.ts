import {
  CreateTableCommand,
  DescribeTableCommand,
  GetItemCommand,
  PutItemCommand,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { gap, linked, schema, type Diagram, type RecordRow } from "../domain/festival.ts";
import { Hono } from "hono";

type Store = { write: (minutes: number) => Promise<void>; read: () => Promise<number> };
export async function replay(d: Diagram, store: Store) {
  const rows: RecordRow[] = [];
  const cache = new Map<string, string>();
  const viaEdge = linked(d, "api", "cf");
  const functionUrl = linked(d, "cf", "lambda");
  const rest = linked(d, "gateway", "lambda") || linked(d, "gateway", "dynamoDbTable");
  async function visit(second: number, visitor: "A" | "B", entry: "cf" | "gateway" | "lambda") {
    const map = second < 2;
    const path = map ? "/map.svg" : "/api/wait";
    const route = [(second === 6 ? "直通 " : "") + "GET " + path];
    const row: RecordRow = {
      second,
      visitor,
      route,
      status: 200,
      body: "",
      calls: 0,
      reads: 0,
      files: 0,
    };
    rows.push(row);
    function deny(reason: string) {
      row.status = 403;
      route.push(reason);
    }
    if (entry !== "lambda") {
      route.push(entry === "cf" ? "CloudFront" : "REST API");
      if (linked(d, "waf", entry) && visitor === d.match && (!d.onlyApi || !map)) {
        if (d.block) return deny("AWS WAF で拒否");
        route.push("AWS WAF で集計");
      }
    }
    const save = entry === "cf" && (map ? d.mapCache : d.apiCache);
    // 全アクセスは6秒以内。60秒保存した応答は試行中に期限切れにならない。
    const hit = cache.get(path);
    if (save && hit) {
      route.push("キャッシュから配信");
      row.body = hit;
      return;
    }
    if (map) {
      route.push("S3");
      row.files++;
      row.body = "map-v1";
    } else {
      if (entry === "gateway") {
        if (d.policy && visitor === "B") return deny("リソースポリシーで拒否");
      } else {
        route.push("Lambda 関数 URL");
        if (d.restricted && (entry === "lambda" || !d.signed || !d.grant))
          return deny(
            entry === "lambda"
              ? "匿名アクセスを拒否"
              : !d.signed
                ? "OAC の署名なし"
                : "CloudFront の呼び出し許可なし",
          );
      }
      if (entry !== "gateway" || linked(d, "gateway", "lambda")) {
        route.push("Lambda");
        row.calls++;
      }
      route.push("DynamoDB");
      row.body = (await store.read()) + "分";
      row.reads++;
    }
    if (save) cache.set(path, row.body);
  }
  await store.write(10);
  await visit(0, "A", "cf");
  await visit(1, "B", "cf");
  const api = viaEdge ? "cf" : "gateway";
  await visit(2, "A", api);
  await visit(3, "B", api);
  await store.write(25);
  await visit(5, "A", api);
  if (functionUrl) {
    if (!viaEdge) await visit(6, "B", "cf");
    await visit(6, "B", "lambda");
  }
  if (viaEdge && rest) await visit(6, "B", "gateway");
  return rows;
}

const TableName = "kumuzu-festival";
async function openBooth(db: DynamoDBClient): Promise<Store> {
  try {
    await db.send(
      new CreateTableCommand({
        TableName,
        BillingMode: "PAY_PER_REQUEST",
        AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
        KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
      }),
    );
  } catch (error) {
    if (!(error instanceof Error && error.name === "ResourceInUseException")) throw error;
  }
  for (let i = 0; i < 50; i++) {
    const { Table } = await db.send(new DescribeTableCommand({ TableName }));
    if (Table?.TableStatus === "ACTIVE") {
      const Key = { id: { S: crypto.randomUUID() + "/booth-7" } };
      return {
        async write(minutes) {
          await db.send(
            new PutItemCommand({ TableName, Item: { ...Key, minutes: { N: String(minutes) } } }),
          );
        },
        async read() {
          const { Item } = await db.send(
            new GetItemCommand({ TableName, Key, ConsistentRead: true }),
          );
          const value = Number(Item?.minutes?.N);
          if (!Number.isFinite(value)) throw new Error("待ち時間を取得できません");
          return value;
        },
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("テーブルを準備できません");
}
export function festivalRoutes(open: () => Promise<DynamoDBClient>) {
  return new Hono().post("/", async (c) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || gap(parsed.data)) return c.text("接続を確認してください", 400);
    const db = await open();
    try {
      return c.json(await replay(parsed.data, await openBooth(db)));
    } catch {
      return c.text("待ち時間を読み書きできませんでした", 503);
    } finally {
      db.destroy();
    }
  });
}
