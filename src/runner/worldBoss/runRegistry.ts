import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";

export type WorldBossRunRegistry = {
  add: (run: WorldBossRun) => void;
  find: (runId: RunId) => WorldBossRun | undefined;
  markEnded: (runId: RunId, endedAt: string) => WorldBossRun;
  list: () => WorldBossRun[];
};

// 実行の一覧は実行部のメモリにだけ持つ。実行部を再起動すると消える
export const createWorldBossRunRegistry = (): WorldBossRunRegistry => {
  const runsById = new Map<RunId, WorldBossRun>();
  return {
    add: (run) => {
      if (runsById.has(run.runId)) {
        throw new Error(`実行 ${run.runId} は既に一覧にあります`);
      }
      runsById.set(run.runId, run);
    },
    find: (runId) => runsById.get(runId),
    markEnded: (runId, endedAt) => {
      const run = runsById.get(runId);
      if (run === undefined) {
        throw new Error(`実行 ${runId} は一覧にありません`);
      }
      const ended = { ...run, endedAt };
      runsById.set(runId, ended);
      return ended;
    },
    list: () => [...runsById.values()],
  };
};
