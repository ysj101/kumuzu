import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import {
  judgeAttack,
  type AttackVerdict,
  type JudgedAttack,
} from "../src/domain/worldBoss/attackJudgement.ts";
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

const attackOf = (attackId: string, playerId: JudgedAttack["playerId"]): JudgedAttack => ({
  attackId,
  playerId,
  damage: 1,
});

// 攻撃ID の順と確定順が食い違うように名前を付けている
const FIRST_ATTACK = attackOf("z-first", "aoi");
const SECOND_ATTACK = attackOf("m-second", "ren");
const THIRD_ATTACK = attackOf("a-third", "aoi");

const judgedNow = async (
  store: WorldBossStore,
  runId: RunId,
  attack: JudgedAttack,
): Promise<AttackVerdict> => {
  const boss = await store.readBoss(runId);
  assert.ok(boss, "ボスが保存先にありません");
  const judgement = judgeAttack(boss, attack);
  if (judgement.outcome === "decisiveAlreadyConfirmed") {
    throw new Error(`確定させる判定になりませんでした: ${attack.attackId}`);
  }
  return judgement;
};

const commitNow = async (
  store: WorldBossStore,
  runId: RunId,
  attack: JudgedAttack,
): Promise<AttackVerdict> => {
  const verdict = await judgedNow(store, runId, attack);
  assert.deepEqual(await store.commitVerdict(runId, verdict), { status: "committed" });
  return verdict;
};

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

  contract("初期化していない実行のボスと攻撃結果は無い", async (store, runIds) => {
    const runId = runIds();

    assert.equal(await store.readBoss(runId), undefined);
    assert.equal(await store.readAttackResult(runId, FIRST_ATTACK.attackId), undefined);
  });

  contract(
    "命中の確定は、ボスの HP とバージョン、攻撃結果をまとめて保存する",
    async (store, runIds) => {
      const runId = runIds();
      await store.initializeBoss(runId, HP_OF_FIRST_RUN);

      const verdict = await commitNow(store, runId, FIRST_ATTACK);

      const expectedBoss = { confirmedHp: 2, stateVersion: 1, lastHit: null };
      assert.deepEqual(await store.readBoss(runId), expectedBoss);
      assert.deepEqual(await store.readAttackResult(runId, FIRST_ATTACK.attackId), verdict.result);
      assert.deepEqual(await store.readConfirmed(runId), {
        boss: expectedBoss,
        attackResults: [verdict.result],
      });
    },
  );

  contract("HP を 0 にする命中の確定は、勝者と決定打も同時に保存する", async (store, runIds) => {
    const runId = runIds();
    await store.initializeBoss(runId, 1);

    const verdict = await commitNow(store, runId, SECOND_ATTACK);

    assert.equal(verdict.result.outcome, "hitConfirmed");
    assert.deepEqual(await store.readConfirmed(runId), {
      boss: {
        confirmedHp: 0,
        stateVersion: 1,
        lastHit: { winnerPlayerId: "ren", decisiveAttackId: SECOND_ATTACK.attackId },
      },
      attackResults: [verdict.result],
    });
  });

  contract("古い版で判定した別の攻撃は競合として確定せず、何も変えない", async (store, runIds) => {
    const runId = runIds();
    await store.initializeBoss(runId, HP_OF_FIRST_RUN);
    const stale = await judgedNow(store, runId, SECOND_ATTACK);
    await commitNow(store, runId, FIRST_ATTACK);
    const before = await store.readConfirmed(runId);

    assert.deepEqual(await store.commitVerdict(runId, stale), { status: "bossChanged" });

    assert.deepEqual(await store.readConfirmed(runId), before);
    assert.equal(await store.readAttackResult(runId, SECOND_ATTACK.attackId), undefined);
  });

  contract(
    "確定済みの攻撃ID の再送は、最新の版でも古い版でも、保存済みの結果を返して何も変えない",
    async (store, runIds) => {
      const runId = runIds();
      await store.initializeBoss(runId, HP_OF_FIRST_RUN);
      const first = await commitNow(store, runId, FIRST_ATTACK);
      const resendOnLatest = await judgedNow(store, runId, FIRST_ATTACK);
      await commitNow(store, runId, SECOND_ATTACK);
      const before = await store.readConfirmed(runId);
      const recorded = { status: "alreadyRecorded", result: first.result };

      assert.notDeepEqual(resendOnLatest.result, first.result);
      assert.deepEqual(await store.commitVerdict(runId, first), recorded);
      assert.deepEqual(await store.commitVerdict(runId, resendOnLatest), recorded);
      assert.deepEqual(
        await store.commitVerdict(runId, await judgedNow(store, runId, FIRST_ATTACK)),
        recorded,
      );

      assert.deepEqual(await store.readConfirmed(runId), before);
    },
  );

  contract(
    "討伐後の攻撃は不成立として保存され、ボスの HP・バージョン・勝者を変えない",
    async (store, runIds) => {
      const runId = runIds();
      await store.initializeBoss(runId, 1);
      const decisive = await commitNow(store, runId, FIRST_ATTACK);
      const defeatedBoss = await store.readBoss(runId);

      const rejection = await commitNow(store, runId, SECOND_ATTACK);

      assert.equal(rejection.outcome, "rejectedAfterDefeat");
      assert.deepEqual(await store.readBoss(runId), defeatedBoss);
      assert.deepEqual(await store.readConfirmed(runId), {
        boss: defeatedBoss,
        attackResults: [decisive.result, rejection.result],
      });
      assert.deepEqual(await store.commitVerdict(runId, rejection), {
        status: "alreadyRecorded",
        result: rejection.result,
      });
    },
  );

  contract(
    "不成立の確定も、判定した版とボスの版が違えば競合になり、結果を保存しない",
    async (store, runIds) => {
      const runId = runIds();
      await store.initializeBoss(runId, 1);
      await commitNow(store, runId, FIRST_ATTACK);
      const rejection = await judgedNow(store, runId, SECOND_ATTACK);
      const judgedOnOtherVersion = { ...rejection, judgedStateVersion: INITIAL_STATE_VERSION };

      assert.deepEqual(await store.commitVerdict(runId, judgedOnOtherVersion), {
        status: "bossChanged",
      });

      assert.equal(await store.readAttackResult(runId, SECOND_ATTACK.attackId), undefined);
    },
  );

  contract("攻撃結果は、攻撃ID の順ではなく確定順で読める", async (store, runIds) => {
    const runId = runIds();
    await store.initializeBoss(runId, 2);

    const first = await commitNow(store, runId, FIRST_ATTACK);
    const second = await commitNow(store, runId, SECOND_ATTACK);
    const third = await commitNow(store, runId, THIRD_ATTACK);

    assert.deepEqual((await store.readConfirmed(runId))?.attackResults, [
      first.result,
      second.result,
      third.result,
    ]);
  });

  contract("ボスの無い実行への確定は競合として返り、結果を保存しない", async (store, runIds) => {
    const initialized = runIds();
    const missing = runIds();
    await store.initializeBoss(initialized, HP_OF_FIRST_RUN);
    const verdict = await judgedNow(store, initialized, FIRST_ATTACK);

    assert.deepEqual(await store.commitVerdict(missing, verdict), { status: "bossChanged" });

    assert.equal(await store.readAttackResult(missing, FIRST_ATTACK.attackId), undefined);
    assert.equal(await store.readConfirmed(missing), undefined);
  });

  contract(
    "同じ攻撃ID でも実行が違えば別の攻撃で、後始末は攻撃結果も消す",
    async (store, runIds) => {
      const first = runIds();
      const second = runIds();
      await store.initializeBoss(first, HP_OF_FIRST_RUN);
      await store.initializeBoss(second, HP_OF_SECOND_RUN);

      await commitNow(store, first, FIRST_ATTACK);
      await commitNow(store, second, FIRST_ATTACK);
      await store.deleteRun(first);

      assert.equal(await store.readAttackResult(first, FIRST_ATTACK.attackId), undefined);
      assert.equal(await store.readBoss(first), undefined);
      assert.equal((await store.readBoss(second))?.confirmedHp, HP_OF_SECOND_RUN - 1);
      assert.equal((await store.readConfirmed(second))?.attackResults.length, 1);
    },
  );
};
