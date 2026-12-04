import type { AttackVerdict } from "../src/domain/worldBoss/attackJudgement.ts";
import {
  BOSS_ITEM_ID,
  ITEM_ID_ATTRIBUTE,
  attackItemIdOf,
  attackResultItem,
  attackResultOfStoredItem,
  bossAttributesOf,
  bossOfStoredItem,
  initialBossItem,
  snapshotOfStoredItems,
  type PlainItem,
} from "../src/runner/worldBoss/storedItems.ts";
import type { VerdictCommit, WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";

type RunItems = Map<string, PlainItem>;

const inItemIdOrder = (items: RunItems): PlainItem[] =>
  [...items.entries()].sort(([left], [right]) => (left < right ? -1 : 1)).map(([, item]) => item);

// 途中に await を挟まないので、条件の確認と書き込みは一つのトランザクションとして働く
const commitToItems = (items: RunItems, runId: string, verdict: AttackVerdict): VerdictCommit => {
  const resultItemId = attackItemIdOf(verdict.result.attackId);
  const recorded = items.get(resultItemId);
  if (recorded !== undefined) {
    return { status: "alreadyRecorded", result: attackResultOfStoredItem(runId, recorded) };
  }
  const boss = items.get(BOSS_ITEM_ID);
  if (boss === undefined || boss.stateVersion !== verdict.judgedStateVersion) {
    return { status: "bossChanged" };
  }
  if (verdict.outcome === "hitConfirmed") {
    items.set(BOSS_ITEM_ID, { ...boss, ...bossAttributesOf(verdict.bossAfterHit) });
  }
  items.set(resultItemId, attackResultItem(runId, verdict.result));
  return { status: "committed" };
};

// 実機で観察した挙動（docs/world-boss-emulator-verification.md）をなぞる、テスト用のメモリ内実装
export const createMemoryWorldBossStore = (): WorldBossStore => {
  const itemsByRunId = new Map<string, RunItems>();
  const table = { active: false };

  const requireTable = (): void => {
    if (!table.active) {
      throw new Error("ResourceNotFoundException: テーブルがありません");
    }
  };

  const itemsOf = (runId: string): RunItems => {
    requireTable();
    return itemsByRunId.get(runId) ?? new Map();
  };

  return {
    ensureTable: async () => {
      table.active = true;
    },
    initializeBoss: async (runId, initialHp) => {
      if (itemsOf(runId).size > 0) {
        throw new Error(`実行 ${runId} のボス状態は既にあります`);
      }
      const boss = initialBossItem(runId, initialHp);
      itemsByRunId.set(runId, new Map([[String(boss[ITEM_ID_ATTRIBUTE]), boss]]));
    },
    readConfirmed: async (runId) => snapshotOfStoredItems(runId, inItemIdOrder(itemsOf(runId))),
    readBoss: async (runId) => {
      const boss = itemsOf(runId).get(BOSS_ITEM_ID);
      return boss === undefined ? undefined : bossOfStoredItem(runId, boss);
    },
    readAttackResult: async (runId, attackId) => {
      const recorded = itemsOf(runId).get(attackItemIdOf(attackId));
      return recorded === undefined ? undefined : attackResultOfStoredItem(runId, recorded);
    },
    commitVerdict: async (runId, verdict) => commitToItems(itemsOf(runId), runId, verdict),
    deleteRun: async (runId) => {
      requireTable();
      itemsByRunId.delete(runId);
    },
  };
};
