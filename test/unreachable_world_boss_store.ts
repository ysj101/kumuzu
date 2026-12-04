import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";

export const UNREACHABLE_REASON = "起動していません";

const unreachable = async (): Promise<never> => {
  throw new EmulatorUnreachableError(UNREACHABLE_REASON);
};

export const UNREACHABLE_WORLD_BOSS_STORE: WorldBossStore = {
  ensureTable: unreachable,
  initializeBoss: unreachable,
  readConfirmed: unreachable,
  readBoss: unreachable,
  readAttackResult: unreachable,
  commitVerdict: unreachable,
  deleteRun: unreachable,
};
