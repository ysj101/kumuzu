# kumuzu

kumuzu（クムズ）は、AWSの設計課題を読み、サービスアイコンで組んだ構成にデータを流して、設計の理由を議論するためのWebアプリの企画です。図上のサービスはローカルのAWS Emulator上のリソースに対応し、参加者は自分が送ったデータの行方を確かめられます。

## 誰のためのアプリか

S3やLambdaの役割を知っていても、「なぜその二つをつなぐのか」「途中で処理が止まったら何が残るのか」を説明するには、自分で設計を試す機会が必要です。kumuzuは、サービスを組み合わせた理由を説明する経験が少ない開発者を対象にしています。

## 一つのお題をどう試すか

> 注文を受け付けたら配送担当に知らせてください。あとから、監査担当にも同じ注文を届ける必要が出てきました。監査側が処理を休んでいる間、配送側は注文を受け取れるでしょうか？

1. **構成を描く。** 最初の要件に合わせてサービスを置き、注文がどこに届くかを予想します。
2. **注文を1件流す。** 注文IDを手がかりに、送信の応答と配送側の受信結果を確認します。
3. **追加要件を試す。** 監査側への渡し方を考えて構成を変更し、もう一度注文を送ります。配送側で受け取ったあと、監査側でも同じ注文IDを受け取れるか確かめます。
4. **選んだ理由を話す。** どの観察が自分の予想を裏づけたか、どんな条件なら別の構成を選ぶかを説明します。

一人なら、自分の予想と実行結果を見比べながら学べます。二人なら、技術面接や設計レビューで同じ構成を見ながら「次は何を変えて試す？」と議論できます。お題の要件と達成判断は出題するユーザーやAIが担い、kumuzuは判断に使える構成・入力・実行結果を示します。

## 現在地

注文配送のお題を、SQS キューと SNS トピックで試せる PoC があります。収録お題と対応サービスを広げるかどうかは、これを使って検討します。合意済みの要件、画面の操作案、PoC で決めたことは [仕様書](spec.md) に、PoC の動作確認の結果は [docs/poc-acceptance.md](docs/poc-acceptance.md) にまとめています。

## PoC を試す

前提：Node.js 24 以降、pnpm、Docker。

```bash
pnpm install
pnpm emulator:start   # AWS Emulator をコンテナで起動（初回はイメージのビルドで時間がかかる）
pnpm dev              # 画面とローカル実行部を起動
```

ブラウザで http://127.0.0.1:5173 を開き、次の順に試します。

1. **お題を開く。** 「注文を配送担当に知らせる」を選びます。要件は左の列に出たままになります。
2. **最初の構成を描く。** 上に並ぶ「SNS トピック」「SQS キュー」のアイコンを押して要素を置き、名前を `orders`、`shipping` に変えます（Enter で確定）。トピックの「つなぐ」→ キューの「ここへつなぐ」で接続します。枠が実線になり「利用可能」と出れば、エミュレーター上にリソースができています。
3. **注文を 1 件流す。** 右の列の「入力を流す」で入力先に `orders` を選び、「トピックへ発行」を押します。履歴には「API が受け付けた」と出ますが、`shipping` はまだ「未確認」です。「受信して調べる」を押すと、届いた注文 ID が表示されます。
4. **追加要件を試す。** 左の列の「追加要件を開く」を読み、キューをもう 1 個置いて `audit` と名付け、`orders` からつなぎます。もう一度発行し、`shipping` だけを調べます。`shipping` には注文 ID が出て、`audit` は「未確認」のまま残ります。続けて `audit` を調べると、同じ注文 ID を受信できます。
5. **見比べる。** 実行履歴の各行の「…構成で実行」を開くと、その入力を流したときの構成が読めます。構成を変える前の行は「現在とは別の構成で実行」と表示されます。

試せること：

- キュー → キューのように実行できない接続は、理由が表示されて線が引かれません。
- `pnpm emulator:stop` で止めてから操作すると、接続失敗と起動コマンドが表示され、成功の表示は出ません。`pnpm emulator:start` で戻ります。
- キューへ直接送る構成（トピックを置かない）と比べられます。入力先にキューを選ぶと「キューへ送信」になります。

知っておくこと：

- 受信はメッセージをキューから取り除きます。同じキューをもう一度調べても現れません。
- 名前を変える、図から外す、といった操作では、エミュレーター上のリソースは削除されません。`pnpm emulator:stop` ですべて消えます。
- 構成はページの再読み込みで、実行履歴は `pnpm dev` の再起動で消えます。

終わるときは `pnpm dev` を Ctrl+C で止め、`pnpm emulator:stop` を実行します。

## 開発

