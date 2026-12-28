# ブラウザ版の DynamoDB テーブル作成後の 3 秒待ちをなくす（Issue #347）

AWS Emulator は、テーブル作成から `ACTIVE` になるまでを `STATUS_TRANSITION` の固定時間で表し、作成中の `DescribeTable` はその残り時間だけ眠ってから答える。ブラウザ版は単一スレッドの WASM で要求を 1 件ずつ処理するので、眠っている間は Worker 全体が止まり、ほかの AWS 操作にも答えられない。

## 方針

- **ブラウザ版だけ `STATUS_TRANSITION` をゼロにする。** `wasm/prepare.mjs` の既存の書き換えに加える。Docker 版は公式の配布物なので変わらない
- **書き換える行がちょうど 1 か所に無ければ、ビルドを止める。** 固定コミットを更新したときに、待ちが気づかないまま戻るのを防ぐ。判定は `wasm/replaceOnce.ts` に分ける
- **アプリの `ACTIVE` の確認は残す。** Docker 版と本物の DynamoDB では必要

短い時間を残す案は、短い停止が残るうえ状態の観察にも足りない。起動時に先に作る案は、停止が起動直後へ移るだけなので採らない。

## 影響

同じ定数を使うテーブルの削除、バックアップ、複製の状態変化も、ブラウザ版ではすぐ終わる。今のお題はテーブルの作成だけを使い、作成中の状態は扱わない。

## 確認

- `node --test test/test_replace_once.ts` で、書き換える行が無い、または複数あるときに失敗することを確かめる
- `pnpm test:wasm` で、テーブルを作った直後に、状態を確かめずに書き込めることを確かめる。待ちを戻した WASM では失敗する
- `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm test:browser`、`pnpm build:static --base /kumuzu/`、`pnpm test:static`
- 予約販売と「最後の一撃は誰のもの？」を新しく開き、最初の実行の時間を変更前後の WASM で比べる
