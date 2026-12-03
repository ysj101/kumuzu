# 開発基盤（Issue #1）

## 方針

- pnpm の単一パッケージ。画面・ローカル実行部・共有の純粋関数を `src/web` / `src/runner` / `src/domain` に分ける
- ローカル実行部とテストは Node.js の型除去でそのまま実行する（ビルド工程を挟まない）。そのため import は `.ts` 拡張子付き、構文は消去可能なものに限る（`erasableSyntaxOnly`）
- 画面は Vite の開発サーバーから `/api` を実行部へ中継する。ブラウザは実行部の所在を知らない
- 実行部は `127.0.0.1` にだけ待ち受ける
- テストは `node:test`。`test/test_*.ts`
- `as` による型アサーションは lint で禁止する

## 確認

`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`、および `pnpm dev` で開いた画面に疎通表示が出ること。
