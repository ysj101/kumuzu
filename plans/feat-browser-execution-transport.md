# 画面の通信先を実行環境ごとに選べるようにする（#49 / B02）

## 範囲

- 画面から実行部への一往復を `RunnerTransport`（`Request` → `Response`）にし、実行環境（`Runtime`）が届け方・状態の読み方・再試行の始め方を持つ
- 実行環境はローカル（`fetch` で `/api` へ）とブラウザ内（準備前はネットワークへ送らずに断る）
- 画面に見せる状態を、確認中・準備中（段階名）・使える・使えない（理由と復旧手段）にまとめる。復旧手段はコマンドか再試行
- 開発時の指定は URL の `?mode=` とビルドの `VITE_KUMUZU_MODE`
- 仕様書 §9 にデータの寿命と実 AWS へ接続しない方針を書く

## 対象外

- ブラウザ内の実行部と Moto の起動（B03・B04）、公開用の切り替え UI（B06）

## 確かめ方

- `pnpm test` の `test_execution_mode`・`test_execution_environment`・`test_runtimes`
- `node .cursor/skills/verify-kumuzu/scripts/drive.ts docker`（従来の起動で注文を流す）
- `node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-mode`（準備中の表示と、`/api`・ローカル実行部への送信が無いこと）
