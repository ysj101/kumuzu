import assert from "node:assert/strict";
import { test } from "node:test";
import type { Attack } from "../src/domain/worldBoss/attack.ts";
import { VERDICT_ATTEMPT_LIMIT, confirmAttack } from "../src/runner/worldBoss/confirmAttack.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID } from "./world_boss_fixtures.ts";

const RUN_ID = "run-1";
const AOI_ATTACK: Attack = { runId: RUN_ID, attackId: AOI_ATTACK_ID, playerId: "aoi", damage: 1 };
const REN_ATTACK: Attack = { runId: RUN_ID, attackId: REN_ATTACK_ID, playerId: "ren", damage: 1 };

const storeWithBoss = async (initialHp: number): Promise<WorldBossStore> => {
  const store = createMemoryWorldBossStore();
  await store.ensureTable();
  await store.initializeBoss(RUN_ID, initialHp);
  return store;
};

type Counter = { count: number };

// ボスを読んだ直後に割り込みを走らせて、読取と確定のあいだの競合を決まった形で起こす
const interruptingAfterBossRead = (
  store: WorldBossStore,
  interruptions: (() => Promise<unknown>)[],
  reads: Counter = { count: 0 },
): WorldBossStore => ({
  ...store,
  readBoss: async (runId) => {
    const boss = await store.readBoss(runId);
    const interruption = interruptions[reads.count];
    reads.count += 1;
    await interruption?.();
    return boss;
  },
});

test("攻撃を確定すると、HP が減った結果が返り、保存先から同じ結果を読める", async () => {
  const store = await storeWithBoss(3);

  const confirmed = await confirmAttack(store, AOI_ATTACK);

  assert.equal(confirmed.newlyConfirmed, true);
  assert.deepEqual(await store.readConfirmed(RUN_ID), {
    boss: { confirmedHp: 2, stateVersion: 1, lastHit: null },
    attackResults: [confirmed.result],
  });
});

test("HP1 への攻撃は決定打になり、後続の攻撃は不成立で、勝者を上書きしない", async () => {
  const store = await storeWithBoss(1);

  const ren = await confirmAttack(store, REN_ATTACK);
  const aoi = await confirmAttack(store, AOI_ATTACK);

  assert.equal(ren.result.outcome, "hitConfirmed");
  assert.deepEqual(aoi, {
    newlyConfirmed: true,
    result: {
      attackId: AOI_ATTACK_ID,
      playerId: "aoi",
      damage: 1,
      outcome: "rejectedAfterDefeat",
      confirmedHp: 0,
      stateVersion: 1,
      decisiveAttackId: REN_ATTACK_ID,
    },
  });
  assert.deepEqual((await store.readBoss(RUN_ID))?.lastHit, {
    winnerPlayerId: "ren",
    decisiveAttackId: REN_ATTACK_ID,
  });
});

test("読取と確定のあいだに別の攻撃が確定したら、読み直して判定し直す", async () => {
  const store = await storeWithBoss(1);
  const reads = { count: 0 };
  const racing = interruptingAfterBossRead(store, [() => confirmAttack(store, REN_ATTACK)], reads);

  const aoi = await confirmAttack(racing, AOI_ATTACK);

  assert.equal(reads.count, 2);
  assert.equal(aoi.result.outcome, "rejectedAfterDefeat");
  assert.equal(aoi.newlyConfirmed, true);
  const confirmed = await store.readConfirmed(RUN_ID);
  assert.deepEqual(confirmed?.boss, {
    confirmedHp: 0,
    stateVersion: 1,
    lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
  });
  assert.deepEqual(
    confirmed?.attackResults.map((result) => result.attackId),
    [REN_ATTACK_ID, AOI_ATTACK_ID],
  );
});

test("HP が残っている競合では、読み直した HP から減らす", async () => {
  const store = await storeWithBoss(3);
  const racing = interruptingAfterBossRead(store, [() => confirmAttack(store, REN_ATTACK)]);

  const aoi = await confirmAttack(racing, AOI_ATTACK);

  assert.deepEqual(aoi.result, {
    attackId: AOI_ATTACK_ID,
    playerId: "aoi",
    damage: 1,
    outcome: "hitConfirmed",
    confirmedHp: 1,
    stateVersion: 2,
    decisive: false,
  });
});

test("HP1 に二つの攻撃を同時に確定させても、命中は 1 件で、もう一方は不成立になる", async () => {
  const store = await storeWithBoss(1);

  const both = await Promise.all([
    confirmAttack(store, AOI_ATTACK),
    confirmAttack(store, REN_ATTACK),
  ]);

  assert.deepEqual(both.map(({ result }) => result.outcome).toSorted(), [
    "hitConfirmed",
    "rejectedAfterDefeat",
  ]);
  assert.deepEqual(await store.readBoss(RUN_ID), {
    confirmedHp: 0,
    stateVersion: 1,
    lastHit: { winnerPlayerId: "aoi", decisiveAttackId: AOI_ATTACK_ID },
  });
});

