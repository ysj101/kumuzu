# AWS Emulator の実機確認（「最後の一撃は誰のもの？」）

[docs/world-boss.md](world-boss.md) §6 の T02 と §4「参照構成のデータ更新」の記録。確認した版は 1.0.1046（2026-12-04 公開、コミット `b781565bf7905b502dfd7e495b136ef677cac3cc`）。手元のイメージの版は `docker run --rm --entrypoint aws-emulator kumuzu-aws-emulator -v` で表示でき、下の確認コマンドも最初に同じ内容を出力する。

## 確認方法

```bash
pnpm emulator:start               # イメージが無いときだけ必要（ビルドのため）
pnpm emulator:verify-world-boss
```

`pnpm emulator:verify-world-boss`（`scripts/worldBossSpike.ts`）は次を行う。

1. `pnpm emulator:start` と同じイメージから、署名検証を切った（`--auth off`）確認用のコンテナ `kumuzu-world-boss-spike` を別の口で起動する。`pnpm emulator:start` のコンテナには触れない。証明書は `.kumuzu/world-boss-spike/` に書き出される
2. DynamoDB と SQS の API を HTTP で直接呼ぶ（どちらも AWS JSON プロトコル。DynamoDB は `X-Amz-Target: DynamoDB_20120810.<操作>`、SQS は `X-Amz-Target: AmazonSQS.<操作>`）
3. 観察した結果を下と同じ形の表で出力する。想定と違う観察が 1 つでもあれば終了コードが 0 以外になる
4. 成功しても失敗しても、確認用のコンテナを止める

テーブルとキューの名前には実行ごとに違う接尾辞を付けるので、繰り返し実行できる。競合の繰り返し回数は `scripts/worldBossSpike/raceChecks.ts` の `RACE_ROUNDS`、同時に送る人数は `PAIR_SIZE` と `CROWD_SIZE` にある。回数ごとの内訳（どちらが勝ったか、負けた側の応答の種類）はコマンドの出力で読める。

署名検証を切っていても、SQS の呼び出しにはサービス名 `sqs` を含む Authorization ヘッダーが要る（署名の値は検証されない）。ヘッダーが無いと `UnknownService` が返る。DynamoDB はヘッダー無しで届く。

## 観察したこと

項目の形は、パーティションキー `runId`、ソートキー `itemId`（ボスは `BOSS`、攻撃結果は `ATTACK#<attackId>`）。ボスは `hp` と `version` を持ち、討伐時に `finishingAttackId` と `winnerPlayerId` が加わる。

### DynamoDB：テーブル

| 操作 | 観察した結果 |
|---|---|
| `CreateTable`（複合キー、オンデマンド） | 成功。応答の `TableStatus` は `CREATING` |
| 作成の応答を受けた直後に `PutItem` | `ResourceNotFoundException` |
| `DescribeTable` が `ACTIVE` を返してから `PutItem` | 成功。`ACTIVE` は最初の問い合わせで返った |
| 同じ名前でもう一度 `CreateTable` | `ResourceInUseException`。既存のテーブルはそのまま使える |
| 実行ごとに別のテーブル：同じキーのボスを 2 つのテーブルに置き、片方だけ攻撃 | 攻撃した側だけ HP が減る |
| 1 つのテーブルで `runId` をキーに含める：2 つの `runId` のボスを置き、片方だけ攻撃 | 攻撃した側だけ HP が減る |
| `DeleteTable` の直後に `DescribeTable` | `DELETING`。すぐには `ResourceNotFoundException` に変わらず、問い合わせを繰り返して待つ必要があった（作成の待ちより長い） |
| 削除が終わったテーブルへ `PutItem` | `ResourceNotFoundException` |
| 同じ名前で作り直して、削除前の項目を読む | 項目なし |

### DynamoDB：条件付き更新

| 操作 | 観察した結果 |
|---|---|
| バージョン一致と「HP がダメージ以上」を条件に HP を減らす `UpdateItem`（`ReturnValues: ALL_NEW`） | 成功。更新後の項目が `Attributes` で返る |
| 古いバージョンを条件に `UpdateItem`（`ReturnValuesOnConditionCheckFailure: ALL_OLD`） | `ConditionalCheckFailedException`。応答の `Item` に現在の項目（新しいバージョンと HP）が入る |
| バージョンは合っているが、残り HP より大きいダメージの `UpdateItem` | `ConditionalCheckFailedException` |
| 条件不一致のあとで `GetItem`（`ConsistentRead`） | ボスは変わっていない |

