import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import {
  DYNAMODB,
  SQS,
  errorTypeName,
  requestHeaders,
  toAwsJsonResponse,
} from "../scripts/worldBossSpike/awsJson.ts";
import { SPIKE_TARGET, spikeFiles } from "../scripts/worldBossSpike/container.ts";
import {
  afterDefeatTransaction,
  bossAfterHit,
  damageUpdate,
  hitTransaction,
  initialBoss,
} from "../scripts/worldBossSpike/dynamoRequests.ts";
import {
  formatSections,
  hasUnexpected,
  judged,
  recorded,
  tally,
} from "../scripts/worldBossSpike/observation.ts";
import {
  contendersOf,
  summarizeRace,
  type RaceRound,
} from "../scripts/worldBossSpike/raceChecks.ts";
import {
  cancellationCodes,
  cancellationItem,
  describeBoss,
  describeResponse,
  toBossRecord,
} from "../scripts/worldBossSpike/responses.ts";
import {
  listRunningContainerArgs,
  runContainerArgs,
  stopContainerArgs,
} from "../src/emulator/dockerCommands.ts";

const location = { tableName: "table", runId: "run" };
const attack = { attackId: "attack-1", playerId: "aoi", damage: 1 };

const cancelled = (codes: string[]) => ({
  errorType: "TransactionCanceledException",
  body: { CancellationReasons: codes.map((Code) => ({ Code, Item: { code: { S: Code } } })) },
});

const settledRound: RaceRound = {
  winnerCount: 1,
  winnerPlayerId: "ren",
  loserResponses: ["TransactionCanceledException [ConditionalCheckFailed, None]"],
  settledOnce: true,
  afterDefeatResponses: ["成功"],
  resendResponse: "TransactionCanceledException [ConditionalCheckFailed, ConditionalCheckFailed]",
  unchangedByFollowUps: true,
};

test("errorTypeName は __type の名前空間を外す", () => {
  assert.equal(
    errorTypeName({ __type: "com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException" }),
    "ConditionalCheckFailedException",
  );
  assert.equal(errorTypeName({ __type: "UnknownService" }), "UnknownService");
});

test("errorTypeName は __type が無い・文字列でない本文では undefined を返す", () => {
  assert.equal(errorTypeName({}), undefined);
  assert.equal(errorTypeName({ __type: 1 }), undefined);
  assert.equal(errorTypeName(null), undefined);
  assert.equal(errorTypeName("not json"), undefined);
});

test("requestHeaders は SQS にだけ振り分け用の Authorization を付ける", () => {
  const sqsHeaders = requestHeaders(SQS, "SendMessage");
  const dynamoHeaders = requestHeaders(DYNAMODB, "GetItem");

  assert.equal(sqsHeaders["X-Amz-Target"], "AmazonSQS.SendMessage");
  assert.match(sqsHeaders.Authorization ?? "", /\/sqs\/aws4_request/);
  assert.equal(dynamoHeaders["X-Amz-Target"], "DynamoDB_20120810.GetItem");
  assert.ok(!Object.hasOwn(dynamoHeaders, "Authorization"));
});

test("toAwsJsonResponse は成功の空の本文を空のオブジェクトにする", () => {
  assert.deepEqual(toAwsJsonResponse(true, 200, ""), { errorType: undefined, body: {} });
});

test("toAwsJsonResponse は失敗の本文から型名を取り、取れなければ状態コードを残す", () => {
  assert.equal(
    toAwsJsonResponse(false, 400, '{"__type":"x#QueueDoesNotExist"}').errorType,
    "QueueDoesNotExist",
  );
  assert.equal(toAwsJsonResponse(false, 502, "<html>bad gateway</html>").errorType, "HTTP 502");
  assert.equal(toAwsJsonResponse(false, 500, "").errorType, "HTTP 500");
});

test("damageUpdate は討伐にならない攻撃では勝者を書かない", () => {
  const update = damageUpdate(location, attack, { hp: 3, version: 4 });

  assert.equal(update.UpdateExpression, "SET hp = hp - :damage, version = version + :versionStep");
  assert.deepEqual(update.ExpressionAttributeValues, {
    ":damage": { N: "1" },
    ":versionStep": { N: "1" },
    ":expectedVersion": { N: "4" },
  });
});

