# 注文配送をブラウザ内で完結させる（#55 / B08）

## 範囲

- ブラウザ内の実行環境で注文配送（収録お題と貼り付けた要件文の設計）を開けるようにする
- 構成の反映（変更のたびと、入力・受信の直前）、入力と受信、構成つきの履歴は既存の実行部をそのまま使う。窓口は B07 の許可と購読を分けて扱うもの
- 受け入れの流れを verify-kumuzu の `browser-orders` で通し、docs/poc-acceptance.md に記録する

## 対象外

- 永続保存（タブのメモリにだけある）

## 確かめ方

- `node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-orders`（ローカル実行部を止めて）