```bash
pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

画面は `src/web`、ローカル実行部は `src/runner`、両方が使う純粋関数は `src/domain` にあります。ブラウザは実行部の API だけを呼び、エミュレーターの認証情報は実行部だけが読みます。

サービスの絵は [AWS アーキテクチャアイコン](https://aws.amazon.com/jp/architecture/icons/) の配布物 `Icon-package_01302026` に含まれるサービスアイコンです。`src/web/design/icons/` に、配布物のファイルを加工せず同じファイル名で置いています。

AWS Emulator はコンテナで動かします。証明書と認証情報は `.kumuzu/emulator/` に書き出され、利用統計の送信は切って起動します。

```bash
pnpm emulator:start    # https://127.0.0.1:9297 で起動
pnpm emulator:status
pnpm emulator:stop     # 停止。エミュレーター上のリソースは消える
```

エミュレーターを使うテストは別のコマンドです。起動してから実行します。

```bash
pnpm emulator:start && pnpm test:integration
```

対象バージョンで確認した連携は [docs/emulator-verification.md](docs/emulator-verification.md) にあります。世界ボス戦のお題で使う DynamoDB と SQS の確認（`pnpm emulator:verify-world-boss`）は [docs/world-boss-emulator-verification.md](docs/world-boss-emulator-verification.md) にあります。

世界ボス戦は実装の途中です。お題の一覧から「世界ボス戦、最後の一撃は誰のもの？」を開くと、キャンバスで構成を作れます。端末 2 台、受付、集計ワーカー、通知配送は教材が提供するローカル処理で、最初から図にあります。パレットから DynamoDB テーブルと SQS キューを置き、「つなぐ」→「ここへつなぐ」で線を引くと、線に操作名（「攻撃を送る」「HP を条件付き更新」など）が付きます。「参照の同期構成を読み込む」「参照の非同期構成を読み込む」で、実行できる構成を読み込めます。図から実行できるのは二つの形です。同期の構成（端末 → 受付「攻撃を送る」、受付 → DynamoDB テーブル「HP を条件付き更新」）では、受付が確定結果を待って応答します。非同期の構成（受付 → SQS キュー「受理した攻撃を格納」、キュー → 集計ワーカー「格納された攻撃を受信」、集計ワーカー → DynamoDB テーブル「HP を条件付き更新」）では、受付はキューへの登録で「受付済み」を返し、集計ワーカーがキューを読んで確定します。必要な線が欠けていると、どの部品の線が無いかが出て開始できません。同期の線と非同期の線が混ざった図や、キューやテーブルが一つに決まらない図は、理由を示して開始しません。通知と読直しの線は引けますが、「この版ではまだ実行できない」と表示されます。実行を開始すると、その実行の構成は開始時の図に固定され、あとの編集は次の実行に適用されます。図の DynamoDB テーブルは、教材の固定のテーブル `kumuzu-world-boss` の、その実行ID の項目に対応します。図の SQS キューは、その実行のためだけに作るキュー `kumuzu-world-boss-<実行ID>` に対応し、実行の終了で消します。非同期の構成の実行では、「集計ワーカー」の区画で集計ワーカーを停止・再開できます（実験装置の操作です）。停止中に攻撃すると、応答は受付済みで、確定状態は変わりません。再開すると、キューに残っていた攻撃が確定します。同期の構成の実行では、停止と再開は適用不能と表示されます。端末の表示や入力の保留を扱う画面はまだありません。DynamoDB のアイコンは未配置で、文字だけの仮の表示です。

ローカル実行部には、実行ごとに分かれたボスの状態を扱う API があります（開始 `POST /api/world-boss/runs`、確定状態の読出し `GET /api/world-boss/runs/<runId>/confirmed`、終了 `POST /api/world-boss/runs/<runId>/end`）。開始の依頼には初期HP と構成（省くと参照の同期構成）を渡し、構成から実行先を解決できなければ、実行を作らずに問題の一覧を返します。攻撃は `POST /api/world-boss/runs/<runId>/attacks` で送ります。同期の構成の実行では確定結果を待って応答が返り、非同期の構成の実行ではキューへ登録できた時点で受付済み（SQS の `MessageId` つき）が返ります。受付、キューへの登録、確定の観測記録は `GET /api/world-boss/runs/<runId>/observations` で読めます。依頼と応答の形は `src/domain/worldBoss/run.ts` と `src/domain/worldBoss/attackSubmission.ts` に、構成の形は `src/domain/worldBoss/configuration.ts` にあります。

押した順と受付に届く順を入れ替える実験装置の API は `/api/world-boss/runs/<runId>/experiment` の下にあります。保留を仕掛ける `POST …/holds`、押下 `POST …/presses`（保留が効いていれば受付に届けずに止めます）、解放と同時解放 `POST …/releases`、決定打の再送 `POST …/decisive-resends`、手順をまとめて実行 `POST …/procedure`、実行した手順と観測記録の読出し `GET …/experiment`、集計ワーカーの状態の読出し `GET …/worker`、停止 `POST …/worker/stop`、再開 `POST …/worker/resume`。停止のあとは、再開するまで集計ワーカーはキューを受信しません。依頼と応答の形は `src/domain/worldBoss/experimentControl.ts` に、設計は [plans/feat-world-boss-experiment-control.md](plans/feat-world-boss-experiment-control.md) と [plans/feat-world-boss-async-path.md](plans/feat-world-boss-async-path.md) にあります。

## 参考

- ローカル実行基盤の仕組みについては、[AWS Emulatorの公式解説](https://aws.amazon.com/jp/blogs/news/test-your-applications-against-aws-locally-with-aws-emulator/)。
- 図を操作しながら設計上の概念を学ぶ体験の参考は、[Designed to Scale](https://designed-to-scale.vercel.app/#/vertical-horizontal/1)。