test("damageUpdate は HP を 0 にする攻撃で決定打と勝者を書く", () => {
  const update = damageUpdate(location, attack, initialBoss(1));

  assert.match(
    update.UpdateExpression,
    /finishingAttackId = :attackId, winnerPlayerId = :playerId/,
  );
  assert.deepEqual(update.ExpressionAttributeValues[":attackId"], { S: "attack-1" });
  assert.deepEqual(update.ExpressionAttributeValues[":playerId"], { S: "aoi" });
});

test("damageUpdate は HP を超えるダメージでは勝者を書かず、条件で拒否させる", () => {
  const update = damageUpdate(location, { ...attack, damage: 5 }, initialBoss(2));

  assert.doesNotMatch(update.UpdateExpression, /winnerPlayerId/);
  assert.match(update.ConditionExpression, /hp >= :damage/);
});

test("hitTransaction はボスの更新と、未保存を条件にした攻撃結果の保存を並べる", () => {
  const [bossWrite, resultWrite] = hitTransaction(location, attack, initialBoss(3)).TransactItems;

  assert.deepEqual(bossWrite.Update.Key, { runId: { S: "run" }, itemId: { S: "BOSS" } });
  assert.equal(resultWrite.Put.ConditionExpression, "attribute_not_exists(itemId)");
  assert.deepEqual(resultWrite.Put.Item.itemId, { S: "ATTACK#attack-1" });
  assert.deepEqual(resultWrite.Put.Item.hpAfter, { N: "2" });
  assert.deepEqual(resultWrite.Put.Item.versionAfter, { N: "1" });
});

test("afterDefeatTransaction はボスを書き換えず、読んだバージョンのままであることだけを条件にする", () => {
  const [bossCheck, resultWrite] = afterDefeatTransaction(location, attack, {
    hp: 0,
    version: 7,
  }).TransactItems;

  assert.equal(bossCheck.ConditionCheck.ConditionExpression, "version = :expectedVersion");
  assert.deepEqual(bossCheck.ConditionCheck.ExpressionAttributeValues, {
    ":expectedVersion": { N: "7" },
  });
  assert.deepEqual(resultWrite.Put.Item.outcome, { S: "afterDefeat" });
  assert.deepEqual(resultWrite.Put.Item.hpAfter, { N: "0" });
});

test("bossAfterHit は HP を減らしバージョンを 1 つ進める", () => {
  assert.deepEqual(bossAfterHit({ hp: 3, version: 0 }, attack), { hp: 2, version: 1 });
});

test("describeResponse は成功・単純な失敗・取り消し理由つきの失敗を書き分ける", () => {
  assert.equal(describeResponse({ errorType: undefined, body: {} }), "成功");
  assert.equal(
    describeResponse({ errorType: "ResourceNotFoundException", body: {} }),
    "ResourceNotFoundException",
  );
  assert.equal(
    describeResponse(cancelled(["None", "ConditionalCheckFailed"])),
    "TransactionCanceledException [None, ConditionalCheckFailed]",
  );
});

test("cancellationCodes と cancellationItem は理由の無い・形の違う本文で空を返す", () => {
  const malformed = { errorType: "TransactionCanceledException", body: { CancellationReasons: 1 } };

  assert.deepEqual(cancellationCodes(malformed), []);
  assert.equal(cancellationItem(malformed, 0), undefined);
  assert.equal(cancellationItem(cancelled(["None"]), 1), undefined);
  assert.deepEqual(cancellationItem(cancelled(["None", "ConditionalCheckFailed"]), 1), {
    code: { S: "ConditionalCheckFailed" },
  });
});

test("toBossRecord は数値を読み、勝者が無ければ undefined にする", () => {
  const boss = toBossRecord({ hp: { N: "2" }, version: { N: "1" } }, "テスト");

  assert.deepEqual(boss, {
    hp: 2,
    version: 1,
    finishingAttackId: undefined,
    winnerPlayerId: undefined,
  });
  assert.equal(describeBoss(boss), "hp=2 version=1");
  assert.equal(describeBoss(undefined), "項目なし");
});

test("toBossRecord は HP の無い項目を文脈つきで拒否する", () => {
  assert.throws(() => toBossRecord({ version: { N: "1" } }, "ボス項目 run"), /ボス項目 run/);
  assert.throws(() => toBossRecord(undefined, "ボス項目 run"), /ボス項目 run/);
});

