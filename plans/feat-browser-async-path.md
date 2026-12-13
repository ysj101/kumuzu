# 集計ワーカーの待ち受けを中断可能にする（#58 / B11）

## 範囲

- ブラウザ内の窓口の受信を、待たない受信の繰り返しにする（`pollingReceiveGateway.ts`）。期限まで短い間隔を空け、中断されたら次の受信を送らずに失敗する
- 実行別の SQS、停止・再開、再配送と終了処理は既存の非同期経路をそのまま使う。待機はブラウザのタイマー
- 窓口の受信待ちの契約と、非同期経路の結合試験（シナリオに切り出し）を Node の中の Moto に通す

## 対象外

- 通知の保留（B12）

## 確かめ方

- `pnpm test` の `test_polling_receive_gateway`、`pnpm test:moto`、`pnpm test:integration`
- verify-kumuzu の `browser-e3`