### DynamoDB：トランザクションと再送

1 回の `TransactWriteItems` に、ボスの条件付き `Update` と、攻撃結果の `attribute_not_exists(itemId)` 付き `Put` をこの順で入れた。

| 操作 | 観察した結果 |
|---|---|
| 未処理の攻撃を、最新のバージョンを条件にして送る | 成功。ボスの HP とバージョン、攻撃結果の両方が確定する |
| 別の攻撃ID を、古いバージョンを条件にして送る | `TransactionCanceledException`。`CancellationReasons` は `[ConditionalCheckFailed, None]` で、ボス側の理由の `Item` に現在のボスが入る。攻撃結果は保存されず、ボスも変わらない |
| 確定済みの攻撃ID を、最新のバージョンを条件にして再送する | `TransactionCanceledException`。`CancellationReasons` は `[None, ConditionalCheckFailed]` で、攻撃結果側の理由の `Item` に保存済みの結果が入る。ボスは変わらない |
| 確定済みの攻撃ID を、古いバージョンのまま再送する | `TransactionCanceledException`。`CancellationReasons` は `[ConditionalCheckFailed, ConditionalCheckFailed]`。ボスは変わらない |
| 再送のあとで、攻撃結果を `GetItem`（`ConsistentRead`） | 最初に確定した結果がそのまま読める |
| `runId` を条件に `Query`（`ConsistentRead`） | ボスと、確定した攻撃の結果だけが返る |

`CancellationReasons` の並びは `TransactItems` の並びと同じで、どちらの条件が外れたかを位置で読める。

### DynamoDB：競合

HP1 のボスに対し、別ID の攻撃のトランザクションを `Promise.all` で同時に送った。2 人の場合と、もっと多い人数の場合を、それぞれ新しい `runId` で繰り返した。送り出す順は回ごとにずらした。

| 操作 | 観察した結果 |
|---|---|
| 同時に送る | すべての回で、成功したのはちょうど 1 件。複数の攻撃が確定した回は無い |
| 勝った側 | 回によって変わる |
| 負けた側が受けた応答 | すべて `TransactionCanceledException` の `[ConditionalCheckFailed, None]`。`TransactionConflict` や `TransactionConflictException` は一度も返らなかった |
| 直後に一貫した読み取りで読む | すべての回で、HP は 0、バージョンは 1 つだけ進み、決定打・勝者・ただ 1 件の命中の記録が、成功した攻撃を指している |
| 負けた側が読み直し、ボスの `ConditionCheck`（バージョン一致）と「討伐後」の結果の `Put` を 1 回の `TransactWriteItems` で送る（負けた側どうしは同時） | すべて成功。ボスと勝者は変わらない |
| 勝った攻撃を同じID で再送する | `TransactionCanceledException`。ボス、勝者、命中の記録は変わらない |

### SQS

可視性タイムアウトは `CreateQueue` の属性 `VisibilityTimeout` で短くした。

| 操作 | 観察した結果 |
|---|---|
| `CreateQueue` の直後に、本文（JSON）とメッセージ属性に attackId を載せて `SendMessage` → `ReceiveMessage` | 本文と属性がそのまま返る。`MessageId` は送信の応答と同じ。`ApproximateReceiveCount` は 1 |
| 削除せずに、すぐもう一度 `ReceiveMessage` | 何も受信しない |
| 削除しないまま、短い待ち受け（`WaitTimeSeconds`）の `ReceiveMessage` を繰り返す | 同じメッセージを再び受信する。`MessageId` は変わらず、`ReceiptHandle` は変わり、`ApproximateReceiveCount` は 2 になる |
| 再配信で受け取った `ReceiptHandle` で `DeleteMessage` → `GetQueueAttributes` | 成功。見えているメッセージも、見えていないメッセージも 0 |
| 別の攻撃を送信 → 受信 → すぐ `DeleteMessage` → 可視性タイムアウトより長く待ち受ける `ReceiveMessage` | 何も受信しない（削除したメッセージは再配信されない） |
| `DeleteQueue` のあとで `SendMessage` | `QueueDoesNotExist` |

## 「最後の一撃は誰のもの？」にとっての意味

**参照構成は、仕様の候補どおり DynamoDB のトランザクションで成立する。代替方式は要らない。**

### データ更新に使う API

同期構成では受付が、非同期構成ではキューを読むワーカーが、次の手順を行う。

