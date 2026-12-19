# ブラウザだけで注文配送と「最後の一撃は誰のもの？」を試せるか

> 以下は移行前の記録。現行の手順は [AWS Emulator のブラウザ版](aws-wasm.md) を参照。現在は `pnpm test:wasm` と `pnpm test:integration` で共通の試験を実行する。

2026-12-13、macOS 27.2.1 arm64。**Moto を Pyodide で動かし、既存 SDK の全 19 コマンドを Chromium から実行できた。** 初回 CreateQueue 応答までの中央値はコールド 8.856 秒、ウォーム 7.111 秒。全 6 回で基本検査 27/27、別枠のポリシー検査は 6 回とも Docker 版と異なった。購読を残したまま許可を取り消しても届く。注文配送への導入前に解消する必要がある。

これは実行層の実測。製品画面のブラウザモードや E1〜E6 全体の移植は [次の計画](browser-wasm-plan.md) に分けた。現行の [仕様](../spec.md) §1・3・7・8 はローカル AWS Emulator が前提なので、ブラウザ版の対応範囲とデータ寿命を明示して併存させる。

## 再現

以下の計測値は試作時の記録。現行版は Web Worker とローカル配布物を使うため、計測条件が異なる。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm browser-aws:vendor
pnpm dev:web
# 別端末で実行
node .cursor/skills/verify-kumuzu/scripts/drive.ts aws-worker
pnpm browser-aws:measure
```

### 試作時の条件

Node 24.19.0、pnpm 10.30.2、Vite 8.3.8、計測時は Playwright 1.66.0、headless Chromium 159.0.8154.6（手元の headless shell 1255 を CHROME で指定）。SDK は SQS/SNS 3.1183.0、DynamoDB 3.1184.0。ネットワークの速度制限なし。再実行用には同じ Chromium 1255 を既定で選ぶ Playwright 1.65.2 を固定した。

- `measure.ts` は独立した Vite dev server と依存キャッシュを使う。本体のエントリや /api プロキシは不要。計測時は終了時に両プロセスを閉じ、--serve は Ctrl+C で終了する。PNG と JSON は gitignore 対象の `.verify-evidence/<時刻>/` に残る。今回の採用分は 1797116252563。途中で他の Vite とキャッシュが競合し 504 Outdated Optimize Dep になった予備測定は除外し、分離後に全組を取り直した。
- devDependency の playwright は実ブラウザ操作と CDP 計測用。pyodide 0.29.3 は CDN 上の同版ローダーを TypeScript で検査するために使う。本体の実行依存の追加はない。
- `main.ts` で jsDelivr から CPython 3.13 WASM を起動。[Pyodide のパッケージ読み込み](https://pyodide.org/en/stable/usage/loading-packages.html) に従い cryptography、ssl、PyYAML、MarkupSafe 等は配布済み WASM を使い、micropip で Moto 5.2.7、Flask、flask-cors、py-partiql-parser 0.6.3、docker を導入。docker は DynamoDB 関連の Python パッケージで、デーモンへの接続は不要。PyPI 側の推移依存は未固定でネット接続が必要。
- 初回は `moto/moto_server/werkzeug_app.py` の import で `ModuleNotFoundError: No module named 'flask_cors'`。flask-cors を追加して解決。[Moto の WSGI 実装](https://github.com/getmoto/moto/blob/5.2.7/moto/moto_server/werkzeug_app.py) の create_backend_app をサービスごとに一度生成し、`bridge.py` の Werkzeug Client.open で呼ぶ。Python HTTP サーバや TCP ソケットは起動しない。
- SDK の requestHandler.handle が署名済みリクエストのメソッド、ホスト、パス、ヘッダー、本文を JSON 経由で渡し、HTTP ステータス、ヘッダー、UTF-8 バイト列を返す。サービスのホスト名は WSGI 内の解釈用。署名値の生成には実行時の乱数だけを使い、AWS へのネットワーク送信はない。汎用のストリームや URL クエリの転送は未実装。

## 計測

各組で新しい BrowserContext を作り、最初のページを cold、閉じた後の同一コンテキストの新しいページを warm とした。ブラウザプロセス、OS、CDN は共通。HTTP キャッシュは自然な再利用に任せ、Python ヒープは毎回初期化。各列は 3 回の中央値（最小〜最大）。

| 区間 | cold | warm |
|---|---:|---:|
| ローダー取得から Pyodide 起動まで ms | 1,627（1,549〜1,671） | 817（813〜819） |
| 依存取得・micropip インストール ms | 5,490（5,318〜5,817） | 4,745（4,428〜4,753） |
| 上記のうちリソース取得中 ms | 4,170（4,095〜4,603） | 3,355（3,032〜3,372） |
| Moto import と 3 WSGI 初期化 ms | 1,324（1,274〜1,540） | 1,353（1,280〜1,412） |
| SDK 準備から初回 API 応答 ms | 151（148〜173） | 145（142〜154） |
| ナビゲーションから初回応答 ms | 8,856（8,481〜9,031） | 7,111（6,703〜7,167） |
| ページ全体の転送量 byte | 41,418,422（41,418,363〜41,418,430） | 25,433,367（25,433,236〜25,433,411） |

ナビゲーションは performance.now() の原点から計り、HTML・JS の読込も含む。各段階の中央値は個別に算出した。転送量は CDP Network.loadingFinished.encodedDataLength の合計でキャッシュヒットを除外。Vite のローカル転送も含む。cold 2 回目はローカル 4.80 MB、jsDelivr 8.66 MB、PyPI 1.63 MB、files.pythonhosted.org 26.33 MB。warm 2 回目はキャッシュ 78 件でも同ホストから 25.43 MB を再取得した。ホスト別の内訳は JSON に保存した。

**主因は依存の取得を含むインストール**。Resource Timing の取得開始〜終了と install の重なりを並列分を二重計上せず合算した。待ち時間やキャッシュ読み込みも含むため純粋な回線時間とは区別する。warm でもこの区間が import の約 2.5 倍ある。まず wheel を版・ハッシュ固定で同一オリジンに配置し、Cache Storage からの再利用を測る。UI を先に表示し、起動段階と再試行を見せる。実配信の圧縮率、低速端末、オフライン、別ブラウザは未測定。

## AWS Emulator RPM の確認

[src/emulator/Dockerfile](../src/emulator/Dockerfile) は Amazon Linux 2023 minimal に downloads.aws.com の LTS RPM を入れ、非 root で aws-emulator を実行する。dockerCommands.ts は arm64 を aarch64、x64 を x86_64 に対応させる。既存イメージから一時コンテナだけを起動した。

```sh
docker run --rm --entrypoint sh kumuzu-aws-emulator -c 'rpm -q aws-emulator; rpm -ql aws-emulator; ls -l /usr/bin/aws-emulator; ldd /usr/bin/aws-emulator'
docker run --rm --entrypoint cat kumuzu-aws-emulator /usr/bin/aws-emulator | head -c 65536 | file -
```

- rpm は aws-emulator-1.0.1046-1.aarch64。収録物は THIRD_PARTY_LICENSES、/opt/aws-emulator/bin/aws-emulator とそこを指す /usr/bin/aws-emulator のみ。
- コンテナに file が無いため先頭 64 KiB をホストで判定。ELF 64-bit LSB shared object, ARM aarch64, dynamically linked。先頭だけ読むため後続の broken pipe と section headers 欠落表示は想定内。
- ldd は /lib/ld-linux-aarch64.so.1、libm、libpthread、libc、libdl を解決した。Linux のネイティブ実行形式で、RPM に再コンパイル用ソースも WASM も無い。ブラウザへの直接ロードはできず、CPU と Linux 環境のエミュレーションまで導入する案は今回の範囲では非現実的。ソースの一般公開状況や再配布権はこの検査から断定しない。

## SDK と互換性

[src/runner/emulatorGateway.ts](../src/runner/emulatorGateway.ts) と [emulatorWorldBossStore.ts](../src/runner/worldBoss/emulatorWorldBossStore.ts) が全発行箇所。scripts 配下は起動管理や検証で既存処理を使い、独自の SDK コマンドはない。既存の [「最後の一撃は誰のもの？」の事前調査](world-boss-emulator-verification.md) にある単独の UpdateItem は現行 runner では使わない。[probe.ts](../verify/browser-aws/probe.ts) の合格は記載した入力での結果を指す。

| サービス・コマンド | 現行の入力・意味 | Chromium の確認結果 |
|---|---|---|
| SQS CreateQueue | QueueName、任意の Attributes.VisibilityTimeout（集計用 5 秒） | 合格、URL 取得 |
| GetQueueAttributes | QueueUrl、AttributeNames=[QueueArn] | 合格、ARN 取得 |
| SetQueueAttributes | QueueUrl、Attributes.Policy。SNS からの sqs:SendMessage を aws:SourceArn の ArnEquals で制限、許可ゼロは空文字 | 設定・解除 API 合格、強制に差分あり |
| SendMessage | QueueUrl、MessageBody | 合格、ID 取得 |
| ReceiveMessage | QueueUrl、最大 10。注文は 1 秒、集計は 5 秒と abortSignal | 合格、直接送信、5 秒指定の既着通知、空の 1 秒待ち。中断は未対応 |
| DeleteMessage | QueueUrl、受信時の ReceiptHandle | 合格、直接・通知の両方 |
| DeleteQueue | QueueUrl。既存処理は QueueDoesNotExist を許容 | 合格、存在するキューの削除 |
| SNS CreateTopic | Name | 合格、ARN 取得 |
| Subscribe | TopicArn、Protocol=sqs、Endpoint=QueueArn、ReturnSubscriptionArn=true | 合格、購読 ARN 取得 |
| ListSubscriptionsByTopic | TopicArn のみ、先頭ページを使用 | 合格、Endpoint 照合 |
| Publish | TopicArn、Message | 合格、SQS で observeMessage が本文・発行 ID・トピックを復元 |
| Unsubscribe | SubscriptionArn | 合格、再一覧で消失 |
| DynamoDB CreateTable | runId HASH、itemId RANGE、両方 S、PAY_PER_REQUEST。既存なら ResourceInUseException を許容 | 合格、新規作成 |
| DescribeTable | TableName、ACTIVE まで 50 ms 間隔、最大 400 回 | 合格、ACTIVE |
| PutItem | TableName、初期ボス Item、attribute_not_exists(itemId) | 合格、重複時 ConditionalCheckFailedException |
| GetItem | TableName、複合 Key、ConsistentRead=true | 合格、HP と削除後の不在 |
| TransactWriteItems | 下記の 2 操作を一括確定 | 合格、命中・討伐後・重複・旧版 |
| Query | TableName、#runId = :runId、名前・S 値の置換、ConsistentRead=true、LastEvaluatedKey を ExclusiveStartKey に渡す | 合格、1 ページで 3 件と HP0・勝者を確認 |
| DeleteItem | TableName、runId と itemId の Key。終了時は Query 結果ごとに実行 | 合格、ボスを削除し再読出し |

[verdictTransaction.ts](../src/runner/worldBoss/verdictTransaction.ts) と judgeAttack をそのまま使用。先頭は `#stateVersion = :judgedStateVersion` 付きのボス Update（SET で HP・版・勝者などを設定）、討伐後は ConditionCheck。次は未登録条件付きの攻撃結果 Put。両方に ReturnValuesOnConditionCheckFailure=ALL_OLD。TransactionCanceledException の CancellationReasons を実際の readCancellation に渡し、同一攻撃の再送は alreadyRecorded、別 ID の旧版は bossChanged になった。旧値の有無自体は未検査。runner は結果側の条件失敗を優先し、旧値が無ければ GetItem、競合は再判定（最大 8 回）。並行競合、TransactionConflictException、ページング、不可視期間後の再配送は別途契約試験が必要。

