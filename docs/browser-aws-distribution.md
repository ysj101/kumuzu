# ブラウザ内の AWS Emulator の配布

[ビルドと検証、公開後の確認、切り戻し](aws-wasm.md) を参照。

- `pnpm wasm:build` で固定したソースから配布物を作る。WASM の入力を更新したときは再実行する。
- `pnpm build:static --base /kumuzu/` は配布物が無いときや SHA-256 が一致しないときに再生成する。静的サイトには対象の WASM 1 個とライセンス表示を含める。
- Worker は同一オリジンの `browser-aws/<SHA-256>.wasm` を読み、キャッシュと再取得の両方で内容を検証する。破損時はキャッシュを捨てて取り直す。起動成功後、名前が `kumuzu-browser-aws-` で始まる旧版だけを削除する。
- `pnpm test:browser` で破損と旧版削除を確認する。開発サーバーの起動後に `pnpm browser-aws:measure` で初回と再訪の起動時間と転送量を記録できる。
