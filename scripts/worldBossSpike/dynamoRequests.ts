const BOSS_ITEM_ID = "BOSS";
const ATTACK_ITEM_ID_PREFIX = "ATTACK#";
const INITIAL_VERSION = 0;
const VERSION_STEP = 1;
const DEFEATED_HP = 0;
const RETURN_OLD_ITEM = "ALL_OLD";

export const OUTCOME_HIT = "hit";
export const OUTCOME_AFTER_DEFEAT = "afterDefeat";

export type ItemLocation = { tableName: string; runId: string };
export type BossState = { hp: number; version: number };
export type Attack = { attackId: string; playerId: string; damage: number };

const text = (value: string) => ({ S: value });
const numeric = (value: number) => ({ N: String(value) });

export const tableDefinition = (tableName: string) => ({
  TableName: tableName,
  AttributeDefinitions: [
    { AttributeName: "runId", AttributeType: "S" },
    { AttributeName: "itemId", AttributeType: "S" },
  ],
  KeySchema: [
    { AttributeName: "runId", KeyType: "HASH" },
    { AttributeName: "itemId", KeyType: "RANGE" },
  ],
  BillingMode: "PAY_PER_REQUEST",
});

export const bossKey = (runId: string) => ({ runId: text(runId), itemId: text(BOSS_ITEM_ID) });

export const attackKey = (runId: string, attackId: string) => ({
  runId: text(runId),
  itemId: text(`${ATTACK_ITEM_ID_PREFIX}${attackId}`),
});

export const initialBoss = (initialHp: number): BossState => ({
  hp: initialHp,
  version: INITIAL_VERSION,
});

export const initialBossPut = (location: ItemLocation, initialHp: number) => ({
  TableName: location.tableName,
  Item: { ...bossKey(location.runId), hp: numeric(initialHp), version: numeric(INITIAL_VERSION) },
});

export const consistentGet = (location: ItemLocation, key: Record<string, { S: string }>) => ({
  TableName: location.tableName,
  Key: key,
  ConsistentRead: true,
});

export const consistentRunQuery = (location: ItemLocation) => ({
  TableName: location.tableName,
  KeyConditionExpression: "runId = :runId",
  ExpressionAttributeValues: { ":runId": text(location.runId) },
  ConsistentRead: true,
});

export const bossAfterHit = (expected: BossState, attack: Attack): BossState => ({
  hp: expected.hp - attack.damage,
  version: expected.version + VERSION_STEP,
});

const isFinishingBlow = (expected: BossState, attack: Attack): boolean =>
  bossAfterHit(expected, attack).hp === DEFEATED_HP;

const winnerAssignments = ["finishingAttackId = :attackId", "winnerPlayerId = :playerId"];

const winnerValues = (attack: Attack) => ({
  ":attackId": text(attack.attackId),
  ":playerId": text(attack.playerId),
});

export const damageUpdate = (location: ItemLocation, attack: Attack, expected: BossState) => {
  const finishing = isFinishingBlow(expected, attack);
  const assignments = [
    "hp = hp - :damage",
    "version = version + :versionStep",
    ...(finishing ? winnerAssignments : []),
  ];
  return {
    TableName: location.tableName,
    Key: bossKey(location.runId),
    UpdateExpression: `SET ${assignments.join(", ")}`,
    ConditionExpression: "version = :expectedVersion AND hp >= :damage",
    ExpressionAttributeValues: {
      ":damage": numeric(attack.damage),
      ":versionStep": numeric(VERSION_STEP),
      ":expectedVersion": numeric(expected.version),
      ...(finishing ? winnerValues(attack) : {}),
    },
    ReturnValuesOnConditionCheckFailure: RETURN_OLD_ITEM,
  };
};

const attackResultPut = (
  location: ItemLocation,
  attack: Attack,
  outcome: string,
  bossAfter: BossState,
) => ({
  TableName: location.tableName,
  Item: {
    ...attackKey(location.runId, attack.attackId),
    playerId: text(attack.playerId),
    outcome: text(outcome),
    hpAfter: numeric(bossAfter.hp),
    versionAfter: numeric(bossAfter.version),
  },
  ConditionExpression: "attribute_not_exists(itemId)",
  ReturnValuesOnConditionCheckFailure: RETURN_OLD_ITEM,
});

export const BOSS_REASON_INDEX = 0;
export const ATTACK_REASON_INDEX = 1;

export const hitTransaction = (location: ItemLocation, attack: Attack, expected: BossState) => {
  const bossWrite = { Update: damageUpdate(location, attack, expected) };
  const resultWrite = {
    Put: attackResultPut(location, attack, OUTCOME_HIT, bossAfterHit(expected, attack)),
  };
  const TransactItems: [typeof bossWrite, typeof resultWrite] = [bossWrite, resultWrite];
  return { TransactItems };
};

const unchangedBossCheck = (location: ItemLocation, observed: BossState) => ({
  TableName: location.tableName,
  Key: bossKey(location.runId),
  ConditionExpression: "version = :expectedVersion",
  ExpressionAttributeValues: { ":expectedVersion": numeric(observed.version) },
  ReturnValuesOnConditionCheckFailure: RETURN_OLD_ITEM,
});

export const afterDefeatTransaction = (
  location: ItemLocation,
  attack: Attack,
  observed: BossState,
) => {
  const bossCheck = { ConditionCheck: unchangedBossCheck(location, observed) };
  const resultWrite = { Put: attackResultPut(location, attack, OUTCOME_AFTER_DEFEAT, observed) };
  const TransactItems: [typeof bossCheck, typeof resultWrite] = [bossCheck, resultWrite];
  return { TransactItems };
};
