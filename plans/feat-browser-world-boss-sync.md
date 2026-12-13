# 世界ボス戦の同期攻撃をブラウザ内で確定する（#56 / B09）

## 範囲

- 世界ボス戦をブラウザ内の実行環境で開けるようにする。記録部は Moto の DynamoDB に置く SDK の記録部（B06 で組み立て済み）
- 記録部の契約を Node の中の Moto に通す（`pnpm test:moto`）
- 届かないときの文言を実行環境ごとにする（ブラウザ内では「ブラウザ内の AWS（Moto）」）
- E1 と、終了後の新しい一局を画面で通す

## 対象外

- 実験装置の手順、非同期の経路、通知（B10〜B12）

## 確かめ方

- `pnpm test:moto`、`pnpm test` の `test_world_boss_run_trouble`
- verify-kumuzu の `browser-e1`
