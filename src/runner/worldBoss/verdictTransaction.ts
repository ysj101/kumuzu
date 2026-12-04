import type {
  CancellationReason,
  ConditionCheck,
  Put,
  TransactWriteItemsCommandInput,
  Update,
} from "@aws-sdk/client-dynamodb";
import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { AttackVerdict, HitVerdict } from "../../domain/worldBoss/attackJudgement.ts";
import type { AttackResult } from "../../domain/worldBoss/bossState.ts";
import { toAttributeItem, type AttributeItem } from "./attributeValues.ts";
import {
  ITEM_ID_ATTRIBUTE,
  attackResultItem,
  bossAttributesOf,
  bossItemKey,
} from "./storedItems.ts";

export const BOSS_REASON_INDEX = 0;
export const ATTACK_RESULT_REASON_INDEX = 1;

export const ITEM_IS_NEW = `attribute_not_exists(${ITEM_ID_ATTRIBUTE})`;
const BOSS_IS_AS_JUDGED = "#stateVersion = :judgedStateVersion";
const STATE_VERSION_NAME = { "#stateVersion": "stateVersion" };
const RETURN_STORED_ITEM = "ALL_OLD";
const CONDITION_FAILED = "ConditionalCheckFailed";
const TRANSACTION_CONFLICT = "TransactionConflict";

const judgedVersionValue = (verdict: AttackVerdict): AttributeItem => ({
  ":judgedStateVersion": { N: String(verdict.judgedStateVersion) },
});

const prefixed = (prefix: string, item: AttributeItem): AttributeItem =>
  Object.fromEntries(Object.entries(item).map(([name, value]) => [`${prefix}${name}`, value]));

const bossUpdate = (tableName: string, runId: RunId, verdict: HitVerdict): Update => {
  const attributes = toAttributeItem(bossAttributesOf(verdict.bossAfterHit));
  const names = Object.keys(attributes);
  return {
    TableName: tableName,
    Key: toAttributeItem(bossItemKey(runId)),
    UpdateExpression: `SET ${names.map((name) => `#${name} = :${name}`).join(", ")}`,
    ConditionExpression: BOSS_IS_AS_JUDGED,
    ExpressionAttributeNames: Object.fromEntries(names.map((name) => [`#${name}`, name])),
    ExpressionAttributeValues: { ...prefixed(":", attributes), ...judgedVersionValue(verdict) },
    ReturnValuesOnConditionCheckFailure: RETURN_STORED_ITEM,
  };
};

const bossUnchangedCheck = (
  tableName: string,
  runId: RunId,
  verdict: AttackVerdict,
): ConditionCheck => ({
  TableName: tableName,
  Key: toAttributeItem(bossItemKey(runId)),
  ConditionExpression: BOSS_IS_AS_JUDGED,
  ExpressionAttributeNames: STATE_VERSION_NAME,
  ExpressionAttributeValues: judgedVersionValue(verdict),
  ReturnValuesOnConditionCheckFailure: RETURN_STORED_ITEM,
});

const newAttackResultPut = (tableName: string, runId: RunId, result: AttackResult): Put => ({
  TableName: tableName,
  Item: toAttributeItem(attackResultItem(runId, result)),
  ConditionExpression: ITEM_IS_NEW,
  ReturnValuesOnConditionCheckFailure: RETURN_STORED_ITEM,
});

// 並びは BOSS_REASON_INDEX、ATTACK_RESULT_REASON_INDEX の順。取り消しの理由を同じ位置で読む
export const verdictTransaction = (
  tableName: string,
  runId: RunId,
  verdict: AttackVerdict,
): TransactWriteItemsCommandInput => ({
  TransactItems: [
    verdict.outcome === "hitConfirmed"
      ? { Update: bossUpdate(tableName, runId, verdict) }
      : { ConditionCheck: bossUnchangedCheck(tableName, runId, verdict) },
    { Put: newAttackResultPut(tableName, runId, verdict.result) },
  ],
});

export type CancellationReading =
  | { status: "alreadyRecorded"; storedItem: AttributeItem | undefined }
  | { status: "bossChanged" }
  | { status: "unexplained"; codes: string[] };

// 攻撃結果の側の条件が外れていれば、ボスの側がどうであっても再送として読む
export const readCancellation = (reasons: CancellationReason[]): CancellationReading => {
  const attackResultReason = reasons[ATTACK_RESULT_REASON_INDEX];
  if (attackResultReason?.Code === CONDITION_FAILED) {
    return { status: "alreadyRecorded", storedItem: attackResultReason.Item };
  }
  const bossChanged =
    reasons[BOSS_REASON_INDEX]?.Code === CONDITION_FAILED ||
    reasons.some((reason) => reason.Code === TRANSACTION_CONFLICT);
  return bossChanged
    ? { status: "bossChanged" }
    : { status: "unexplained", codes: reasons.map((reason) => String(reason.Code)) };
};
