<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/readme/hero-mobile-dark.svg">
  <source media="(max-width: 600px)" srcset="docs/readme/hero-mobile-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
  <img src="docs/readme/hero-light.svg" alt="kumuzu（クムズ）— 組んで、動かす。設計がわかる。SNSから配送・監査のSQSキューに注文を届ける例" width="100%">
</picture>

<p align="center">
  <strong>kumuzu（クムズ）は、AWSの構成を自分で設計し、動かして試せる練習アプリです。</strong><br>
  AWSアカウントもインストールも不要です。
</p>

<p align="center">
  <a href="https://ysj101.github.io/kumuzu/"><img src="docs/readme/start.svg" width="252" alt="ブラウザで始める"></a>
</p>

## <img src="docs/readme/play.svg" alt="" width="30" align="absmiddle"> 遊び方

[注文入門の第1問「はじめての注文」](https://ysj101.github.io/kumuzu/challenges/orders/guide/) から始めましょう。全3問を通して、前の問題で作った構成図を引き継げます。お手本があるのは第1問だけです。

1. **注文を保存する（EC2・RDS）**　EC2とRDSのアイコンを置き、お客さん → Webサーバー（EC2）→ 注文DB（RDS）の順につなぎます。「注文する」を押し、最後に受け付けた注文IDで「注文を照会する」を押します。
2. **不在の配送担当に届ける（SQS）**　「配送担当に直接知らせる」を試してから、構成にSQSキューを加えます。不在中に「キューへ送信」を押し、「配送の受信を再開」を押してから、注文を取り出せるか確かめます。
3. **配送と監査の両方に届ける（SNS・SQS）**　SNSトピックと担当ごとのSQSキューを使います。監査の受信を止めたまま注文を発行し、配送で受信してから、監査を再開して同じ注文を受け取れるか確かめます。

アイコンはクリックまたはドラッグで配置できます。線を引くには、送り元の「つなぐ」、送り先の「ここへつなぐ」の順に押してください。相手を選ぶ前に Esc キーを押すと、接続を中断できます。

### ターミナルで注文を追う

画面下の「ターミナルを開く」を押します。第1問でWebサーバーまでつなぎ、注文DBをつなぐ前に「注文する」を押してみましょう。

```text
画面内  #1 注文の送信 → 開始
画面内  #1 EC2 注文の受付 → 完了（模擬 POST /orders {"item":"マグカップ","quantity":1}） 0ms
画面内  #1 RDS 注文の保存 → 未接続 0ms
画面内  #1 注文の送信 → 未接続 0ms
```

第1問の「模擬」は、画面内の操作をHTTPの形式で表したものです。外部にリクエストは送りません。

同じ番号の行を追うと、Webサーバーが注文を受け付けたあと、保存先につながらなかったことが分かります。RDSをつないで再度注文し、「注文の保存」が「完了」に変わるか見てみましょう。

### 第3問で送信と受信を確かめる

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/steps-mobile.svg">
  <img src="docs/readme/steps.svg" width="100%" alt="SNSトピックとSQSキューをつなぎ、注文を1件送信し、受信した注文IDを照合する">
</picture>

実行部へのリクエストにはHTTPメソッド、パス、応答コードが表示されます。注文の送受信では、短い注文IDや商品名、数量を確認できます。複数件を受信したときは、件数と先頭の1件を表示します。

「トピックへ発行」を押したあと、ターミナルに「メッセージの送信 → 完了」と出たら、SNSが注文を受け付けたところです。配送と監査の両方に届いたかどうかは、それぞれの受信記録と「達成状況」で確かめます。

## <img src="docs/readme/choices.svg" alt="" width="30" align="absmiddle"> お題を選ぶ

<p align="center">
  <a href="https://ysj101.github.io/kumuzu/challenges/orders/"><img src="docs/readme/challenge-orders.svg" width="48%" alt="注文配送を開く"></a>
  <a href="https://ysj101.github.io/kumuzu/challenges/world-boss/design/"><img src="docs/readme/challenge-world-boss.svg" width="48%" alt="「最後の一撃は誰のもの？」を開く"></a>
  <br>
  <a href="https://ysj101.github.io/kumuzu/challenges/private-database/"><img src="docs/readme/challenge-private-database.svg" width="48%" alt="注文データベースをインターネットから隠すお題を開く"></a>
  <a href="https://ysj101.github.io/kumuzu/challenges/reservation/"><img src="docs/readme/challenge-reservation.svg" width="48%" alt="限定100個の商品の予約販売を開く"></a>
</p>

- **[注文配送](https://ysj101.github.io/kumuzu/challenges/orders/)**　SNSとSQSで、配送と監査の両方に注文を届けるには？
- **[最後の一撃は誰のもの？](https://ysj101.github.io/kumuzu/challenges/world-boss/design/)**　残りHPが1のボスに、2人が同時に攻撃したら？ [対戦例を見る](https://ysj101.github.io/kumuzu/challenges/world-boss/)
- **[注文DBの保護](https://ysj101.github.io/kumuzu/challenges/private-database/)**　Webサーバーからだけデータベースに接続できるようにするには？
- **[限定100個の予約](https://ysj101.github.io/kumuzu/challenges/reservation/)**　残り1個に2人が申し込んだら？ LambdaとDynamoDBをつなぎ、予約の重複と期限後の通知を試そう。

[お題一覧](https://ysj101.github.io/kumuzu/challenges/) からも選べます。URLを共有しても、配置した構成や実行結果は引き継がれません。

## <img src="docs/readme/engine.svg" alt="" width="30" align="absmiddle"> ブラウザで動く仕組み

公開サイトでは、ブラウザ向けに変更した [AWS Emulator](https://github.com/aws/aws-emulator) を WebAssembly（WASM）にビルドし、専用の Web Worker で動かしています。実際のAWSには接続しません。タブを再読み込みすると、実行記録やエミュレーターの状態は消えます。構成図も通常は消えますが、注文DBの保護で通信障害時に図を保存した場合は、再読み込み後にその図を復元できます。

| ターミナルの表示 | 読み取れること |
| --- | --- |
| 画面内 | 注文入門で再現するEC2の受付、RDSの保存・検索、配送担当への直接依頼の結果 |
| 実行部 | ブラウザ内の実行部に依頼した操作の開始、結果、所要時間 |
| wasm | エミュレーターの起動、停止、再試行 |
| sqs・sns・dynamodb・ec2 | エミュレーターへの呼び出しと応答。同じ呼び出しと結果が続くと、1行に回数をまとめます |

「画面内」と「実行部」では、操作ごとに実行番号が付きます。AWSの呼び出しは、バックグラウンドでの受信も含めて別に記録されます。

<details>
<summary>お題ごとの実行内容と達成判定</summary>

「要件の達成状況」には、基本要件と追加要件を分けて、達成・未達成・未確認・評価対象外のいずれかを表示します。判定の根拠や、未確認のときに次に試す操作は、各項目を開いて確認してください。

- **注文入門・注文配送**　注文入門のWebサーバーと注文DBの動作は画面内で再現します。SQSへの送信・受信やSNSへの発行にはエミュレーターを使います。
- **最後の一撃は誰のもの？**　Lambda（受付・集計）とAppSync Eventsの動作はアプリ内で再現し、DynamoDBとSQSはエミュレーターで動かします。
- **限定100個の予約**　実験ごとに在庫、申込、操作の記録をエミュレーターのDynamoDBに保存します。
- **注文DBの保護**　VPCとサブネットの中にEC2を置き、インターネットへの経路と、受け入れる通信の送り元・ポートを設定します。アプリはエミュレーターから読み戻した設定で到達可否を判定します。実際の通信は行いません。

注文DBの保護では、WebとDBの役割が決まると次の3組を自動で確認します。構成や役割を変えると再確認します。

| 送り元 | 送り先 | TCPポート | 達成条件 |
| --- | --- | --- | --- |
| インターネット | Web | 443 | 届く |
| インターネット | DB | 5432 | 届かない |
| Web | DB | 5432 | 届く |

「調べる」を押すと設定を再取得し、所属サブネットや経路表のID、`0.0.0.0/0` からインターネットゲートウェイへの経路の有無とゲートウェイのIDを確認できます。「届くかを確かめる」では、送り元・送り先・ポートを選んで判定の根拠を段階ごとに確認できます。

自由記述の設計メモ、本番の実負荷・実通信、抽選の統計的公平性は採点しません。入力・期待出力・照合時点は [仕様書](spec.md#要件ごとの達成判断) を参照してください。

</details>

## <img src="docs/readme/code.svg" alt="" width="30" align="absmiddle"> 開発者向け

<details>
<summary>起動手順と資料</summary>

### ブラウザ内で実行する

開発には Node.js 26 以上、pnpm 10.30.2 と [WASM のビルド環境](docs/aws-wasm.md) を用意します。初回の静的ビルドで Rust と WASI SDK を取得します。Docker や Python のセットアップは不要です。

```bash
pnpm install --frozen-lockfile
pnpm build:static --base /kumuzu/
pnpm exec playwright install chromium
pnpm test:wasm
pnpm test:browser
pnpm test:static
```

開発サーバーでは配布物を作成後に `pnpm dev:web` を起動し、[ブラウザモード](http://127.0.0.1:5173/?mode=browser) を開きます。

### Docker で実行する

Node.js 26以上、pnpm、Dockerが必要です。[mise](https://mise.jdx.dev/) を使う場合は、`mise.toml` を確認してから `mise trust` と `mise install` を実行してください。

```bash
pnpm install
pnpm emulator:start
pnpm dev
```

[127.0.0.1:5173](http://127.0.0.1:5173/) を開きます。終了時は `Ctrl+C` で開発サーバーを止め、`pnpm emulator:stop` を実行します。

### 課題の依存関係

課題固有のコードは `src/web/<課題ID>/`、`src/domain/<課題ID>/`、`src/runner/<課題ID>/` に置きます。注文入門と注文配送は `orders`、「最後の一撃は誰のもの？」は `worldBoss`、注文データベースをインターネットから隠すお題は `privateDatabase`、予約販売は `reservation` です。同じ課題の別層と共通部品を参照できます。複数の課題で使う処理は各層の直下に切り出します。画面の共通ディレクトリは `web/design`、`web/runtime`、`web/terminal` です。

`pnpm lint` とCIで [課題の境界](scripts/challengeBoundaries.js) を検査します。新しい課題のディレクトリも自動で対象になります。別課題の実装を直接参照したり、共通部品から課題を再公開したりするとエラーになります。課題の登録は `domain/catalog.ts`、画面の切り替えは `web/App.tsx`、APIの登録は `runner/app.ts` に集約します。

### 課題の操作を追加する

各課題の `src/web/<課題ID>/execution.ts` で [challengeExecution](src/web/runnerClient.ts) を呼び出します。[注文の実装例](src/web/orders/execution.ts) と同じように、画面からはこの窓口を使います。操作の開始、完了、失敗、所要時間は [共通の実行処理](src/web/runtime/challengeExecution.ts) が記録します。`pnpm lint` は、課題の画面から直接 `fetch` を呼んだり、ターミナルの実装を読み込んだりするコードを検出します。

```ts
// 実行部に依頼する。HTTP で成功しても処理が失敗する場合は、最後の引数で判定する。
await execution.request("注文の送信", path, schema, input, (r) => r.outcome.status === "failed");

// 画面内で再現する。サービスの処理を返すか await すると、操作と同じ番号で記録される。
execution.simulate("注文の保存", (service) => service("RDS", "書き込み", saveOrder));
```

- `simulate` の処理は `{ ok: true }` または `{ ok: false, reason: "disconnected" }` などを返します。同期処理と非同期処理の両方に対応します。
- 応答の変換までを一つの操作にするには `execute` を使います。履歴の再取得や稼働確認には、実行記録を作らない GET 専用の `read` を使います。
- 操作名とサービス名には固定の名称を使います。入力本文全体、設計メモ、例外の内容は渡しません。操作が完了しても、お題を達成したとは限りません。
- ブラウザ内の AWS 呼び出しは、バックグラウンドの受信も含めて Worker との通信時に別途記録します。Dockerでの実行時は、実行部への依頼を「ローカル」と表示します。Docker内のAWS呼び出しは表示しません。

[仕様書](spec.md) · [ブラウザ向けWASM実行基盤](docs/aws-wasm.md)

</details>

---

[AWS アーキテクチャアイコン](https://aws.amazon.com/jp/architecture/icons/) は Amazon Web Services, Inc. またはその関連会社の著作物・商標です。kumuzu は AWS の公式・提携製品ではありません。
