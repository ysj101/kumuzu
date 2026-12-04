import {
  ITEM_ID_ATTRIBUTE,
  initialBossItem,
  snapshotOfStoredItems,
  type PlainItem,
} from "../src/runner/worldBoss/storedItems.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";

type RunItems = Map<string, PlainItem>;

const inItemIdOrder = (items: RunItems): PlainItem[] =>
  [...items.entries()].sort(([left], [right]) => (left < right ? -1 : 1)).map(([, item]) => item);

// 実機で観察した挙動（docs/world-boss-emulator-verification.md）をなぞる、テスト用のメモリ内実装
export const createMemoryWorldBossStore = (): WorldBossStore => {
  const itemsByRunId = new Map<string, RunItems>();
  const table = { active: false };

  const requireTable = (): void => {
    if (!table.active) {
      throw new Error("ResourceNotFoundException: テーブルがありません");
    }
  };

  return {
    ensureTable: async () => {
      table.active = true;
    },
    initializeBoss: async (runId, initialHp) => {
      requireTable();
      if (itemsByRunId.has(runId)) {
        throw new Error(`実行 ${runId} のボス状態は既にあります`);
      }
      const boss = initialBossItem(runId, initialHp);
      itemsByRunId.set(runId, new Map([[String(boss[ITEM_ID_ATTRIBUTE]), boss]]));
    },
    readConfirmed: async (runId) => {
      requireTable();
      return snapshotOfStoredItems(runId, inItemIdOrder(itemsByRunId.get(runId) ?? new Map()));
    },
    deleteRun: async (runId) => {
      requireTable();
      itemsByRunId.delete(runId);
    },
  };
};
