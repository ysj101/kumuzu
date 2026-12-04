import type { AwsJsonResponse } from "./awsJson.ts";
import {
  ATTACK_REASON_INDEX,
  BOSS_REASON_INDEX,
  bossAfterHit,
  damageUpdate,
  hitTransaction,
  initialBoss,
  type Attack,
  type BossState,
  type ItemLocation,
} from "./dynamoRequests.ts";
import type { DynamoStore } from "./dynamoStore.ts";
import { judged, type Observation } from "./observation.ts";
import {
  attackResultItemSchema,
  cancellationItem,
  describeBoss,
  describeResponse,
  getItemSchema,
  toBossRecord,
  updateItemSchema,
  type BossRecord,
} from "./responses.ts";

const INITIAL_HP = 3;
const OVERSIZED_DAMAGE = 5;
const CONDITION_FAILED = "ConditionalCheckFailedException";
const BOSS_CONDITION_FAILED = "TransactionCanceledException [ConditionalCheckFailed, None]";
const ATTACK_CONDITION_FAILED = "TransactionCanceledException [None, ConditionalCheckFailed]";
const BOTH_CONDITIONS_FAILED =
  "TransactionCanceledException [ConditionalCheckFailed, ConditionalCheckFailed]";
const NOT_RETURNED = "返らない";
const BOSS_AND_ONE_RESULT = 2;

const FIRST_ATTACK: Attack = { attackId: "attack-first", playerId: "aoi", damage: 1 };
const SECOND_ATTACK: Attack = { attackId: "attack-second", playerId: "ren", damage: 1 };
const OVERSIZED_ATTACK: Attack = { ...SECOND_ATTACK, damage: OVERSIZED_DAMAGE };

const sameBoss = (boss: BossRecord | undefined, state: BossState): boolean =>
  boss?.hp === state.hp && boss.version === state.version;

const toBossOrUndefined = (item: unknown): BossRecord | undefined =>
  item === undefined ? undefined : toBossRecord(item, "条件不一致の応答");

const describeReturnedItem = (item: unknown): string =>
  item === undefined ? NOT_RETURNED : describeBoss(toBossOrUndefined(item));

const returnedAttributes = (response: AwsJsonResponse): unknown =>
  updateItemSchema.safeParse(response.body).data?.Attributes;

const returnedOldItem = (response: AwsJsonResponse): unknown =>
  getItemSchema.safeParse(response.body).data?.Item;

const describeStoredResult = (item: unknown): string => {
  const result = attackResultItemSchema.safeParse(item);
  return result.success
    ? `${result.data.itemId.S} outcome=${result.data.outcome.S} hpAfter=${result.data.hpAfter.N}`
    : NOT_RETURNED;
};

export const conditionalUpdateChecks = async (
  store: DynamoStore,
  location: ItemLocation,
): Promise<Observation[]> => {
  const start = initialBoss(INITIAL_HP);
  const afterFirst = bossAfterHit(start, FIRST_ATTACK);
  const update = (attack: Attack, expected: BossState): Promise<AwsJsonResponse> =>
    store.send("UpdateItem", {
      ...damageUpdate(location, attack, expected),
      ReturnValues: "ALL_NEW",
    });
  await store.putBoss(location, INITIAL_HP);
  const matched = await update(FIRST_ATTACK, start);
  const stale = await update(SECOND_ATTACK, start);
  const oversized = await update(OVERSIZED_ATTACK, afterFirst);
  const bossAtEnd = await store.readBoss(location);
  return [
    judged(
      "バージョン一致を条件に HP を減らす `UpdateItem`（`ReturnValues: ALL_NEW`）",
      `${describeResponse(matched)}。応答の Attributes は ${describeReturnedItem(returnedAttributes(matched))}`,
      matched.errorType === undefined,
    ),
    judged(
      "古いバージョンを条件にもう一度 `UpdateItem`（`ReturnValuesOnConditionCheckFailure: ALL_OLD`）",
      `${describeResponse(stale)}。応答の Item は ${describeReturnedItem(returnedOldItem(stale))}`,
      stale.errorType === CONDITION_FAILED &&
        sameBoss(toBossOrUndefined(returnedOldItem(stale)), afterFirst),
    ),
    judged(
      "バージョンは合っているが、残り HP より大きいダメージの `UpdateItem`",
      describeResponse(oversized),
      oversized.errorType === CONDITION_FAILED,
    ),
    judged(
      "条件不一致のあとで、ボスを一貫した読み取りで読む",
      describeBoss(bossAtEnd),
      sameBoss(bossAtEnd, afterFirst),
    ),
  ];
};

