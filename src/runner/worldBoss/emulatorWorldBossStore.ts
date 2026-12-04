import { setTimeout as sleep } from "node:timers/promises";
import {
  ConditionalCheckFailedException,
  CreateTableCommand,
  DeleteItemCommand,
  DescribeTableCommand,
  DynamoDBClient,
  PutItemCommand,
  QueryCommand,
  ResourceInUseException,
} from "@aws-sdk/client-dynamodb";
import type { RunId } from "../../domain/worldBoss/attack.ts";
import {
  readEmulatorClientConfig,
  reportingUnreachable,
  type EmulatorConnectionDependencies,
} from "../emulatorConnection.ts";
import { toAttributeItem, toPlainItem, type AttributeItem } from "./attributeValues.ts";
import {
  ITEM_ID_ATTRIBUTE,
  RUN_ID_ATTRIBUTE,
  initialBossItem,
  snapshotOfStoredItems,
} from "./storedItems.ts";
import { waitUntilTableActive } from "./tableReadiness.ts";
import type { WorldBossStore } from "./worldBossStore.ts";

export const WORLD_BOSS_TABLE_NAME = "kumuzu-world-boss";

const ITEM_IS_NEW = `attribute_not_exists(${ITEM_ID_ATTRIBUTE})`;

const createTableUnlessExists = async (client: DynamoDBClient): Promise<void> => {
  try {
    await client.send(
      new CreateTableCommand({
        TableName: WORLD_BOSS_TABLE_NAME,
        AttributeDefinitions: [
          { AttributeName: RUN_ID_ATTRIBUTE, AttributeType: "S" },
          { AttributeName: ITEM_ID_ATTRIBUTE, AttributeType: "S" },
        ],
        KeySchema: [
          { AttributeName: RUN_ID_ATTRIBUTE, KeyType: "HASH" },
          { AttributeName: ITEM_ID_ATTRIBUTE, KeyType: "RANGE" },
        ],
        BillingMode: "PAY_PER_REQUEST",
      }),
    );
  } catch (error) {
    if (!(error instanceof ResourceInUseException)) {
      throw error;
    }
  }
};

const tableStatus = async (client: DynamoDBClient): Promise<string | undefined> =>
  (await client.send(new DescribeTableCommand({ TableName: WORLD_BOSS_TABLE_NAME }))).Table
    ?.TableStatus;

const queryRunItems = async (
  client: DynamoDBClient,
  runId: RunId,
  startKey?: AttributeItem,
): Promise<AttributeItem[]> => {
  const page = await client.send(
    new QueryCommand({
      TableName: WORLD_BOSS_TABLE_NAME,
      KeyConditionExpression: "#runId = :runId",
      ExpressionAttributeNames: { "#runId": RUN_ID_ATTRIBUTE },
      ExpressionAttributeValues: { ":runId": { S: runId } },
      ConsistentRead: true,
      ExclusiveStartKey: startKey,
    }),
  );
  const items = page.Items ?? [];
  return page.LastEvaluatedKey === undefined
    ? items
    : [...items, ...(await queryRunItems(client, runId, page.LastEvaluatedKey))];
};

const putNewBoss = async (
  client: DynamoDBClient,
  runId: RunId,
  initialHp: number,
): Promise<void> => {
  try {
    await client.send(
      new PutItemCommand({
        TableName: WORLD_BOSS_TABLE_NAME,
        Item: toAttributeItem(initialBossItem(runId, initialHp)),
        ConditionExpression: ITEM_IS_NEW,
      }),
    );
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) {
      throw new Error(`実行 ${runId} のボス状態は既にあります`, { cause: error });
    }
    throw error;
  }
};

const keyOf = (item: AttributeItem): AttributeItem => {
  const runId = item[RUN_ID_ATTRIBUTE];
  const itemId = item[ITEM_ID_ATTRIBUTE];
  if (runId === undefined || itemId === undefined) {
    throw new Error(`テーブル ${WORLD_BOSS_TABLE_NAME} の項目にキーがありません`);
  }
  return { [RUN_ID_ATTRIBUTE]: runId, [ITEM_ID_ATTRIBUTE]: itemId };
};

const operations = (client: DynamoDBClient): WorldBossStore => ({
  ensureTable: async () => {
    await createTableUnlessExists(client);
    await waitUntilTableActive({
      tableName: WORLD_BOSS_TABLE_NAME,
      readStatus: () => tableStatus(client),
      pause: sleep,
    });
  },
  initializeBoss: (runId, initialHp) => putNewBoss(client, runId, initialHp),
  readConfirmed: async (runId) =>
    snapshotOfStoredItems(runId, (await queryRunItems(client, runId)).map(toPlainItem)),
  deleteRun: async (runId) => {
    const items = await queryRunItems(client, runId);
    await Promise.all(
      items.map((item) =>
        client.send(new DeleteItemCommand({ TableName: WORLD_BOSS_TABLE_NAME, Key: keyOf(item) })),
      ),
    );
  },
});

// 接続先はループバックのエミュレーターに固定する。引数でも環境変数でも変えられない
export const createEmulatorWorldBossStore = ({
  files,
  checkHealth,
}: EmulatorConnectionDependencies): WorldBossStore => {
  const run = <Result>(operation: (store: WorldBossStore) => Promise<Result>): Promise<Result> =>
    reportingUnreachable(checkHealth, async () => {
      const client = new DynamoDBClient(await readEmulatorClientConfig(files));
      try {
        return await operation(operations(client));
      } finally {
        client.destroy();
      }
    });
  return {
    ensureTable: () => run((store) => store.ensureTable()),
    initializeBoss: (runId, initialHp) => run((store) => store.initializeBoss(runId, initialHp)),
    readConfirmed: (runId) => run((store) => store.readConfirmed(runId)),
    deleteRun: (runId) => run((store) => store.deleteRun(runId)),
  };
};
