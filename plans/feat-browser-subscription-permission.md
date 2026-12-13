# SNS の購読と SQS の許可を独立して反映する（#54 / B07）

## 範囲

- ブラウザ内の窓口（`createPermissionAwareGateway`）が許可と購読を別々に覚え、両方そろった組にだけ Moto の購読を張る。どの組を張る・外すかは `subscriptionReconciliation.ts` の純粋関数
- 購読の一覧と ARN は参加者がつないだものを返し、許可の有無で変えない。多対多、再反映、解除を扱う
- 窓口の契約試験を「同時に進む受信待ち」とそれ以外に分け、それ以外を Node の中の Moto（`pnpm test:moto`）に通す

## 対象外

- 任意の IAM ポリシーの評価
- 受信待ちの中断（B11）

## 確かめ方

- `pnpm test:moto`（包む前の Moto が落ちる試験も含む）、`pnpm test` の `test_subscription_reconciliation`
- verify-kumuzu の `revoke`
