# Moto と SDK ハンドラを専用 Web Worker で起動する（#51 / B04）

## 範囲

- `src/browserAws/awsWorker.ts`：Pyodide を起動し、依存を入れ、Moto の SQS・SNS・DynamoDB の WSGI アプリを一つの Worker に置く。起動段階を知らせ、起動中に届いた依頼は準備完了を待って答える
- `awsWorkerProtocol.ts`：ページと Worker の間の知らせ（要求 ID・応答・失敗・起動段階・準備完了・起動失敗）を Zod で検証する
- `awsWorkerClient.ts`：要求 ID ごとの待ち合わせ。破棄・異常終了・起動失敗で応答待ちの依頼を失敗させ、以後は送らずに断る。取り消しにも対応
- `sdkRequestHandler.ts`：AWS SDK の requestHandler を Worker へ渡す形にする。認証情報は架空の値で、ネットワークへ出ない
- 確認ページ `verify/browser-aws/`

## 対象外

- 製品のシナリオ（注文配送・世界ボス戦）への接続（B06 以降）
- 配布物の版固定と同一オリジン配信（B05）。この段階では spike と同じく jsDelivr と PyPI から取得する

## 確かめ方

- `pnpm test` の `test_aws_worker_client`・`test_sdk_request_handler`
- verify-kumuzu の `aws-worker`