1. `GetItem`（`ConsistentRead`）でボスを読む
2. HP が残っていれば、`TransactWriteItems` で「ボスの `Update`（条件：読んだバージョンのまま、かつ HP がダメージ以上。HP が 0 になる更新なら勝者と決定打も書く）」と「攻撃結果の `Put`（条件：`attribute_not_exists(itemId)`）」をまとめて確定する
3. HP が残っていなければ、`TransactWriteItems` で「ボスの `ConditionCheck`（読んだバージョンのまま）」と「討伐後の結果の `Put`（同じ条件）」を確定する
4. `TransactionCanceledException` を受けたら `CancellationReasons` を位置で読む。攻撃結果側が `ConditionalCheckFailed` なら再送なので、理由の `Item`（`ReturnValuesOnConditionCheckFailure: ALL_OLD` を付けておく）か `GetItem` で保存済みの結果を返す。ボス側だけが `ConditionalCheckFailed` なら 1 に戻って再判定する
5. 非同期構成では、結果が確定した（または再送と分かった）あとで `DeleteMessage` を呼ぶ。確定の前に止まったワーカーのメッセージは可視性タイムアウト後に再配信され、同じ attackId で 2〜4 をやり直せる

観戦画面と観察パネルは、`runId` を条件にした `Query`（`ConsistentRead`）でボスと攻撃結果をまとめて読める。

攻撃の同一性は本文の attackId で運ぶ。`MessageId` は再配信では変わらないが、同じ攻撃を端末が送り直すと別の `MessageId` になるので、重複の判定には使わない。

### 実行ごとの分離（T03 への提案）

- **テーブルは 1 つにして、`runId` をパーティションキーに含める。** 実行ごとにテーブルを作る方式も成立するが、作成の直後は書き込めず `DescribeTable` で `ACTIVE` を待つ必要があり、削除は完了までさらに時間がかかる。1 つのテーブルなら、実行の開始は新しい `runId` でボスを `PutItem` するだけで済み、前の実行の HP は混ざらない
- テーブルの用意は、`CreateTable` → `ResourceInUseException` は「既にある」として扱う → `DescribeTable` が `ACTIVE` を返すまで待つ、の順にする
- **キューは実行ごとに作る。** 1 つのキューを使い回すと、前の実行で削除されなかったメッセージが次の実行に再配信される。`CreateQueue` の直後から送受信でき、`DeleteQueue` で片付けられる
- エミュレーターを止めると、テーブルもキューも消える

## AWS SDK・署名ありの経路（T03 で確認）

上の確認は署名検証を切ったコンテナへの HTTP 呼び出しだった。ローカル実行管理（T03）では、`pnpm emulator:start` のコンテナ（署名を検証する。版は上と同じ）に対し、AWS SDK for JavaScript v3 の `@aws-sdk/client-dynamodb` で、エミュレーターが書き出した認証情報と証明書を使って呼んだ。

```bash
pnpm emulator:start && pnpm test:integration
```

`test/integration/test_world_boss_emulator_store.ts` が、保存先の窓口（`src/runner/worldBoss/emulatorWorldBossStore.ts`）にメモリ内実装と同じ契約テスト（`test/world_boss_store_contract.ts`）を通す。

| 操作 | 観察した結果 |
|---|---|
| `CreateTable`（複合キー、オンデマンド）→ `DescribeTable` で `ACTIVE` を待つ → `PutItem` | 成功。テーブルが無いこと（`ListTables` が空）を見てから実行して通った。テーブルが既にある場合より時間がかかる |
| テーブルがある状態でもう一度同じ手順 | `ResourceInUseException` を「既にある」として扱え、既存の項目は変わらない |
| `attribute_not_exists(itemId)` を条件にしたボスの `PutItem` を、同じ `runId` で 2 回 | 2 回目は `ConditionalCheckFailedException`（SDK の同名の例外クラスで受け取れる）。ボスは変わらない |
| `runId` を条件に `Query`（`ConsistentRead`） | その実行の項目だけが返る。項目の無い `runId` では空 |
| `Query` で得たキーで `DeleteItem` | その実行の項目だけが消え、別の `runId` の項目は残る。消した `runId` はもう一度初期化できる |
| 秘密鍵だけを変えた認証情報で呼ぶ | `InvalidSignatureException`。署名は検証されている |

窓口が保存する項目の属性名は、契約（`src/domain/worldBoss/bossState.ts`）に合わせて `confirmedHp`、`stateVersion`、`winnerPlayerId`、`decisiveAttackId` とした。上の確認で使った `hp`、`version`、`finishingAttackId` とは名前だけが違う。

