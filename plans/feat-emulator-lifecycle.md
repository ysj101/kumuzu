# AWS Emulator の起動・停止と実機確認（Issue #2）

## 方針

- 公式手順どおり、配布パッケージを入れたイメージをローカルでビルドして Docker で動かす（配布済みイメージは無い）
- エミュレーターが書き出す証明書・認証情報は `.kumuzu/emulator/`（git の無視対象）に置く。公式手順の `~/.aws/emulator` は使わない
- 公開先は `127.0.0.1` だけ。利用統計は切る
- docker の引数の組み立ては純粋関数（`src/emulator/dockerCommands.ts`）にしてテストし、実行は `scripts/emulator.ts` が持つ
- ヘルスチェックは、エミュレーターが起動ごとに作り直す証明書を信頼して呼ぶ。実行部（Issue #4）からも同じ関数を使う

## 確認

`pnpm emulator:start` → `emulator:status` → `emulator:stop` を実機で実行する。注文配送お題に必要な連携の確認結果は `docs/emulator-verification.md`。