**差分の再現**。購読中に Policy を空文字にして再発行し、待ち時間 0 で受信すると通知が届いた。[Docker 実測](emulator-verification.md) と [gateway_contract.ts](../test/gateway_contract.ts) の許可取消契約に反する。API の受付成功と配送制限を分けて画面に DIFF と記録した。ブラウザ版では許可と購読を別々に記録し、Moto で有効にする購読を両者の積集合に限定する案を契約試験で検証する。単純な購読解除だけでは一覧と再許可時の意味が変わる。

## HTTP 境界と移植先

[app.ts](../src/runner/app.ts) と worldBoss の routes、experimentRoutes、terminalRoutes、workerRoutes、notificationRoutes を展開した一覧。各セルは接頭辞に足すパス。計 27 経路。

| 接頭辞 | GET | POST |
|---|---|---|
| /api | /health、/emulator、/runs | /design/apply、/runs/input、/runs/receive |
| /api/world-boss | /runs | /runs |
| /api/world-boss/runs/:runId | /confirmed、/observations | /reruns、/attacks、/end |
| /api/world-boss/runs/:runId/experiment | 接頭辞そのもの、/worker、/notifications | /holds、/presses、/releases、/decisive-resends、/procedure、/terminal-refreshes、/confirmed-state-reads、/worker/stop、/worker/resume、/notifications/holds、/notifications/releases |

