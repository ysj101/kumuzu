# ブラウザ内の AWS のターミナル：API 呼び出しを 1 行ずつ流す（#83）

## 範囲

- Worker へ渡す呼び出しを包んで記録する（`src/browserAws/callRecording.ts`）。応答が来なかった呼び出し（停止・中断・起動失敗）も理由つきで残し、失敗はそのまま呼び出し元へ返す
- 要求から操作名と対象を、応答から結果を読む規則は純粋関数に分ける（`awsCallDescription.ts`）
  - 操作名：SQS と DynamoDB は `x-amz-target`、SNS は本文（無ければ問い合わせ文字列）の `Action`
  - 対象：`QueueUrl`・`QueueName`・`TableName`・トランザクションの表・`TopicArn`・購読の ARN・`Name`。購読は `Endpoint` の届け先を添える
  - 結果：状態コード。400 以上は JSON の `__type` か XML の `<Code>` からエラーコード。受信は空振りと受け取れたときがどちらも 200 なので件数を添える
- 同じ呼び出しが同じ結果で続いたら、前の行の回数を増やす（`awsActivity.ts`）。件数やエラーコードが変われば別の行になる

## 扱わないもの

- 要求と応答の本文の表示

## 確かめ方

- `pnpm test`（`test_aws_call_description`、`test_call_recording`、`test_activity_log`、`test_terminal_line`、`test_runtimes`）
- `pnpm test:moto`（`test_moto_call_recording`：Node の中の Moto の実際の応答で、操作名・対象・エラーコード・件数を確かめる）
- `node --test test/browser/test_browser_terminal.ts`（注文配送の呼び出しと、集計ワーカーの受信の繰り返しがまとまること）
