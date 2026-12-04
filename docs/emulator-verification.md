# AWS Emulator の実機確認（注文配送お題）

spec.md §6-1「実機で一連の入出力を確認してから採用する」の記録。確認した版は `docker run --rm --entrypoint aws-emulator kumuzu-aws-emulator -v` で表示できる。確認時は 1.0.1036（2026-12-03 公開）。

## 確認方法

`pnpm emulator:start` と同じ構成のコンテナに対し、SQS（AWS JSON プロトコル）と SNS（Query プロトコル）の API を HTTP で直接呼んだ。この確認は署名検証を切った状態（`--auth off`）で行った。

AWS SDK 経由・署名ありの経路は `pnpm emulator:start && pnpm test:integration` で確認できる。下の表のうち SDK で繰り返し確かめている内容は `test/gateway_contract.ts` にある。加えて、キューポリシーを空にすると購読が残っていても届かなくなること、1 つのキューに複数のトピックを許可できることを確認している。

## 観察したこと

| 操作 | 観察した結果 |
|---|---|
| 同じ名前で `CreateQueue` を 2 回 | 同じ QueueUrl が返る。キューは増えない |
| 同じ名前で `CreateTopic` を 2 回 | 同じ TopicArn が返る |
| 配送キューへ `SendMessage` → 配送キューを `ReceiveMessage` | 送った本文を受信する |
| 上の直後に監査キューを `ReceiveMessage` | 何も受信しない（別のキューに混ざらない） |
| トピックに 2 つのキューを `Subscribe`（同じ組をもう一度） | 2 回目は 1 回目と同じ SubscriptionArn が返る。購読は増えない |
| キューポリシー無しで `Publish` | `Publish` は成功して MessageId を返すが、どちらのキューにも届かない。エミュレーターのログに「キューポリシーが送信を許可していないので通知を保留した」旨の警告が出る |
| 各キューに「このトピックからの `sqs:SendMessage` を許可する」ポリシーを設定して `Publish` | 両方のキューで同じ MessageId の通知を受信する。本文は SNS の通知形式の JSON で、発行した内容は `Message` に入る |
| 片方の購読を `Unsubscribe` して `Publish` | 購読を残したキューだけが受信する |
| 受信したメッセージを `DeleteMessage` してからもう一度受信 | 何も受信しない |
| 存在しないキューへ `SendMessage` | `QueueDoesNotExist` のエラーが返る |

## お題にとっての意味

- 「SQS への直接送信」と「SNS から複数キューへの配信」を比べるお題は、この版で成立する
- **発行の成功と下流への到達が食い違う場面を実際に作れる**（キューポリシーが無い場合）。spec.md §3「API の受付成功だけを根拠に後続処理の完了を表示しない」が必要な理由の実例になる
- 作成と購読は繰り返しても重複しないので、反映の再試行に使える

## 確認していないこと

- 配信までの遅延の上限（確認した範囲では `Publish` 直後の受信で届いていた）
- raw message delivery、FIFO、デッドレターキュー、Lambda 連携（Lambda のイベントソースマッピングは公式リポジトリの既知の不具合一覧に載っている）
- Linux と Windows での起動（macOS + colima でだけ実行した）
