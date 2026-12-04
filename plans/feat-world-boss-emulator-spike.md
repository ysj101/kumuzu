# 世界ボス戦：AWS Emulator の互換性確認（Issue #24）

## 方針

- 確認は繰り返し実行できる 1 つのコマンド（`pnpm emulator:verify-world-boss`）にする。観察した結果を表で出力し、想定と違う観察があれば失敗で終わる
- `pnpm emulator:start` のコンテナは署名を検証し、他の作業と共用する。確認は、同じイメージから別の名前・別の口で起動した、署名検証を切ったコンテナに対して行い、終わったら止める。そのために `src/emulator/dockerCommands.ts` の引数の組み立てに、対象のコンテナを渡せるようにする（渡さなければ今までと同じ）
- DynamoDB の SDK は入れず、API を HTTP で直接呼ぶ。SDK・署名ありの経路はローカル実行管理（T03）で確かめる
- 要求の組み立て、応答の読み取り、結果の整形は純粋関数（`scripts/worldBossSpike/`）にしてテストする。エミュレーターを呼ぶ部分は呼び出し関数を受け取る
- 競合は、新しい `runId` で繰り返し、同時に送る人数も変えて確かめる。回数と人数は定数に置く
- 順序を固定の待機で作らない。テーブルの状態は `DescribeTable` の問い合わせ、再配信は待ち受けつきの `ReceiveMessage` の繰り返しで待つ
- ローカル実行部（`src/runner/`）には組み込まない

## 決めること

参照構成（同期・非同期）のデータ更新に使う API と、実行ごとの分離の方式。結果は `docs/world-boss-emulator-verification.md`。

## 確認

- `pnpm emulator:verify-world-boss` を繰り返し実行し、毎回成功すること
- 攻撃結果の保存の条件をわざと壊すと、同じコマンドが失敗で終わること
- `pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm build`