1. **画面**。runnerClient.ts は GET/JSON POST、30 秒の AbortSignal.timeout、HTTP エラーと Zod 検証を担当する。useExecutionEnvironment.ts は即時と 4 秒間隔で /api/emulator を読み checking、ready、emulatorDown、runnerDown を区別。Docker は Vite → 127.0.0.1:8787 のまま。ブラウザでは transport を注入し Hono の app.fetch に Request を渡す。400・404・409 と業務上の失敗レスポンスを保存し、起動待ちは通常 API のタイムアウトから分離する。
2. **実行部**。main.ts の @hono/node-server、import.meta.dirname、node:path、node:crypto、node:timers/promises を Node 側に閉じ込める。ブラウザは crypto.randomUUID、Date、キャンセル可能な setTimeout を注入。app.ts、runManager.ts、emulatorUnreachableError.ts も node:path を含む location.ts から定数を読むので endpoint と再試行案内を環境別にする。Docker の health.ts は node:https、Buffer、CA ファイルを使い、emulatorConnection.ts は fs で起動ごとの CA と認証情報を読み、固定ループバック、us-east-1、試行 1 回、接続 2 秒・要求 10 秒。これらと scripts/emulator.ts の child_process はブラウザに持ち込まない。
3. **実行状態**。タブ単位の runner が履歴・registry・観測・実験手順を保持し、専用 Web Worker 一つに Moto 3 サービスを同居させる。SDK の共通操作をクライアント生成と切り離し、handler から要求 ID 付きで Worker へ渡す。ブラウザでの実 AWS やローカル runner への自動切替は行わない。Worker 喪失時は未解決要求を失敗させ、復旧時は新しい世代に分離する。
4. **注文配送**。provisioning/applyDesign はノード作成、ポリシー、購読、不要購読解除の順。runs/executeRun は入力・受信直前にも再反映し、失敗時は送らず履歴に構成と失敗を残す。注文受信は削除を伴う。[PoC 受け入れ](poc-acceptance.md) と同様に受付後も受信までは未確認とする。
5. **「最後の一撃は誰のもの？」**。固定テーブル kumuzu-world-boss は runId で区切る。experimentRig は手順と直前の観測番号を保持し、holdGate が同時解放、procedureRunner が観測待ちを扱う（既定 10 秒、observationWaiters のタイマーを解除）。asyncPath は実行別キューを作り、tallyWorker は順に確定し成功後に削除、読めない本文は破棄、確定失敗は再配送、受信失敗は 1 秒後に再試行。同期 WSGI の長い受信は同じ Worker の送信・停止も塞ぐ。待ち時間 0 の SDK 受信を JS で期限まで間隔を空けて繰り返し、中断時は未受信分だけ止める。受信済みの確定・削除を待って止める。
6. **通知と比較**。notificationDelivery は確定状態の変化を端末ごとに観測し、保留中は notificationHold が後で解放する。これは runner 内処理で SNS を使わない。古い版で表示を巻き戻さない。rerun は再現可否と環境を確認してから元の実行を終了し、新 ID に手順を流す。終了時にワーカー、キュー、DB 項目を片付け、比較用の観測を保持する。

## 検証範囲

[verify-kumuzu](../.cursor/skills/verify-kumuzu/SKILL.md) を両モードで実行。標準名の Docker コンテナは既に別作業で使用中で、現 worktree の証明書が無く通常の start は失敗した。既存コンテナを維持し、作業ツリー内の一時コピーでポート 9397 と専用名だけを変えた。同版イメージで pnpm emulator:start、pnpm dev を通し、購読・受付と未確認・注文 ID 受信の 3 枚を docker-1797116205698 に、Moto 画面を moto-1797116322372 に保存した。検証専用コンテナと開発サーバは停止済み。

次の比較基準は [「最後の一撃は誰のもの？」仕様 §5](world-boss.md)、[受け入れ記録](world-boss-acceptance.md)、test/integration の acceptance（E1・E2・同期 E3・E5・証明書欠落で代替した E6）、async_path（E3）、notification（E4）、rerun、sync_attack、experiment、emulator_store および test/world_boss_store_contract.ts。ブラウザ E6 は Worker 障害を使う。[人による試遊](world-boss-playtest.md) と今回の自動確認は別に扱う。
