import type { AwsJsonResponse } from "./awsJson.ts";
import {
  OUTCOME_HIT,
  afterDefeatTransaction,
  bossAfterHit,
  hitTransaction,
  initialBoss,
  type Attack,
  type ItemLocation,
} from "./dynamoRequests.ts";
import type { DynamoStore } from "./dynamoStore.ts";
import { judged, recorded, tally, type Observation } from "./observation.ts";
import { attackResultItemSchema, describeResponse, type BossRecord } from "./responses.ts";

export const RACE_ROUNDS = 100;
export const PAIR_SIZE = 2;
export const CROWD_SIZE = 8;
const LAST_HP = 1;
const NO_WINNER = "勝者なし";
const NOT_RUN = "実行しなかった";
const NAMED_PLAYER_IDS = ["aoi", "ren"];

export type Race = { tableName: string; contenderCount: number };

type Attempt = { attack: Attack; response: AwsJsonResponse };

export type RaceRound = {
  winnerCount: number;
  winnerPlayerId: string;
  loserResponses: string[];
  settledOnce: boolean;
  afterDefeatResponses: string[];
  resendResponse: string;
  unchangedByFollowUps: boolean;
};

const attackOf = (playerNumber: number): Attack => {
  const playerId = NAMED_PLAYER_IDS[playerNumber] ?? `player-${playerNumber}`;
  return { attackId: `attack-${playerId}`, playerId, damage: 1 };
};

// 送り出す順を回ごとにずらし、先に送った側が勝つだけの確認にならないようにする
export const contendersOf = (roundNumber: number, contenderCount: number): Attack[] =>
  Array.from({ length: contenderCount }, (_, position) =>
    attackOf((position + roundNumber) % contenderCount),
  );

const hitAttackIds = (items: unknown[]): string[] =>
  items
    .map((item) => attackResultItemSchema.safeParse(item))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
    .filter((result) => result.outcome.S === OUTCOME_HIT)
    .map((result) => result.itemId.S);

const isSettledBy = (boss: BossRecord | undefined, winner: Attack, hitIds: string[]): boolean => {
  const expected = bossAfterHit(initialBoss(LAST_HP), winner);
  return (
    boss?.hp === expected.hp &&
    boss.version === expected.version &&
    boss.finishingAttackId === winner.attackId &&
    boss.winnerPlayerId === winner.playerId &&
    hitIds.length === 1 &&
    hitIds[0]?.endsWith(winner.attackId) === true
  );
};

const sendTogether = (
  store: DynamoStore,
  attacks: Attack[],
  transactionOf: (attack: Attack) => unknown,
): Promise<Attempt[]> =>
  Promise.all(
    attacks.map(async (attack) => ({
      attack,
      response: await store.send("TransactWriteItems", transactionOf(attack)),
    })),
  );

const followUps = async (
  store: DynamoStore,
  location: ItemLocation,
  winner: Attack,
  losers: Attack[],
  settledBoss: BossRecord,
) => {
  const afterDefeats = await sendTogether(store, losers, (loser) =>
    afterDefeatTransaction(location, loser, settledBoss),
  );
  const resend = await store.send(
    "TransactWriteItems",
    hitTransaction(location, winner, settledBoss),
  );
  const items = await store.readRunItems(location);
  return {
    afterDefeatResponses: afterDefeats.map((attempt) => describeResponse(attempt.response)),
    resendResponse: describeResponse(resend),
    unchangedByFollowUps:
      afterDefeats.every((attempt) => attempt.response.errorType === undefined) &&
      items.length === [settledBoss, winner, ...losers].length &&
      isSettledBy(await store.readBoss(location), winner, hitAttackIds(items)),
  };
};

const unsettledRound = (attempts: Attempt[], winnerCount: number): RaceRound => ({
  winnerCount,
  winnerPlayerId: NO_WINNER,
  loserResponses: attempts.map((attempt) => describeResponse(attempt.response)),
  settledOnce: false,
  afterDefeatResponses: [NOT_RUN],
  resendResponse: NOT_RUN,
  unchangedByFollowUps: false,
});

