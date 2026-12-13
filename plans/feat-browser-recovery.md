# 障害からの復旧と構成をまたぐ再実行を通す（#60 / B13）

## 範囲

- ブラウザ内の実行環境に「AWS を止める（障害の再現）」を足す。Worker を破棄し、応答待ちと以後の依頼を「届かない」失敗にする。「再試行」で新しい Worker を起こす
- 窓口の許可と購読の記録を Worker ごとに持ち、新しい Moto へ持ち込まない
- E6 の確認（`outageChecks`）の案内の照らし方を、実行環境の案内（`backend.retryCommand`）にする。通しの流れを `outageFlow.ts` に切り出し、ローカルのスクリプトとブラウザの確認ページの両方から呼ぶ
- 観測記録の「届かない」理由の文言を、実行環境に依らないものに一本化する
- 実行部の世界ボス戦の依存の組み立てを `composeWorldBossDependencies` に切り出す

## 対象外

- ページを閉じた後の復元

## 確かめ方

- `pnpm test` の `test_runtimes`・`test_browser_aws`・`test_world_boss_outage_checks`
- verify-kumuzu の `browser-outage`・`browser-e6`