### トランザクションと取り消し理由（T04 で確認）

同期の攻撃処理（T04）では、同じコンテナに対し、同じ SDK で「データ更新に使う API」の手順を呼んだ。`pnpm test:integration` のうち、`test/integration/test_world_boss_emulator_store.ts` が窓口の `readBoss`・`readAttackResult`・`commitVerdict` に契約テストを通し、`test/integration/test_world_boss_sync_attack.ts` が実行部の API 経由で E1 と E5 を通す。E5 は新しい実行で繰り返す（回数は同じファイルの `E5_ROUNDS`。送り出す順は回ごとに入れ替える）。

`TransactWriteItems` の並びは、ボスの条件付き `Update`（不成立のときは `ConditionCheck`）、攻撃結果の `attribute_not_exists(itemId)` 付き `Put` の順。どちらにも `ReturnValuesOnConditionCheckFailure: ALL_OLD` を付けた。ボスの条件は「読んだ `stateVersion` のまま」だけで、`Update` は判定で決めた値をそのまま `SET` する。

| 操作 | 観察した結果 |
|---|---|
| `GetItem`（`ConsistentRead`）でボスと攻撃結果を読む | 項目が無ければ `Item` の無い応答。あれば直前の確定が読める |
| 未処理の攻撃を、最新のバージョンを条件にして送る | 成功。ボスの `confirmedHp`・`stateVersion` と攻撃結果がまとめて確定する。HP を 0 にする更新では `winnerPlayerId`・`decisiveAttackId` も同じ `Update` で書ける |
| 別の攻撃ID を、古いバージョンを条件にして送る | `TransactionCanceledException`（SDK の同名の例外クラスで受け取れる）。`CancellationReasons` は `[ConditionalCheckFailed, None]` で、ボス側の理由の `Item` に現在のボスが入る。何も保存されない |
| 確定済みの攻撃ID を、最新のバージョンを条件にして再送する | `CancellationReasons` は `[None, ConditionalCheckFailed]`。攻撃結果側の理由の `Item` に保存済みの結果が入り、契約の形としてそのまま読める |
| 確定済みの攻撃ID を、古いバージョンのまま再送する | `CancellationReasons` は `[ConditionalCheckFailed, ConditionalCheckFailed]`。攻撃結果側の `Item` に保存済みの結果が入る |
| 討伐後に、ボスの `ConditionCheck` と不成立の結果の `Put` を送る | 成功。ボスは変わらない。同じ攻撃ID の再送は `[None, ConditionalCheckFailed]`、ボスの版が違えば `[ConditionalCheckFailed, None]` |
| ボスの無い `runId` に対して送る | `[ConditionalCheckFailed, None]`。何も保存されない |
| HP1 のボスに、別ID の 2 攻撃を API 経由で同時に送る（E5） | すべての回で、命中の確定は 1 件、HP は 0、バージョンは一つだけ進み、もう一方は読み直しのあと不成立として確定した。勝った側は回によって変わる |
| 決定打を同じID で再送する | 保存済みの結果が返り、確定状態は再送の前と変わらない |

SDK は `CancellationReasons` を `TransactItems` と同じ並びの配列で返すので、署名なしの確認と同じく位置で読める。E5 の競合は「読み直して再判定」ですべて解決した。負けた側の取り消し理由が条件不一致と `TransactionConflict` のどちらだったかは、分けて数えていない（どちらも読み直しに入る）。

SDK 経由では確認していないこと：トランザクションの外での条件付き `UpdateItem`、`TransactionConflict`（取り消し理由）と `TransactionConflictException` を実際に受け取ること、攻撃結果側の理由に `Item` が入らない場合（`GetItem` で読み直す経路）、複数ページにまたがる `Query`、SQS のメッセージ属性。

### SQS の受信と削除の分離、実行ごとのキュー（T08 で確認）

非同期経路（T08）では、同じコンテナに対し、`@aws-sdk/client-sqs` で、受信と削除を分けた操作と、実行ごとのキューの作成・削除を呼んだ。`pnpm test:integration` のうち、`test/integration/test_emulator_gateway.ts` が窓口（`src/runner/emulatorGateway.ts` の `receive`・`deleteMessage`・`deleteQueue`）にメモリ内実装と同じ契約テスト（`test/gateway_contract.ts`）を通し、`test/integration/test_world_boss_async_path.ts` が、実行部と同じ組み立ての集計ワーカーで E3 と非同期の E1 を新しい実行で繰り返す（回数は同じファイルの `E3_ROUNDS` と `ASYNC_E1_ROUNDS`）。

