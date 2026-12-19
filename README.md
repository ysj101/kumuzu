<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/readme/hero-mobile-dark.svg">
  <source media="(max-width: 600px)" srcset="docs/readme/hero-mobile-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
  <img src="docs/readme/hero-light.svg" alt="kumuzu：注文イベントがSNSから配送・監査のSQSキューへ届く構成例" width="100%">
</picture>

# kumuzu（クムズ）

**クラウド構成図を、動かそう。**

kumuzuは、AWSを触り始めた人のための練習アプリです。画面上でAWSのサービスをつなぎ、送ったデータがどこに届くかを確かめられます。

**[ブラウザで試す →](https://ysj101.github.io/kumuzu/)**

AWSアカウントの登録・インストール不要。ブラウザを開くだけで始められます。

## How it works

| Design | Run | Observe |
| :--- | :--- | :--- |
| お題を選び、AWSサービスを配置・接続する | サンプルデータや条件を指定して実行する | 実行記録から要件を満たすか確かめる |

各お題の「達成状況」には、実行記録を照合した **達成・未達成・未確認・評価対象外** を要件ごとに1行で表示し、項目を開くと根拠を示します。送信の成功だけでは達成になりません。基本・追加要件を分け、未確認の項目は開くと次の操作を示します。構成や入力を変えたら新しい実行で確かめてください。

## Challenges

| お題 | 学べること |
| :--- | :--- |
| **[注文配送](https://ysj101.github.io/kumuzu/challenges/orders/)** | SNS・SQSで配送担当と監査担当へ注文イベントを届ける |
| **[世界ボス戦](https://ysj101.github.io/kumuzu/challenges/world-boss/)** | DynamoDB・SQSで並行処理と結果の確定順を考える |
| **[注文データベースをインターネットから隠す](https://ysj101.github.io/kumuzu/challenges/private-database/)** | VPC・サブネット・EC2の配置、経路、接続許可を考える |

初めての方は **[注文配送ガイド](https://ysj101.github.io/kumuzu/challenges/orders/guide/)** から。SNSからSQSに注文を届けた後、同じ構成で監査担当への配送に挑戦できます。

世界ボス戦は [設計画面](https://ysj101.github.io/kumuzu/challenges/world-boss/design/) からも直接開けます。リンクはお題と画面を示すもので、配置した構成や実行結果は含みません。

## Under the hood

公開サイトでは [AWS Emulator](https://github.com/aws/aws-emulator) をブラウザ向けに変更し、WASMを専用Workerで実行します。実AWSへの接続は不要で、実行環境の状態はタブを再読み込みすると消えます。

<details>
<summary>学習・評価の対象範囲</summary>

自由記述の設計メモ、本番の実負荷・実通信、抽選の統計的公平性は採点しません。入力・期待出力・照合時点は [仕様書](spec.md#要件ごとの達成判断) を参照してください。

「注文データベースをインターネットから隠す」では、VPC とサブネットの枠の中に EC2 インスタンスを置き、どのサブネットをインターネットへつなぐかを決め、インターネットの印とサーバーから矢印を引いて受け入れるポートを選びます。「調べる」を押すと、構成をエミュレーターへ反映してから、各サーバーの所属サブネットと、`0.0.0.0/0` からインターネットゲートウェイへの経路があるかを、経路表とインターネットゲートウェイの ID を添えて示します。「届くかを確かめる」では、送り元・送り先・ポートを選ぶと、届くかどうかを段ごとの根拠と一緒に示します。どちらもエミュレーターから読み戻した設定から判断した結果で、通信は流しません。 「要件ごとの達成状況」では経路とは別に、インターネット→Web:443（届く）、インターネット→DB:5432（届かない）、Web→DB:5432（届く）を判定します。構成を変更したら3組を確かめ直してください。

</details>

<details>
<summary>開発者向けの起動手順と資料</summary>

### ブラウザ内で実行する

公開サイトでは [AWS Emulator](https://github.com/aws/aws-emulator) をブラウザ向けに変更し、専用 Worker で実行します。状態はタブを再読み込みすると消えます。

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

課題固有のコードは `src/web/<課題ID>/`、`src/domain/<課題ID>/`、`src/runner/<課題ID>/` に置きます。注文配送は `orders`、世界ボス戦は `worldBoss`、注文データベースをインターネットから隠すお題は `privateDatabase` です。同じ課題の別層と共通部品を参照できます。複数の課題で使う処理は各層の直下に切り出します。画面の共通ディレクトリは `web/design`、`web/runtime`、`web/terminal` です。

`pnpm lint` とCIで [課題の境界](scripts/challengeBoundaries.js) を検査します。新しい課題のディレクトリも自動で対象になります。別課題の実装を直接参照したり、共通部品から課題を再公開したりするとエラーになります。課題の登録は `domain/catalog.ts`、画面の切り替えは `web/App.tsx`、APIの登録は `runner/app.ts` に集約します。

[仕様書](spec.md) · [ブラウザ向けWASM実行基盤](docs/aws-wasm.md)

</details>

---

[AWS アーキテクチャアイコン](https://aws.amazon.com/jp/architecture/icons/) は Amazon Web Services, Inc. またはその関連会社の著作物・商標です。kumuzu は AWS の公式・提携製品ではありません。
