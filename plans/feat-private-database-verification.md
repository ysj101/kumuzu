# 注文データベースを隠すお題：EC2 の操作の確認（Issue #131）

## 方針

- 確かめる操作は Issue #131 の一覧（VPC・サブネット・インターネットゲートウェイ・経路表・EC2 インスタンス・タグ）に限る
- 二つの実行環境に同じ契約テスト（`test/ec2_contract.ts`）を通す。ブラウザ版の Moto は `test/moto/test_moto_ec2.ts`、AWS Emulator は `test/integration/test_emulator_ec2.ts`。既存の `test/gateway_contract.ts` と同じ組み立て
- 契約には、二つの環境で同じ結果になることだけを書く。状態の遷移の速さのように環境で違うものは試験で決めつけず、`docs/private-database-verification.md` に差として記録する
- 試験は自分の VPC を作り、終わったら中身ごと消す。後始末は VPC の中を問い合わせて見つけたものを消すので、試験が途中で失敗しても、何度流しても残らない。エミュレーターは終了していないインスタンスのあるサブネットを消させないので、インスタンスは `terminated` を待ってから消す
- SDK は `@aws-sdk/client-ec2` を入れる
- ブラウザ版の受け渡しは、`bridge.py` と `awsServiceSchema` に `ec2` を加える。EC2 は SNS と同じ Query プロトコルなので、`sdkRequestHandler.ts` は変えない
- EC2 の読み込みは重いので、`bridge.py` は EC2 を最初の呼び出しで用意する。SQS・SNS・DynamoDB は今までどおり起動時に用意し、既存のお題の起動を遅くしない
- お題の構成・反映・読み戻し（#132〜#135）には手を付けない

## 決めること

EC2 の操作が二つの実行環境で使えるか、使えない操作と環境の差は何か。結果は `docs/private-database-verification.md`。

## 確認

- `pnpm test:moto` と、`pnpm emulator:start` のあとの `pnpm test:integration` で、EC2 の契約テストが両方で通ること
- 経路表を関連付けるサブネット、範囲外のアドレス、起動するサブネット、関連付けの解除をそれぞれわざと変えると、対応する試験が落ちること
- 試験のあと、エミュレーターに試験の VPC とインスタンスが残らないこと
- `bridge.py` の起動の重さが、EC2 を加える前と変わらないこと
- `pnpm format && pnpm lint && pnpm typecheck && pnpm test`
