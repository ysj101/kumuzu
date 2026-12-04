import { z } from "zod";
import {
  attackIdSchema,
  runIdSchema,
  type AttackId,
  type RunId,
} from "../../domain/worldBoss/attack.ts";
import {
  INITIAL_STATE_VERSION,
  attackResultSchema,
  bossStateSchema,
  confirmedSnapshotSchema,
  hpSchema,
  stateVersionSchema,
  type AttackResult,
  type BossState,
  type ConfirmedSnapshot,
  type LastHit,
} from "../../domain/worldBoss/bossState.ts";
import { inConfirmationOrder } from "../../domain/worldBoss/confirmationOrder.ts";
import { playerIdSchema } from "../../domain/worldBoss/player.ts";

export const RUN_ID_ATTRIBUTE = "runId";
export const ITEM_ID_ATTRIBUTE = "itemId";
export const BOSS_ITEM_ID = "BOSS";
const ATTACK_ITEM_ID_PREFIX = "ATTACK#";

export type PlainValue = string | number | boolean;
// 保存先の 1 項目。キー（runId と itemId）と、契約と同じ名前の属性を平らに持つ
export type PlainItem = Record<string, PlainValue>;

export const attackItemIdOf = (attackId: AttackId): string => `${ATTACK_ITEM_ID_PREFIX}${attackId}`;

const storedKeySchema = z.object({ runId: runIdSchema, itemId: z.string().min(1) });

// 勝者と決定打は討伐のときに加わる。討伐前の項目には無い
const storedBossSchema = storedKeySchema.extend({
  itemId: z.literal(BOSS_ITEM_ID),
  confirmedHp: hpSchema,
  stateVersion: stateVersionSchema,
  winnerPlayerId: playerIdSchema.optional(),
  decisiveAttackId: attackIdSchema.optional(),
});
type StoredBoss = z.infer<typeof storedBossSchema>;

export const bossItemKey = (runId: RunId): PlainItem => ({
  [RUN_ID_ATTRIBUTE]: runId,
  [ITEM_ID_ATTRIBUTE]: BOSS_ITEM_ID,
});

export const attackResultItemKey = (runId: RunId, attackId: AttackId): PlainItem => ({
  [RUN_ID_ATTRIBUTE]: runId,
  [ITEM_ID_ATTRIBUTE]: attackItemIdOf(attackId),
});

export const initialBossItem = (runId: RunId, initialHp: number): PlainItem => ({
  ...bossItemKey(runId),
  confirmedHp: initialHp,
  stateVersion: INITIAL_STATE_VERSION,
});

const parsedOrThrow = <Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  subject: string,
): z.infer<Schema> => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`${subject}を読めません: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
};

const lastHitOf = (boss: StoredBoss): LastHit | null => {
  const { winnerPlayerId, decisiveAttackId } = boss;
  if (winnerPlayerId !== undefined && decisiveAttackId !== undefined) {
    return { winnerPlayerId, decisiveAttackId };
  }
  if (winnerPlayerId === undefined && decisiveAttackId === undefined) {
    return null;
  }
  throw new Error(`実行 ${boss.runId} のボス項目は、勝者と決定打の片方しか持っていません`);
};

export const bossOfStoredItem = (runId: RunId, item: unknown): BossState => {
  const stored = parsedOrThrow(storedBossSchema, item, `実行 ${runId} のボス項目`);
  const boss = {
    confirmedHp: stored.confirmedHp,
    stateVersion: stored.stateVersion,
    lastHit: lastHitOf(stored),
  };
  return parsedOrThrow(bossStateSchema, boss, `実行 ${runId} のボス状態`);
};

// 命中のあとのボスの属性。勝者と決定打は討伐の命中のときだけ加わる
export const bossAttributesOf = ({ confirmedHp, stateVersion, lastHit }: BossState): PlainItem => ({
  confirmedHp,
  stateVersion,
  ...(lastHit === null ? {} : lastHit),
});

export const attackResultItem = (runId: RunId, result: AttackResult): PlainItem => ({
  ...attackResultItemKey(runId, result.attackId),
  ...result,
});

export const attackResultOfStoredItem = (runId: RunId, item: unknown): AttackResult =>
  parsedOrThrow(attackResultSchema, item, `実行 ${runId} の攻撃結果`);

// items は一つの実行の項目すべて。攻撃結果は確定順に並べる。ボスの項目が無ければ、その実行の状態は保存先に無い
export const snapshotOfStoredItems = (
  runId: RunId,
  items: unknown[],
): ConfirmedSnapshot | undefined => {
  const keyed = items.map((item) => ({
    item,
    itemId: parsedOrThrow(storedKeySchema, item, `実行 ${runId} の項目のキー`).itemId,
  }));
  const bossItem = keyed.find(({ itemId }) => itemId === BOSS_ITEM_ID);
  if (bossItem === undefined) {
    return undefined;
  }
  const candidate = {
    boss: bossOfStoredItem(runId, bossItem.item),
    attackResults: keyed
      .filter(({ itemId }) => itemId.startsWith(ATTACK_ITEM_ID_PREFIX))
      .map(({ item }) => item),
  };
  const snapshot = parsedOrThrow(confirmedSnapshotSchema, candidate, `実行 ${runId} の確定状態`);
  return { ...snapshot, attackResults: inConfirmationOrder(snapshot.attackResults) };
};
