import {
  ConditionalCheckFailedException,
  CreateTableCommand,
  DeleteItemCommand,
  DescribeTableCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  ResourceInUseException,
  TransactWriteItemsCommand,
  TransactionCanceledException,
  TransactionConflictException,
} from "@aws-sdk/client-dynamodb";
import type { AttackId, RunId } from "../../domain/worldBoss/attack.ts";
import type { AttackVerdict } from "../../domain/worldBoss/attackJudgement.ts";
import type { AttackResult } from "../../domain/worldBoss/bossState.ts";
import { WORLD_BOSS_TABLE_NAME } from "../../domain/worldBoss/storageBinding.ts";
import { reportingUnreachable, type BackendConnection } from "../reportingUnreachable.ts";
import { toAttributeItem, toPlainItem, type AttributeItem } from "./attributeValues.ts";
import {
  ITEM_ID_ATTRIBUTE,
  RUN_ID_ATTRIBUTE,
  attackResultItemKey,
  attackResultOfStoredItem,
  bossItemKey,
  bossOfStoredItem,
  initialBossItem,
  snapshotOfStoredItems,
  type PlainItem,
} from "./storedItems.ts";
import { waitUntilTableActive } from "./tableReadiness.ts";
import { noItemsIfTableMissing } from "./missingTable.ts";
import { ITEM_IS_NEW, readCancellation, verdictTransaction } from "./verdictTransaction.ts";
import type { VerdictCommit, WorldBossStore } from "./worldBossStore.ts";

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

const consistentGet = async (
  client: DynamoDBClient,
  key: PlainItem,
): Promise<PlainItem | undefined> => {
  const { Item } = await client.send(
    new GetItemCommand({
      TableName: WORLD_BOSS_TABLE_NAME,
      Key: toAttributeItem(key),
      ConsistentRead: true,
    }),
  );
  return Item === undefined ? undefined : toPlainItem(Item);
};

const readAttackResult = async (
  client: DynamoDBClient,
  runId: RunId,
  attackId: AttackId,
): Promise<AttackResult | undefined> => {
  const item = await consistentGet(client, attackResultItemKey(runId, attackId));
  return item === undefined ? undefined : attackResultOfStoredItem(runId, item);
};

const recordedResult = async (
  client: DynamoDBClient,
  runId: RunId,
  attackId: AttackId,
  storedItem: AttributeItem | undefined,
): Promise<AttackResult> => {
  const result =
    storedItem === undefined
      ? await readAttackResult(client, runId, attackId)
      : attackResultOfStoredItem(runId, toPlainItem(storedItem));
  if (result === undefined) {
    throw new Error(
      `実行 ${runId} の攻撃 ${attackId} は保存済みと応答されたのに、結果を読めません`,
    );
  }
  return result;
};

const commitOfCancellation = async (
  client: DynamoDBClient,
  runId: RunId,
  attackId: AttackId,
  canceled: TransactionCanceledException,
): Promise<VerdictCommit> => {
  const reading = readCancellation(canceled.CancellationReasons ?? []);
  if (reading.status === "bossChanged") {
    return reading;
  }
  if (reading.status === "alreadyRecorded") {
    const result = await recordedResult(client, runId, attackId, reading.storedItem);
    return { status: "alreadyRecorded", result };
  }
  throw new Error(
    `実行 ${runId} の攻撃 ${attackId} の確定が、読めない理由で取り消されました: ${reading.codes.join(", ")}`,
    { cause: canceled },
  );
};

const commitVerdict = async (
  client: DynamoDBClient,
  runId: RunId,
  verdict: AttackVerdict,
): Promise<VerdictCommit> => {
  try {
    await client.send(
      new TransactWriteItemsCommand(verdictTransaction(WORLD_BOSS_TABLE_NAME, runId, verdict)),
    );
    return { status: "committed" };
  } catch (error) {
    if (error instanceof TransactionConflictException) {
      return { status: "bossChanged" };
    }
    if (error instanceof TransactionCanceledException) {
      return commitOfCancellation(client, runId, verdict.result.attackId, error);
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

type Pause = (durationMs: number) => Promise<unknown>;

const operations = (client: DynamoDBClient, pause: Pause): WorldBossStore => ({
  ensureTable: async () => {
    await createTableUnlessExists(client);
    await waitUntilTableActive({
      tableName: WORLD_BOSS_TABLE_NAME,
      readStatus: () => tableStatus(client),
      pause,
    });
  },
  initializeBoss: (runId, initialHp) => putNewBoss(client, runId, initialHp),
  readConfirmed: async (runId) =>
    snapshotOfStoredItems(runId, (await queryRunItems(client, runId)).map(toPlainItem)),
  readBoss: async (runId) => {
    const item = await consistentGet(client, bossItemKey(runId));
    return item === undefined ? undefined : bossOfStoredItem(runId, item);
  },
  readAttackResult: (runId, attackId) => readAttackResult(client, runId, attackId),
  commitVerdict: (runId, verdict) => commitVerdict(client, runId, verdict),
  deleteRun: async (runId) => {
    const items = await noItemsIfTableMissing(() => queryRunItems(client, runId));
    await Promise.all(
      items.map((item) =>
        client.send(new DeleteItemCommand({ TableName: WORLD_BOSS_TABLE_NAME, Key: keyOf(item) })),
      ),
    );
  },
});

export type SdkWorldBossStoreDependencies = BackendConnection & {
  // 操作ごとに開き、終わったら閉じる
  openClient: () => Promise<DynamoDBClient>;
  pause: Pause;
};

export const createSdkWorldBossStore = ({
  openClient,
  pause,
  ...connection
}: SdkWorldBossStoreDependencies): WorldBossStore => {
  const run = <Result>(operation: (store: WorldBossStore) => Promise<Result>): Promise<Result> =>
    reportingUnreachable(connection, async () => {
      const client = await openClient();
      try {
        return await operation(operations(client, pause));
      } finally {
        client.destroy();
      }
    });
  return {
    ensureTable: () => run((store) => store.ensureTable()),
    initializeBoss: (runId, initialHp) => run((store) => store.initializeBoss(runId, initialHp)),
    readConfirmed: (runId) => run((store) => store.readConfirmed(runId)),
    readBoss: (runId) => run((store) => store.readBoss(runId)),
    readAttackResult: (runId, attackId) => run((store) => store.readAttackResult(runId, attackId)),
    commitVerdict: (runId, verdict) => run((store) => store.commitVerdict(runId, verdict)),
    deleteRun: (runId) => run((store) => store.deleteRun(runId)),
  };
};