| 操作 | 観察した結果 |
|---|---|
| 実行ID（UUID）を含む名前と属性 `VisibilityTimeout` で `CreateQueue` | 成功。直後から送受信できる。同じ名前と属性でもう一度呼ぶと同じ `QueueUrl` が返る（※） |
| 空のキューに `WaitTimeSeconds` を付けて `ReceiveMessage`（※） | 指定した秒数のあと、メッセージなしで返る |
| 待ち受けを始めた直後に `SendMessage` | 待ち受けの上限を待たずに、そのメッセージを受信する。`MessageId` は送信の応答と同じ |
| 削除せずに、すぐもう一度 `ReceiveMessage` | 何も受信しない |
| 削除しないまま、可視性タイムアウトより長い待ち受けの `ReceiveMessage` | 可視性タイムアウトが過ぎた時点で、同じメッセージを受信する。`MessageId` は変わらず、`ReceiptHandle` は変わる |
| 受信したメッセージの一部だけを、その `ReceiptHandle` で `DeleteMessage` → 可視性タイムアウトより長く待ち受ける | 削除しなかったメッセージだけが再配信される |
| 再配信のあとに、古い `ReceiptHandle` で `DeleteMessage`（※） | 成功が返る |
| 待ち受け中の `ReceiveMessage` を、SDK の中断の合図（`abortSignal`）で打ち切る | すぐに `AbortError` で失敗する。そのあとに送ったメッセージは、次の `ReceiveMessage` で受信できる（打ち切った受信に取られない） |
| `DeleteQueue` | 成功。そのキューへの `SendMessage`・`ReceiveMessage`・もう一度の `DeleteQueue` は `QueueDoesNotExist`（SDK の同名の例外クラスで受け取れる） |
| 集計ワーカーを止めてから攻撃を送り、確定状態を読んでから再開する（E3） | すべての回で、停止中の確定状態は初期HP のまま、再開後に同じ攻撃ID の命中が 1 件だけ確定し、メッセージは削除された |
| 集計ワーカーを動かしたまま攻撃を送る（非同期の E1） | すべての回で、送信の応答（`MessageId`）を受けた時点では確定しておらず、集計ワーカーが確定した |
| 最初の確定だけ失敗させる | メッセージは削除されず、可視性タイムアウトのあとに再配信され、同じ攻撃ID で一度だけ確定した |

（※）の行は、SDK を直接呼ぶ一時的な確認で観察した。テストには残していない。

これを受けて、集計ワーカーは待ち受けつきの `ReceiveMessage` を繰り返し、停止と実行の終了では待ち受けを打ち切る。キューは実行の開始で作り、終了で `DeleteQueue` する（無いキューの削除は成功として扱う）。可視性タイムアウトは `src/runner/worldBoss/asyncPath.ts` の `ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS`、待ち受けの長さは `src/runner/worldBoss/tallyWorker.ts` の `RECEIVE_WAIT_SECONDS` にある。

確認していないこと：打ち切った `ReceiveMessage` が、打ち切りと同時に届いたメッセージを取っていた場合の挙動（取られていれば、可視性タイムアウトのあとに再配信されるはず）、実行部を強制終了したときに残るキューの後始末（エミュレーターを止めれば消える）。

## 確認していないこと

- この文書の確認を行った時点では、エミュレーターの版を固定していなかった（`src/emulator/Dockerfile` が配布元の最新の長期サポート版を取得していた）。そのあと、同じ版に固定した。固定したイメージでこの確認のコマンドを通した結果は [docs/world-boss-acceptance.md](world-boss-acceptance.md) にある
- 競合時の `TransactionConflict`（取り消し理由）と `TransactionConflictException`。この版では一度も観察できなかった。実装では、条件不一致と同じく「読み直して再判定」に含めておくのが安全
- `ClientRequestToken` によるトランザクションの冪等性、`TransactGetItems`、二次索引、TTL
- `ChangeMessageVisibility`、FIFO キュー、デッドレターキュー、複数のワーカーによる同時受信
- 再配信までの時間の正確さ（短い待ち受けを繰り返して、再配信されることだけを確かめた）
- Lambda 連携、広域ネットワークの再現（範囲外）
- Linux と Windows での起動（macOS + colima でだけ実行した）
