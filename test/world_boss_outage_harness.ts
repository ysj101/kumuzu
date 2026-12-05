import type { EmulatorHealth } from "../src/emulator/health.ts";
import {
  createAsyncPath,
  repeatingCycles,
  type AsyncPathGateway,
} from "../src/runner/worldBoss/asyncPath.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import { UNREACHABLE_GATEWAY } from "./unreachable_gateway.ts";
import {
  UNREACHABLE_REASON,
  UNREACHABLE_WORLD_BOSS_STORE,
} from "./unreachable_world_boss_store.ts";
import { neverResuming, worldBossDependencies } from "./world_boss_run_harness.ts";

export type SimulatedEmulator = {
  store: WorldBossStore;
  gateway: AsyncPathGateway;
  health: EmulatorHealth;
};

// 起動した直後のエミュレーター。テーブルもキューも無い
export const freshEmulator = (): SimulatedEmulator => ({
  store: createMemoryWorldBossStore(),
  gateway: createMemoryGateway(),
  health: { reachable: true },
});

export const STOPPED_EMULATOR: SimulatedEmulator = {
  store: UNREACHABLE_WORLD_BOSS_STORE,
  gateway: UNREACHABLE_GATEWAY,
  health: { reachable: false, reason: UNREACHABLE_REASON },
};

const storeFollowing = (current: () => WorldBossStore): WorldBossStore => ({
  ensureTable: () => current().ensureTable(),
  initializeBoss: (runId, initialHp) => current().initializeBoss(runId, initialHp),
  readConfirmed: (runId) => current().readConfirmed(runId),
  readBoss: (runId) => current().readBoss(runId),
  readAttackResult: (runId, attackId) => current().readAttackResult(runId, attackId),
  commitVerdict: (runId, verdict) => current().commitVerdict(runId, verdict),
  deleteRun: (runId) => current().deleteRun(runId),
});

const gatewayFollowing = (current: () => AsyncPathGateway): AsyncPathGateway => ({
  ensureQueue: (queueName, options) => current().ensureQueue(queueName, options),
  sendMessage: (queueUrl, body) => current().sendMessage(queueUrl, body),
  receive: (queueUrl, options) => current().receive(queueUrl, options),
  deleteMessage: (queueUrl, receiptHandle) => current().deleteMessage(queueUrl, receiptHandle),
  deleteQueue: (queueUrl) => current().deleteQueue(queueUrl),
});

export type SwitchableEmulator = {
  dependencies: WorldBossDependencies;
  switchTo: (emulator: SimulatedEmulator) => void;
};

// 実行部はそのままで、相手のエミュレーターだけを差し替えられる依存一式。
// 止めるときは STOPPED_EMULATOR、起動し直すときは freshEmulator() に差し替える
export const dependenciesOnSwitchableEmulator = (
  overrides: Partial<WorldBossDependencies> = {},
): SwitchableEmulator => {
  const plugged = { emulator: freshEmulator() };
  const gateway = gatewayFollowing(() => plugged.emulator.gateway);
  const dependencies = worldBossDependencies({
    checkEmulatorHealth: async () => plugged.emulator.health,
    store: storeFollowing(() => plugged.emulator.store),
    asyncPath: createAsyncPath(gateway, { repeat: repeatingCycles(neverResuming) }),
    ...overrides,
  });
  return {
    dependencies,
    switchTo: (emulator) => {
      plugged.emulator = emulator;
    },
  };
};
