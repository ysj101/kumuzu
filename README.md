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

[注文入門](https://ysj101.github.io/kumuzu/challenges/orders/guide/) は全3問です。お手本の構成図は第1問だけに表示します。

1. EC2とRDSのアイコンを配置し、お客さんからWebサーバー、注文DBへとつなぎます。注文を保存したら、注文IDで内容を照会します。途中でも注文を試せます。EC2とRDSの動きは画面内で再現します。
2. 作った構成にSQSを追加します。配送担当が不在の間に直接知らせたときと、キューに依頼を預けたときを比べます。
3. 前の構成を自由に組み替え、SNSで配送担当と監査担当に同じ注文を届けます。

<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/steps-mobile.svg">
  <img src="docs/readme/steps.svg" width="100%" alt="SNSトピックとSQSキューをつなぎ、注文を1件送信し、受信した注文IDを照合する">
</picture>

配送担当に届いたら、次は同じ注文を監査担当にも届けてみましょう。監査側の処理が止まっても、配送側が注文を受け取れる構成を考えます。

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

公開サイトでは、ブラウザ向けに変更した [AWS Emulator](https://github.com/aws/aws-emulator) を WebAssembly（WASM）にビルドし、専用の Web Worker で実行します。実際のAWSには接続しません。タブを再読み込みすると、実行環境の状態は消えます。

「達成状況」では、実行記録をもとに **達成・未達成・未確認・評価対象外** を要件ごとに1行で表示し、項目を開くと根拠を示します。送信の成功だけでは達成になりません。基本要件と追加要件は別々に判定し、未確認の項目は開くと次の操作を示します。構成や入力を変えたら、もう一度実行して確かめてください。

<details>
<summary>学習・評価の対象範囲</summary>

「最後の一撃は誰のもの？」では、Lambda（受付）、Lambda（集計）、AppSync Events、DynamoDB テーブル、SQS キューを選んで構成図を作ります。Lambda と AppSync Events の動作はアプリ内で再現し、DynamoDB と SQS はエミュレーターで動かします。実際の AWS には接続しません。

自由記述の設計メモ、本番の実負荷・実通信、抽選の統計的公平性は採点しません。入力・期待出力・照合時点は [仕様書](spec.md#要件ごとの達成判断) を参照してください。

「注文データベースをインターネットから隠す」では、VPC とサブネットの枠の中に EC2 インスタンスを置き、どのサブネットをインターネットへつなぐかを決め、インターネットの印とサーバーから矢印を引いて受け入れるポートを選びます。「調べる」を押すと、構成をエミュレーターへ反映してから、各サーバーの所属サブネットと、`0.0.0.0/0` からインターネットゲートウェイへの経路があるかを、経路表とインターネットゲートウェイの ID を添えて示します。「届くかを確かめる」では、送り元・送り先・ポートを選ぶと、届くかどうかを段ごとの根拠と一緒に示します。どちらもエミュレーターから読み戻した設定から判断した結果で、通信は流しません。 「達成状況」では経路とは別に、インターネット→Web:443（届く）、インターネット→DB:5432（届かない）、Web→DB:5432（届く）を判定します。Web と DB の役割が決まると3組を自動で確認します。構成や役割を変えると再確認します。「調べる」でも再実行できます。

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

課題固有のコードは `src/web/<課題ID>/`、`src/domain/<課題ID>/`、`src/runner/<課題ID>/` に置きます。注文配送は `orders`、「最後の一撃は誰のもの？」は `worldBoss`、注文データベースをインターネットから隠すお題は `privateDatabase`、予約販売は `reservation` です。同じ課題の別層と共通部品を参照できます。複数の課題で使う処理は各層の直下に切り出します。画面の共通ディレクトリは `web/design`、`web/runtime`、`web/terminal` です。

`pnpm lint` とCIで [課題の境界](scripts/challengeBoundaries.js) を検査します。新しい課題のディレクトリも自動で対象になります。別課題の実装を直接参照したり、共通部品から課題を再公開したりするとエラーになります。課題の登録は `domain/catalog.ts`、画面の切り替えは `web/App.tsx`、APIの登録は `runner/app.ts` に集約します。

### 課題の操作を追加する

各課題の `execution.ts` で `challengeExecution("課題ID")` を作ります。画面からはこの窓口を使います。開始、完了、失敗、所要時間は自動で記録されます。

```ts
// 実行部に依頼する。HTTP で成功しても処理が失敗する場合は、最後の引数で判定する。
await execution.request("注文の送信", path, schema, input, (r) => r.outcome.status === "failed");

// 画面内で再現する。サービスの処理を返すか await すると、操作と同じ番号で記録される。
execution.simulate("注文の保存", (service) => service("RDS", "書き込み", saveOrder));
```

- `simulate` の処理は `{ ok: true }` または `{ ok: false, reason: "disconnected" }` などを返します。同期処理と非同期処理の両方に対応します。
- 応答の変換までを一つの操作にするには `execute` を使います。履歴の再取得や稼働確認には、実行記録を作らない GET 専用の `read` を使います。
- 操作名とサービス名には固定の名称を使います。入力本文、設計メモ、例外の内容は渡しません。操作が完了しても、お題を達成したとは限りません。
- ブラウザ内の AWS 呼び出しは、バックグラウンドの受信も含めて Worker との通信時に別途記録します。ローカルでは実行部の内部の AWS 呼び出しは表示しません。

[仕様書](spec.md) · [ブラウザ向けWASM実行基盤](docs/aws-wasm.md)

</details>

---

[AWS アーキテクチャアイコン](https://aws.amazon.com/jp/architecture/icons/) は Amazon Web Services, Inc. またはその関連会社の著作物・商標です。kumuzu は AWS の公式・提携製品ではありません。