test("formatSections は節ごとの表にし、区切り文字を逃がす", () => {
  const text = formatSections([
    { title: "節", observations: [judged("a|b", "結果", true), recorded("記録", "値")] },
  ]);

  assert.match(text, /^## 節\n/);
  assert.match(text, /\| a\\\|b \| 結果 \| 想定どおり \|/);
  assert.match(text, /\| 記録 \| 値 \| 記録のみ \|/);
  assert.equal(formatSections([]), "");
});

test("hasUnexpected は想定と違う観察が 1 つでもあれば true を返す", () => {
  const expectedOnly = [
    { title: "節", observations: [judged("q", "o", true), recorded("q", "o")] },
  ];
  const withUnexpected = [
    ...expectedOnly,
    { title: "他", observations: [judged("q", "o", false)] },
  ];

  assert.equal(hasUnexpected(expectedOnly), false);
  assert.equal(hasUnexpected(withUnexpected), true);
  assert.equal(hasUnexpected([]), false);
});

test("tally は同じ文字列を数えて名前順に並べる", () => {
  assert.equal(tally(["ren", "aoi", "ren"]), "aoi ×1、ren ×2");
  assert.equal(tally([]), "");
});

test("contendersOf は回ごとに送り出す順をずらし、攻撃ID を重ねない", () => {
  assert.deepEqual(
    contendersOf(0, 2).map((contender) => contender.playerId),
    ["aoi", "ren"],
  );
  assert.deepEqual(
    contendersOf(1, 2).map((contender) => contender.playerId),
    ["ren", "aoi"],
  );
  assert.equal(new Set(contendersOf(3, 8).map((contender) => contender.attackId)).size, 8);
  assert.deepEqual(contendersOf(0, 0), []);
});

test("summarizeRace は全回で勝者が 1 人のときだけ想定どおりにする", () => {
  const verdictsOf = (rounds: RaceRound[]) =>
    summarizeRace(rounds, 2).map((observation) => observation.verdict);

  assert.ok(!verdictsOf([settledRound, settledRound]).includes("unexpected"));
  assert.equal(verdictsOf([settledRound, { ...settledRound, winnerCount: 2 }])[0], "unexpected");
  assert.equal(verdictsOf([{ ...settledRound, winnerCount: 0 }])[0], "unexpected");
  assert.equal(verdictsOf([])[0], "unexpected");
});

test("summarizeRace は後続の操作で記録が変わった回を想定と違うにする", () => {
  const observations = summarizeRace([{ ...settledRound, unchangedByFollowUps: false }], 2);

  assert.equal(observations.at(-1)?.verdict, "unexpected");
});

test("確認用のコンテナは別の名前と口で、署名検証を切って起動する", () => {
  const args = runContainerArgs("/state", undefined, SPIKE_TARGET);
  const imageIndex = args.lastIndexOf("kumuzu-aws-emulator");

  assert.equal(args[args.indexOf("--name") + 1], "kumuzu-world-boss-spike");
  assert.ok(args.includes("127.0.0.1:9397:9397"));
  assert.ok(args.includes("EMULATOR_TELEMETRY=off"));
  assert.deepEqual(args.slice(imageIndex + 1), ["--port", "9397", "--auth", "off"]);
});

test("停止と一覧の引数は、指定が無ければ共用のコンテナを、あれば指定のコンテナを指す", () => {
  assert.deepEqual(stopContainerArgs(), ["stop", "kumuzu-aws-emulator"]);
  assert.deepEqual(stopContainerArgs(SPIKE_TARGET.container), ["stop", "kumuzu-world-boss-spike"]);
  assert.equal(listRunningContainerArgs().at(-1), "name=^kumuzu-aws-emulator$");
  assert.equal(
    listRunningContainerArgs(SPIKE_TARGET.container).at(-1),
    "name=^kumuzu-world-boss-spike$",
  );
});

test("spikeFiles は共用のコンテナとは別の場所に証明書を置く", () => {
  const files = spikeFiles("/repo");

  assert.equal(files.stateDirectory, path.join("/repo", ".kumuzu", "world-boss-spike"));
  assert.equal(files.caCertificatePath, path.join(files.stateDirectory, "9397", "ca.pem"));
});
