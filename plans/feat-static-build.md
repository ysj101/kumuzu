# 静的配信用ビルドを検証する（#62 / B15）

## 範囲

- `pnpm build:static`（`vite build --mode static`、`.env.static` でブラウザ内を既定・静的サイト）。サブパスは `--base` で渡す
- お題の入口に、配っている配布物の版とライセンスを出す
- `pnpm test:static`：ビルドした `dist` を同じサブパスで配り、MIME、両お題を開けること、外部への要求が無いこと、再訪で配布物を取り直さないことを Chromium で確かめる

## 対象外

- 公開の操作（B17）

## 確かめ方

- `pnpm build:static --base /kumuzu/ && pnpm test:static`
