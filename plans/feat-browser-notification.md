# 端末ごとの通知遅延をブラウザで観察する（#59 / B12）

## 範囲

- 確定の更新から端末への通知、端末別の保留と解放、版による古い通知の除外を、ブラウザ内の実行部で通す。実行部の通知配送は既存のもので、SNS のリソースは使わない
- エミュレーター向けの通知の結合試験をシナリオ（`test/world_boss_notification_scenarios.ts`）に切り出し、エミュレーターと Node の中の Moto の両方から呼ぶ

## 確かめ方

- `pnpm test:moto`、`pnpm test:integration`
- verify-kumuzu の `browser-e4`