const raceRound = async (
  store: DynamoStore,
  race: Race,
  roundNumber: number,
): Promise<RaceRound> => {
  const runId = `run-race-${race.contenderCount}-${roundNumber}`;
  const location = { tableName: race.tableName, runId };
  await store.putBoss(location, LAST_HP);
  const attempts = await sendTogether(
    store,
    contendersOf(roundNumber, race.contenderCount),
    (attack) => hitTransaction(location, attack, initialBoss(LAST_HP)),
  );
  const winners = attempts.filter((attempt) => attempt.response.errorType === undefined);
  const losers = attempts.filter((attempt) => attempt.response.errorType !== undefined);
  const boss = await store.readBoss(location);
  const [winner] = winners;
  if (winner === undefined || boss === undefined) {
    return unsettledRound(attempts, winners.length);
  }
  const hitIds = hitAttackIds(await store.readRunItems(location));
  const loserAttacks = losers.map((attempt) => attempt.attack);
  return {
    winnerCount: winners.length,
    winnerPlayerId: winner.attack.playerId,
    loserResponses: losers.map((attempt) => describeResponse(attempt.response)),
    settledOnce: isSettledBy(boss, winner.attack, hitIds),
    ...(await followUps(store, location, winner.attack, loserAttacks, boss)),
  };
};

const runRounds = async (
  store: DynamoStore,
  race: Race,
  roundNumber = 0,
  finished: RaceRound[] = [],
): Promise<RaceRound[]> =>
  roundNumber >= RACE_ROUNDS
    ? finished
    : runRounds(store, race, roundNumber + 1, [
        ...finished,
        await raceRound(store, race, roundNumber),
      ]);

const countOf = (rounds: RaceRound[], holds: (round: RaceRound) => boolean): string =>
  `${rounds.filter(holds).length}/${rounds.length}`;

export const summarizeRace = (rounds: RaceRound[], contenderCount: number): Observation[] => [
  judged(
    `HP1 のボスへ、別ID の ${contenderCount} 件の攻撃の \`TransactWriteItems\` を \`Promise.all\` で同時に送る（新しい runId で繰り返す）`,
    `勝者がちょうど 1 人だった回 ${countOf(rounds, (round) => round.winnerCount === 1)}、複数の攻撃が確定した回 ${countOf(rounds, (round) => round.winnerCount > 1)}`,
    rounds.length > 0 && rounds.every((round) => round.winnerCount === 1),
  ),
  recorded("勝った側", tally(rounds.map((round) => round.winnerPlayerId))),
  recorded("負けた側が受けた応答", tally(rounds.flatMap((round) => round.loserResponses))),
  judged(
    "競争の直後に、ボスと攻撃結果を一貫した読み取りで読む",
    `hp=0、バージョンが 1 つだけ進み、決定打・勝者・ただ 1 件の命中の記録が勝った攻撃を指していた回 ${countOf(rounds, (round) => round.settledOnce)}`,
    rounds.every((round) => round.settledOnce),
  ),
  judged(
    "負けた側が読み直し、ボスの `ConditionCheck` と「討伐後」の結果の `Put` を 1 回の `TransactWriteItems` で送る（負けた側どうしは同時）",
    tally(rounds.flatMap((round) => round.afterDefeatResponses)),
    rounds.every((round) => round.unchangedByFollowUps),
  ),
  judged(
    "勝った攻撃を同じID で再送する。そのあとボスと結果を読み直す",
    `${tally(rounds.map((round) => round.resendResponse))}。ボス・勝者・命中の記録が変わらなかった回 ${countOf(rounds, (round) => round.unchangedByFollowUps)}`,
    rounds.every((round) => round.unchangedByFollowUps),
  ),
];

export const raceChecks = async (store: DynamoStore, race: Race): Promise<Observation[]> =>
  summarizeRace(await runRounds(store, race), race.contenderCount);
