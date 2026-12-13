# Hono の実行部をブラウザから呼び出せるようにする（#50 / B03）

## 範囲

- エミュレーターの定数を Node に依存しない `src/emulator/emulatorAddress.ts` に分け、`location.ts` にはファイルの場所だけを残す
- 届かないときの案内（名前・接続先・復旧コマンド）を `AwsBackend` として注入する。`EmulatorUnreachableError` は自分の復旧コマンドを持つ
- SDK の操作をクライアント生成から分ける（`sdkGateway.ts`・`worldBoss/sdkWorldBossStore.ts`）。Docker 版はファイルから設定を読む生成部だけを持つ
- 実行部の組み立てを `composeRunner.ts` にまとめ、ローカル（`main.ts`）とブラウザ内（`browserRunner.ts`）が時刻・ID・待機・health を渡す
- ブラウザ内の実行環境は `app.fetch` を届け方にする。AWS はまだつながないので、AWS を使う操作は届かない失敗になる

## 対象外

- Moto の起動とブラウザ内の AWS への接続（B04・B06）

## 確かめ方

- `pnpm test`（`test_runtimes` にブラウザ内の実行部の応答・400・届かない失敗）
- `pnpm test:integration`（切り出し後も既存の結合試験が通る）
- verify-kumuzu の `browser-runner`（ローカル実行部を止めて確認ページを開く）、`docker-down`、`docker`
