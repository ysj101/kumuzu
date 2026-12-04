import {
  damageUpdate,
  initialBoss,
  initialBossPut,
  tableDefinition,
  type Attack,
  type ItemLocation,
} from "./dynamoRequests.ts";
import { TABLE_ACTIVE, TABLE_MISSING, type DynamoStore } from "./dynamoStore.ts";
import { judged, recorded, type Observation } from "./observation.ts";
import { createTableSchema, describeBoss, describeResponse, parseBody } from "./responses.ts";

const TABLE_EXISTS = "ResourceInUseException";
const HP_OF_FIRST_BOSS = 3;
const HP_OF_SECOND_BOSS = 5;
const HP_OF_PROBE_BOSS = 1;
const SHARED_RUN_ID = "run-same-id";
const PROBE_ATTACK: Attack = { attackId: "attack-probe", playerId: "aoi", damage: 1 };

export type RunTables = { firstTable: string; secondTable: string };

const creationChecks = async (store: DynamoStore, tableName: string): Promise<Observation[]> => {
  const probe = initialBossPut({ tableName, runId: "run-creation" }, HP_OF_PROBE_BOSS);
  const created = await store.send("CreateTable", tableDefinition(tableName));
  const immediatePut = await store.send("PutItem", probe);
  const statusAtCreation =
    created.errorType ??
    parseBody(createTableSchema, created.body, "CreateTable").TableDescription.TableStatus;
  const pollsUntilActive = await store.waitForTableStatus(tableName, TABLE_ACTIVE);
  const putAfterActive = await store.send("PutItem", probe);
  const recreated = await store.send("CreateTable", tableDefinition(tableName));
  return [
    judged(
      "`CreateTable`（runId と itemId の複合キー、オンデマンド）",
      `応答の TableStatus は ${statusAtCreation}`,
      created.errorType === undefined,
    ),
    recorded("作成の応答を受けた直後に `PutItem`", describeResponse(immediatePut)),
    judged(
      "`DescribeTable` が ACTIVE を返してから `PutItem`",
      `${describeResponse(putAfterActive)}（ACTIVE を見たのは ${pollsUntilActive} 回目の問い合わせ）`,
      putAfterActive.errorType === undefined,
    ),
    judged(
      "同じ名前でもう一度 `CreateTable`",
      describeResponse(recreated),
      recreated.errorType === TABLE_EXISTS,
    ),
  ];
};

const hitOnce = async (store: DynamoStore, location: ItemLocation, hp: number): Promise<unknown> =>
  store.sendOrThrow("UpdateItem", damageUpdate(location, PROBE_ATTACK, initialBoss(hp)));

const separationCheck = async (
  store: DynamoStore,
  question: string,
  attacked: ItemLocation,
  untouched: ItemLocation,
): Promise<Observation> => {
  await store.putBoss(attacked, HP_OF_FIRST_BOSS);
  await store.putBoss(untouched, HP_OF_SECOND_BOSS);
  await hitOnce(store, attacked, HP_OF_FIRST_BOSS);
  const attackedBoss = await store.readBoss(attacked);
  const untouchedBoss = await store.readBoss(untouched);
  return judged(
    question,
    `攻撃した側は ${describeBoss(attackedBoss)}、もう一方は ${describeBoss(untouchedBoss)}`,
    attackedBoss?.hp === HP_OF_FIRST_BOSS - PROBE_ATTACK.damage &&
      untouchedBoss?.hp === HP_OF_SECOND_BOSS,
  );
};

const deletionChecks = async (store: DynamoStore, tableName: string): Promise<Observation[]> => {
  const location = { tableName, runId: SHARED_RUN_ID };
  await store.sendOrThrow("DeleteTable", { TableName: tableName });
  const statusAfterDelete = await store.tableStatus(tableName);
  const pollsUntilMissing = await store.waitForTableStatus(tableName, TABLE_MISSING);
  const putToDeleted = await store.send("PutItem", initialBossPut(location, HP_OF_PROBE_BOSS));
  await store.createTableAndWait(tableName);
  const bossAfterRecreation = await store.readBoss(location);
  return [
    recorded("`DeleteTable` の直後に `DescribeTable`", statusAfterDelete),
    judged(
      "`DescribeTable` を繰り返して削除の完了を待つ",
      `${TABLE_MISSING} を返すようになる（${pollsUntilMissing} 回目の問い合わせ）`,
      true,
    ),
    judged(
      "削除したテーブルへ `PutItem`",
      describeResponse(putToDeleted),
      putToDeleted.errorType === TABLE_MISSING,
    ),
    judged(
      "同じ名前で作り直して、削除前に入れたボスを読む",
      describeBoss(bossAfterRecreation),
      bossAfterRecreation === undefined,
    ),
  ];
};

export const tableChecks = async (
  store: DynamoStore,
  tables: RunTables,
): Promise<Observation[]> => {
  const creation = await creationChecks(store, tables.firstTable);
  await store.createTableAndWait(tables.secondTable);
  const perRunTable = await separationCheck(
    store,
    "実行ごとに別のテーブル：同じキーのボスを 2 つのテーブルに置き、片方だけ攻撃する",
    { tableName: tables.firstTable, runId: SHARED_RUN_ID },
    { tableName: tables.secondTable, runId: SHARED_RUN_ID },
  );
  const sharedTable = await separationCheck(
    store,
    "1 つのテーブルで runId をキーに含める：2 つの runId のボスを置き、片方だけ攻撃する",
    { tableName: tables.firstTable, runId: "run-first" },
    { tableName: tables.firstTable, runId: "run-second" },
  );
  const deletion = await deletionChecks(store, tables.secondTable);
  return [...creation, perRunTable, sharedTable, ...deletion];
};
