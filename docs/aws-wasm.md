# AWS Emulator のブラウザ版

[aws/aws-emulator の固定コミット](https://github.com/aws/aws-emulator/tree/813af480bf7f16d5418b64e4f5644a74a7da11c5) を、Rust 1.100.0、wasm32-wasip1、WASI SDK 34 でビルドする。Docker 版は公式 RPM 1.0.1046 を使用する。両者のリリースは独立している。

## 構成図から試す

- 注文配送では、「注文する」の「つなぐ」から SNS または SQS を指定する。SNS を使う場合は、SNS から配送用の SQS にもつなぐ。注文を送ってからキューで受信する。配送で受信済みなら監査用キューを足しても配送先を引き継ぐ。最初から候補が複数なら「配送」で選ぶ。追加要件では「監査の受信を停止」を押し、SNS に発行して配送で受信する。「監査の受信を再開」を押して監査でも同じ注文を受信する。停止中も SNS の購読は続く。受信後にキューが空でも、その注文の達成は残る。
- 注文 DB では、初期配置のインターネットから Web の 443 番へ、Web から DB の 5432 番へ矢印を引く。Web と DB が決まると、外部から DB に届かないことも含めて3組を自動確認する。構成や役割の変更後も自動で再確認する。判定は設定の読み戻しに基づく。
- [予約販売](reservation.md)では、申込者 A・B を同じ受付方式につなぎ、設計を記録して申込を実行する。
- 「最後の一撃は誰のもの？」の自由設計では、アオイとレンの端末をそれぞれ受付につなぐ。「対戦例を見る」で直結と SQS 経由を比較した後、「発展課題を開く」で同時攻撃を試せる。

接続しただけでは達成にならない。現在の構成で得た結果を確認する。基本要件に戻ると追加要件の判定は隠れ、記録は残る。

## 手元で再現する

Node 26、pnpm 10.30.2、git、rustup、curl、shasum、tar、CMake とホストのビルドツールがある Linux x86_64 または macOS arm64 で実行する。初回は Rust と WASI SDK の取得、サービスのコンパイルに時間がかかる。

```sh
pnpm install --frozen-lockfile
pnpm wasm:build
pnpm exec playwright install chromium
pnpm test:wasm
pnpm test:browser
pnpm build:static --base /kumuzu/
pnpm test:static
```

開発サーバーは配布物の生成後に `pnpm dev:web` で起動する。実行環境はブラウザ内を選ぶ。起動に失敗しても自動切り替えは行わない。Worker ごとにインメモリの状態を作り、再試行で破棄する。

## 移植範囲

- wasm/prepare.mjs が固定版の通常依存をたどり、サービスと共通処理を含むワークスペースを作る。解決結果は wasm/Cargo.lock で固定する。
- AWS SDK v3 の HTTP 要求を Worker 内で MultiServiceRouter に渡す。4サービスは同一の InMemoryEngine を共有する。署名の検証は公式のインプロセス試験と同様に無効。実アカウントの認証情報は使用しない。
- HTTP リスナー、テレメトリ送信・保存、JSONata 式評価は使用できない。WASI の単一スレッドで動かし、共有メモリや COOP・COEP を要求しない。SQS の待機はメイン側から短い受信を繰り返す。SNS の許可はサービス自身が判定する。
- 注文 DB の結果は読み戻した設定に基づく判定であり、実サーバーへ通信しない。

## 配布時の表示

サービス本体は CC0-1.0、vendor は Apache-2.0。変更内容、原文、NOTICE、依存クレートの表示は wasm/notices.mjs で public/browser-aws/wasm-licenses.txt に集め、WASM と一緒に配布する。JavaScript の WASI 実装は @bjorn3/browser_wasi_shim。外部の移植例のコードやバイナリは同梱しない。

## 比較記録

macOS arm64、同じ開発サーバー設定と Playwright Chromium で、確認ページの初回と同一コンテキストでの再訪を各3回測定した。起動時間はページ読み込み開始から Worker の ready までの中央値。最初の API 処理は含まない。転送量は開発用 JavaScript を含む初回の中央値で、Pages の圧縮転送量とは異なる。

| 実行環境 | 初回 | 再訪 | 初回転送 |
| --- | ---: | ---: | ---: |
| Moto 5.2.7 / Pyodide 0.29.3 | 3242 ms | 3072 ms | 48.02 MB |
| AWS Emulator WASM | 278 ms | 185 ms | 38.66 MB |

WASM 単体は 32,162,107 バイト、gzip -9 で 7,802,835 バイト。再訪時はキャッシュを SHA-256 で照合する。破損時は該当ファイルを再取得する。

Docker 結合試験 70 件とブラウザ用の共通試験で以下を比較した。

- SNS は購読を残して許可を外すと配送を止める。再許可で再開する。購読一覧の順序には依存しない。WASM ではポリシー設定後の同名 CreateQueue が QueueNameExists になるため、属性指定がない場合に既存 URL を引く。
- DynamoDB は ACTIVE を待ってから条件付き書き込みを行う。失敗した取引は部分更新を残さず、決定打の再送は勝者を増やさない。
- EC2 は両方とも外したゲートウェイへの経路を blackhole と返す。WASM の固定版は ReplaceRoute が未実装のため、そのエラーに限り DeleteRoute と CreateRoute で復旧する。この2操作は原子的ではない。作成に失敗した場合は反映失敗を表示し、再反映で再作成する。

## Pages への切り替えと切り戻し

静的サイトの既定は WASM。初めてのチェックアウトでは `pnpm build:static --base /kumuzu/` が配布物を準備する。CI は wasm ディレクトリの内容をキーに、WASM、検証用ダイジェストとライセンス表示をキャッシュする。公開後は次のコマンドで、4題を一つずつ直接開き、WASM 取得の失敗、再試行、操作、再読み込み、再操作を確かめる。失敗の再現はテスト用ブラウザ内だけで行う。

```sh
KUMUZU_PUBLIC_URL=https://ysj101.github.io/kumuzu/ node --test test/static/test_pages_recovery.ts
```

切り戻す場合は、切り替え前の Deploy 成功履歴からコミットを選び、そのコミットに含まれる CI と配布手順で再公開する。現行のワークフローは WASM 固有の処理を含むため、旧版を配る際は Deploy の ref に旧コミットを指定したときに旧版のビルド手順を使う。

### 公開後も開いたままのタブを使う

Deploy は静的サイトのテスト後、main で直前に成功した Deploy の `github-pages` 成果物を取得する。`scripts/retainPagesAssets.ts` が `assets/` のハッシュ付きファイル（JS、CSS、Worker、画像など）と `browser-aws/<SHA-256>.wasm` を版ごとに引き継ぐ。HTML は常に今回のビルドを使う。

- `asset-history.json` の `current` は今回のファイル一覧。`previous` は旧版の一覧と、その版が初めて旧版になった時刻 `retiredAt`（Unix ミリ秒）を持つ。次回以降も時刻を引き継ぎ、24 時間を過ぎた版は次の公開時に除く。公開のない間は削除しない。
- 最新版と旧版の対象ファイルの合計は 512 MiB を目安にする。同じパスは一度だけ数え、最新版は必ず残す。新しい順に調べ、上限を超える版とそれより古い版は引き継がない。現状は WASM が約 31 MiB、JS・CSS などが約 1 MiB。Deploy のログに保持した旧版数と合計バイト数が出る。
- 成果物の保存期間は 7 日。初回や成果物の期限切れ・削除時は警告を出して最新版から始める。履歴のない従来の成果物は 1 版として扱う。取得中にエラーが起きた場合は公開を止める。

注文 DB の反映時に EC2 用ファイルを取得できなければ、まず通信を確認して「再試行」を押す。同じタブの実行環境を使い続けられる。解消しない場合は「図を保存して更新」を押す。構成図、選択した役割、追加要件の表示をこのタブの sessionStorage に保存し、更新後に一度だけ読み取って再反映する。キューのメッセージや DB の実行状態は復元しない。保存できないときは警告を表示し、利用者が選ぶまで更新しない。
