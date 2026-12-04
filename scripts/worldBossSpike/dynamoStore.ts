import { setTimeout as sleep } from "node:timers/promises";
import { DYNAMODB, type AwsJsonCall, type AwsJsonResponse } from "./awsJson.ts";
import {
  attackKey,
  bossKey,
  consistentGet,
  consistentRunQuery,
  initialBossPut,
  tableDefinition,
  type ItemLocation,
} from "./dynamoRequests.ts";
import {
  describeTableSchema,
  getItemSchema,
  parseBody,
  querySchema,
  toBossRecord,
  type BossRecord,
} from "./responses.ts";

const TABLE_POLL_ATTEMPTS = 400;
const TABLE_POLL_INTERVAL_MS = 50;
const FIRST_POLL = 1;

export const TABLE_ACTIVE = "ACTIVE";
export const TABLE_MISSING = "ResourceNotFoundException";

export const createDynamoStore = (call: AwsJsonCall) => {
  const send = (operation: string, input: unknown): Promise<AwsJsonResponse> =>
    call(DYNAMODB, operation, input);

  const sendOrThrow = async (operation: string, input: unknown): Promise<unknown> => {
    const response = await send(operation, input);
    if (response.errorType !== undefined) {
      throw new Error(
        `DynamoDB ${operation} が失敗しました: ${response.errorType} ${JSON.stringify(input)}`,
      );
    }
    return response.body;
  };

  const tableStatus = async (tableName: string): Promise<string> => {
    const response = await send("DescribeTable", { TableName: tableName });
    return (
      response.errorType ??
      parseBody(describeTableSchema, response.body, `DescribeTable ${tableName}`).Table.TableStatus
    );
  };

  const waitForTableStatus = async (
    tableName: string,
    wantedStatus: string,
    pollNumber = FIRST_POLL,
  ): Promise<number> => {
    const status = await tableStatus(tableName);
    if (status === wantedStatus) {
      return pollNumber;
    }
    if (pollNumber >= TABLE_POLL_ATTEMPTS) {
      throw new Error(`テーブル ${tableName} が ${wantedStatus} になりません（現在 ${status}）`);
    }
    await sleep(TABLE_POLL_INTERVAL_MS);
    return waitForTableStatus(tableName, wantedStatus, pollNumber + 1);
  };

  const createTableAndWait = async (tableName: string): Promise<void> => {
    await sendOrThrow("CreateTable", tableDefinition(tableName));
    await waitForTableStatus(tableName, TABLE_ACTIVE);
  };

  const deleteTableAndWait = async (tableName: string): Promise<void> => {
    await sendOrThrow("DeleteTable", { TableName: tableName });
    await waitForTableStatus(tableName, TABLE_MISSING);
  };

  const putBoss = (location: ItemLocation, initialHp: number): Promise<unknown> =>
    sendOrThrow("PutItem", initialBossPut(location, initialHp));

  const readItem = async (
    location: ItemLocation,
    key: Record<string, { S: string }>,
  ): Promise<unknown> =>
    parseBody(
      getItemSchema,
      await sendOrThrow("GetItem", consistentGet(location, key)),
      `GetItem ${location.tableName}`,
    ).Item;

  const readBoss = async (location: ItemLocation): Promise<BossRecord | undefined> => {
    const item = await readItem(location, bossKey(location.runId));
    return item === undefined ? undefined : toBossRecord(item, `ボス項目 ${location.runId}`);
  };

  const readAttackResult = (location: ItemLocation, attackId: string): Promise<unknown> =>
    readItem(location, attackKey(location.runId, attackId));

  const readRunItems = async (location: ItemLocation): Promise<unknown[]> =>
    parseBody(
      querySchema,
      await sendOrThrow("Query", consistentRunQuery(location)),
      `Query ${location.runId}`,
    ).Items;

  return {
    send,
    sendOrThrow,
    tableStatus,
    waitForTableStatus,
    createTableAndWait,
    deleteTableAndWait,
    putBoss,
    readBoss,
    readAttackResult,
    readRunItems,
  };
};

export type DynamoStore = ReturnType<typeof createDynamoStore>;