type TransactionProbe = {
  response: AwsJsonResponse;
  bossAfter: BossRecord | undefined;
  itemCountAfter: number;
};

const probeTransaction = async (
  store: DynamoStore,
  location: ItemLocation,
  attack: Attack,
  expected: BossState,
): Promise<TransactionProbe> => {
  const response = await store.send(
    "TransactWriteItems",
    hitTransaction(location, attack, expected),
  );
  const bossAfter = await store.readBoss(location);
  const itemCountAfter = (await store.readRunItems(location)).length;
  return { response, bossAfter, itemCountAfter };
};

const describeProbe = (probe: TransactionProbe): string =>
  `${describeResponse(probe.response)}。直後のボスは ${describeBoss(probe.bossAfter)}`;

const unchangedAfter = (probe: TransactionProbe, state: BossState): boolean =>
  sameBoss(probe.bossAfter, state) && probe.itemCountAfter === BOSS_AND_ONE_RESULT;

export const transactionChecks = async (
  store: DynamoStore,
  location: ItemLocation,
): Promise<Observation[]> => {
  const start = initialBoss(INITIAL_HP);
  const afterFirst = bossAfterHit(start, FIRST_ATTACK);
  await store.putBoss(location, INITIAL_HP);
  const committed = await probeTransaction(store, location, FIRST_ATTACK, start);
  const savedResult = await store.readAttackResult(location, FIRST_ATTACK.attackId);
  const staleBoss = await probeTransaction(store, location, SECOND_ATTACK, start);
  const unsavedResult = await store.readAttackResult(location, SECOND_ATTACK.attackId);
  const resent = await probeTransaction(store, location, FIRST_ATTACK, afterFirst);
  const resentStale = await probeTransaction(store, location, FIRST_ATTACK, start);
  const rereadResult = await store.readAttackResult(location, FIRST_ATTACK.attackId);
  return [
    judged(
      "ボスの条件付き `Update` と、攻撃結果の `attribute_not_exists` 付き `Put` を 1 回の `TransactWriteItems` で送る",
      `${describeProbe(committed)}、攻撃結果は ${describeStoredResult(savedResult)}`,
      committed.response.errorType === undefined && unchangedAfter(committed, afterFirst),
    ),
    judged(
      "別の攻撃ID を、古いバージョンを条件にして送る（ボス側の条件だけが外れる）",
      `${describeProbe(staleBoss)}。この攻撃の結果は ${describeStoredResult(unsavedResult)}。理由のボス側の Item は ${describeReturnedItem(cancellationItem(staleBoss.response, BOSS_REASON_INDEX))}`,
      describeResponse(staleBoss.response) === BOSS_CONDITION_FAILED &&
        unsavedResult === undefined &&
        unchangedAfter(staleBoss, afterFirst),
    ),
    judged(
      "確定済みの攻撃ID を、最新のバージョンを条件にして再送する（攻撃結果側の条件だけが外れる）",
      `${describeProbe(resent)}。理由の攻撃結果側の Item は ${describeStoredResult(cancellationItem(resent.response, ATTACK_REASON_INDEX))}`,
      describeResponse(resent.response) === ATTACK_CONDITION_FAILED &&
        unchangedAfter(resent, afterFirst),
    ),
    judged(
      "確定済みの攻撃ID を、古いバージョンのまま再送する（両方の条件が外れる）",
      describeProbe(resentStale),
      describeResponse(resentStale.response) === BOTH_CONDITIONS_FAILED &&
        unchangedAfter(resentStale, afterFirst),
    ),
    judged(
      "再送のあとで、保存済みの攻撃結果を `GetItem`（`ConsistentRead`）で読み直す",
      describeStoredResult(rereadResult),
      describeStoredResult(rereadResult) === describeStoredResult(savedResult) &&
        attackResultItemSchema.safeParse(rereadResult).success,
    ),
    judged(
      "runId を条件に `Query`（`ConsistentRead`）でボスと攻撃結果をまとめて読む",
      `${resentStale.itemCountAfter} 項目（ボスと、確定した攻撃の結果）`,
      resentStale.itemCountAfter === BOSS_AND_ONE_RESULT,
    ),
  ];
};
