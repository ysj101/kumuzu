import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  CreateTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
} from "@aws-sdk/client-dynamodb";
import { browserAwsClientConfig } from "../../src/browserAws/sdkRequestHandler.ts";
import { sendToWasm } from "./node_wasm.ts";

// 状態の確認は、作成中だと使えるようになるまで返らず、待ちがあっても成功する。先に書き込んで待ちの有無を見分ける
test("ブラウザ内の Wasm: テーブルを作った直後に、状態を確かめずに書き込める", async () => {
  const client = new DynamoDBClient(browserAwsClientConfig("dynamodb", sendToWasm));
  const TableName = `table-ready-${randomUUID()}`;
  const item = { id: { S: "first" } };
  await client.send(
    new CreateTableCommand({
      TableName,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
      KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
    }),
  );

  await client.send(new PutItemCommand({ TableName, Item: item }));

  const { Item } = await client.send(
    new GetItemCommand({ TableName, Key: item, ConsistentRead: true }),
  );
  assert.deepEqual(Item, item);
  const { Table } = await client.send(new DescribeTableCommand({ TableName }));
  assert.equal(Table?.TableStatus, "ACTIVE");
});