test("確定済みの命中を同じ攻撃ID で再送すると、保存済みの結果が返り、HP は減らない", async () => {
  const store = await storeWithBoss(3);
  const first = await confirmAttack(store, AOI_ATTACK);
  await confirmAttack(store, REN_ATTACK);
  const before = await store.readConfirmed(RUN_ID);

  const resent = await confirmAttack(store, AOI_ATTACK);

  assert.deepEqual(resent, { result: first.result, newlyConfirmed: false });
  assert.deepEqual(await store.readConfirmed(RUN_ID), before);
});

test("決定打と不成立の再送も、保存済みの結果が返り、確定状態を変えない", async () => {
  const store = await storeWithBoss(1);
  const decisive = await confirmAttack(store, AOI_ATTACK);
  const rejected = await confirmAttack(store, REN_ATTACK);
  const before = await store.readConfirmed(RUN_ID);

  // 決定打の再送は、判定で見つけても保存の条件で弾かれても同じ応答になるので、ここでは経路を区別しない
  assert.deepEqual(await confirmAttack(store, AOI_ATTACK), {
    result: decisive.result,
    newlyConfirmed: false,
  });
  assert.deepEqual(await confirmAttack(store, REN_ATTACK), {
    result: rejected.result,
    newlyConfirmed: false,
  });
  assert.deepEqual(await store.readConfirmed(RUN_ID), before);
});

test("読取のあとで同じ攻撃ID が先に確定していたら、保存済みの結果を返す", async () => {
  const store = await storeWithBoss(3);
  const racing = interruptingAfterBossRead(store, [() => confirmAttack(store, AOI_ATTACK)]);

  const resent = await confirmAttack(racing, AOI_ATTACK);

  assert.equal(resent.newlyConfirmed, false);
  assert.equal(resent.result.confirmedHp, 2);
  assert.equal((await store.readBoss(RUN_ID))?.confirmedHp, 2);
});

const otherAttack = (number: number): Attack => ({
  ...REN_ATTACK,
  attackId: `attack-ren-${number}`,
});

const interruptionsOf = (store: WorldBossStore, count: number): (() => Promise<unknown>)[] =>
  Array.from({ length: count }, (unused, index) => () => confirmAttack(store, otherAttack(index)));

test("上限の手前までの競合なら、最後の再判定で確定する", async () => {
  const store = await storeWithBoss(VERDICT_ATTEMPT_LIMIT + 1);
  const reads = { count: 0 };
  const interruptions = interruptionsOf(store, VERDICT_ATTEMPT_LIMIT - 1);

  const aoi = await confirmAttack(
    interruptingAfterBossRead(store, interruptions, reads),
    AOI_ATTACK,
  );

  assert.equal(reads.count, VERDICT_ATTEMPT_LIMIT);
  assert.equal(aoi.newlyConfirmed, true);
  assert.equal(aoi.result.stateVersion, VERDICT_ATTEMPT_LIMIT);
});

test("再判定を上限まで繰り返しても競合が続けば、実行ID と攻撃ID を含むエラーで止まり、何も確定しない", async () => {
  const store = await storeWithBoss(VERDICT_ATTEMPT_LIMIT + 1);
  const reads = { count: 0 };
  const interruptions = interruptionsOf(store, VERDICT_ATTEMPT_LIMIT);

  await assert.rejects(
    confirmAttack(interruptingAfterBossRead(store, interruptions, reads), AOI_ATTACK),
    (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, new RegExp(`${RUN_ID}.*${AOI_ATTACK_ID}.*上限`));
      return true;
    },
  );

  assert.equal(reads.count, VERDICT_ATTEMPT_LIMIT);
  assert.equal(await store.readAttackResult(RUN_ID, AOI_ATTACK_ID), undefined);
});

test("ボスの無い実行への攻撃は、実行ID を含むエラーで失敗する", async () => {
  const store = createMemoryWorldBossStore();
  await store.ensureTable();

  await assert.rejects(confirmAttack(store, AOI_ATTACK), /run-1 のボス状態が保存先にありません/);
});

test("読取のあとで実行が消されたら、読み直しでボスが無いことを見つけて失敗する", async () => {
  const store = await storeWithBoss(3);
  const racing = interruptingAfterBossRead(store, [() => store.deleteRun(RUN_ID)]);

  await assert.rejects(confirmAttack(racing, AOI_ATTACK), /ボス状態が保存先にありません/);

  assert.equal(await store.readConfirmed(RUN_ID), undefined);
});

test("勝者の記録があるのに決定打の結果が無ければ、作らずにエラーにする", async () => {
  const store = await storeWithBoss(1);
  await confirmAttack(store, AOI_ATTACK);
  const withoutResults: WorldBossStore = { ...store, readAttackResult: async () => undefined };

  await assert.rejects(confirmAttack(withoutResults, AOI_ATTACK), new RegExp(AOI_ATTACK_ID));
});

test("保存先の失敗は、成功の結果を作らずにそのまま返す", async () => {
  const store = await storeWithBoss(3);
  const failing: WorldBossStore = {
    ...store,
    commitVerdict: async () => {
      throw new Error("保存先が応答しません");
    },
  };

  await assert.rejects(confirmAttack(failing, AOI_ATTACK), /保存先が応答しません/);

  assert.equal((await store.readBoss(RUN_ID))?.confirmedHp, 3);
});
