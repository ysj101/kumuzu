import { GetItemCommand, PutItemCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { Hono } from "hono";
import { choices, command, recordSchema, type Trial } from "../../domain/reservation/model.ts";
import { prepare, TableName } from "./store.ts";
import { simulate } from "./simulate.ts";
export type OpenDatabase = () => Promise<DynamoDBClient>;
export function reservationRoutes(open: OpenDatabase) {
  return new Hono().post("/", async (c) => {
    const parsed = command.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.text("構成と操作を確認してください", 400);
    const { id, version, action, design, first } = parsed.data;
    const db = await open();
    try {
      if (version === 0) await prepare(db);
      const Key = { runId: { S: id } };
      const { Item } = await db.send(new GetItemCommand({ TableName, Key, ConsistentRead: true }));
      const run: Trial = Item
        ? recordSchema.parse(JSON.parse(Item.data?.S ?? "null"))
        : { id, first, design, history: [] };
      if (first !== run.first || JSON.stringify(design) !== JSON.stringify(run.design))
        return c.text("構成が変わりました", 409);
      if (run.history[version]?.action === action) return c.json(run);
      if (run.history.length !== version || !choices(run.history, run.design).includes(action))
        return c.text("操作を確認してください", 409);
      run.history.push(await simulate(db, run, action));
      await db.send(
        new PutItemCommand({
          TableName,
          Item: { ...Key, data: { S: JSON.stringify(run) }, revision: { N: String(version + 1) } },
          ConditionExpression: version ? "revision = :v" : "attribute_not_exists(runId)",
          ExpressionAttributeValues: version ? { ":v": { N: String(version) } } : undefined,
        }),
      );
      return c.json(run);
    } catch (error) {
      if (error instanceof Error && error.name === "ConditionalCheckFailedException")
        return c.text("操作が競合しました", 409);
      return c.text("予約記録を読み書きできませんでした", 503);
    } finally {
      db.destroy();
    }
  });
}
