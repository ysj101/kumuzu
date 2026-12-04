import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import {
  INITIAL_STATE_VERSION,
  type ConfirmedSnapshot,
} from "../src/domain/worldBoss/bossState.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";

const HP_OF_FIRST_RUN = 3;
const HP_OF_SECOND_RUN = 5;

const untouchedBoss = (initialHp: number): ConfirmedSnapshot => ({
  boss: { confirmedHp: initialHp, stateVersion: INITIAL_STATE_VERSION, lastHit: null },
  attackResults: [],
});

// 本物のエミュレーターではテーブルを他の実行と共用するので、実行ごとに違う ID を使う
const uniqueRunId = (): RunId => `contract-${randomUUID()}`;

type ContractBody = (store: WorldBossStore, runIds: () => RunId) => Promise<void>;

// メモリ内実装と本物の実装に同じ検証を通し、偽物が実機の挙動から離れないようにする
export const describeWorldBossStoreContract = (
  implementation: string,
  createStore: () => WorldBossStore,
): void => {
  const contract = (name: string, body: ContractBody): void => {
    test(`${implementation}: ${name}`, async () => {
      const store = createStore();
      const issued: RunId[] = [];
      const runIds = (): RunId => {
        const runId = uniqueRunId();
        issued.push(runId);
        return runId;
      };
      await store.ensureTable();
      try {
        await body(store, runIds);
      } finally {
        await Promise.all(issued.map((runId) => store.deleteRun(runId)));
      }
    });
  };

  contract("テーブルの用意は繰り返せて、既にある実行の状態を変えない", async (store, runIds) => {
    const runId = runIds();
    await store.initializeBoss(runId, HP_OF_FIRST_RUN);

    await store.ensureTable();

    assert.deepEqual(await store.readConfirmed(runId), untouchedBoss(HP_OF_FIRST_RUN));
  });

  contract("初期化した実行は、初期HP・初期バージョン・勝者なしで読める", async (store, runIds) => {
    const runId = runIds();

    await store.initializeBoss(runId, HP_OF_FIRST_RUN);

    assert.deepEqual(await store.readConfirmed(runId), untouchedBoss(HP_OF_FIRST_RUN));
  });

  contract(
    "二つの実行の HP は分かれていて、一方を消してももう一方は残る",
    async (store, runIds) => {
      const first = runIds();
      const second = runIds();
      await store.initializeBoss(first, HP_OF_FIRST_RUN);
      await store.initializeBoss(second, HP_OF_SECOND_RUN);

      assert.deepEqual(await store.readConfirmed(first), untouchedBoss(HP_OF_FIRST_RUN));
      assert.deepEqual(await store.readConfirmed(second), untouchedBoss(HP_OF_SECOND_RUN));

      await store.deleteRun(first);

      assert.equal(await store.readConfirmed(first), undefined);
      assert.deepEqual(await store.readConfirmed(second), untouchedBoss(HP_OF_SECOND_RUN));
    },
  );

  contract("初期化していない実行の状態は無い", async (store, runIds) => {
    assert.equal(await store.readConfirmed(runIds()), undefined);
  });

  contract("同じ実行ID の初期化は失敗し、既にある状態を変えない", async (store, runIds) => {
    const runId = runIds();
    await store.initializeBoss(runId, HP_OF_FIRST_RUN);

    await assert.rejects(store.initializeBoss(runId, HP_OF_SECOND_RUN), /既にあります/);

    assert.deepEqual(await store.readConfirmed(runId), untouchedBoss(HP_OF_FIRST_RUN));
  });

  contract("後始末は繰り返せて、消した実行ID はもう一度初期化できる", async (store, runIds) => {
    const runId = runIds();
    await store.initializeBoss(runId, HP_OF_FIRST_RUN);

    await store.deleteRun(runId);
    await store.deleteRun(runId);
    await store.deleteRun(runIds());
    await store.initializeBoss(runId, HP_OF_SECOND_RUN);

    assert.deepEqual(await store.readConfirmed(runId), untouchedBoss(HP_OF_SECOND_RUN));
  });
};
