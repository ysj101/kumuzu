# 領域の課題：届くかどうかを読み戻した設定から判断し、AWS Emulator の分析と答え合わせする（Issue #193）

親 Issue #189 の 4/5。#191 の反映で置いたセキュリティグループ・許可・パブリック IP を読み戻し、送り元・送り先・ポートの組について届くかどうかを判断する。主に使われるブラウザ版の Moto には到達性の分析が無いので、kumuzu が読み戻した設定から AWS の決まりに沿って判断し、AWS Emulator の Reachability Analyzer で答え合わせする。

## 方針

- **判断の入力は読み戻しの結果だけ。** `ServerReadBack` の `located` に、パブリック IP・サブネットの VPC・そのサーバーのグループと受信の許可を足し、判断（`src/runner/privateDatabase/reachability.ts`）は構成の EC2 ごとの読み戻しだけを見る純粋関数にした。観察した網をもう一度持ち回らずに済み、判断と読み戻しの境目が一つになる
- **許可の型を領域へ移した。** 読み戻しの結果が許可を持つので、`Ingress` と `IngressSource` は zod の形として `src/domain/privateDatabase/ingress.ts` に置いた。AWS の応答を読む `ingressOfPermissions` と、差を出す `hasIngress`・`extraIngress` は実行部に残す
- **グループが読めなければ null。** インスタンスが自分のグループに入っていなければ、所属や経路は示したまま `securityGroup` を null にする。判断はその組を「読めなかった」とし、許可を推測で埋めない。サーバー全体を「読めなかった」にすると、読めている所属と経路まで隠れてしまう
- **段と根拠で返す。** 結果は `reachable`・`unreachable`・`unread` のどれかで、前の二つは段（`internetRoute`・`publicIp`・`sameVpc`・`ingress`）ごとに満たしたかと根拠の文を持つ。根拠には読み戻したリソースの ID を入れる。`reachable` は段がすべて満たされたときだけ
- **インターネットからは三つの段。** 送り先のサブネットが使う経路表に `0.0.0.0/0` → ゲートウェイの `active` な経路がある（`blackhole` は経路なし）、送り先にパブリック IP がある、送り先のグループが `0.0.0.0/0` からそのポートを許可している
- **サーバーからは二つの段。** 同じ VPC にある（VPC 内は `local` の経路で届く）、送り先のグループが送り元のグループか `0.0.0.0/0` からそのポートを許可している。`0.0.0.0/0` からの許可は送り元のアドレスも含むので、サーバーからの通信も受け入れる。読み戻しが読む範囲は `0.0.0.0/0` だけなので、「送り元のアドレスを含む範囲」はこれに尽きる
- **kumuzu が作らないものは既定。** ネットワーク ACL と送信の許可は、どちらも既定（すべて許可）として段に入れない。VPC 間の接続（ピアリング）は作らないので届かない。前提は結果の型の注記に残した（#189 の範囲外に沿う）
- **口は反映・読み戻しと同じ列に並べる。** `POST /api/private-database/reachability` が構成と調べたい組を受け取り、反映してから読み、判断を返す。口は実行部の共通の組み立て（`createRunnerApp`）にあるので、ブラウザ版の runner でも同じ口が動く

## 答え合わせで見つかった、エミュレーターの癖

AWS Emulator の分析は、**送り先のパブリック IP** と、**インスタンスどうしの VPC の境目**を見ない。どちらも本物の AWS なら届かない組で真を返す。kumuzu の判断を AWS の決まりに合わせたまま残し、答え合わせからはこの二つの段を外した。詳しい観察と理由は [docs/private-database-verification.md](../docs/private-database-verification.md)。残る経路と許可の段は分析と一致した。

## 残すこと

- 画面は #194。この変更では読み戻しの欄を変えていない（型が広がっただけで、今の欄はそのまま動く）
- 組は呼ぶ側が決める。構成の接続から自動で組を作ることはしない
- ポートの幅のある許可・IPv6・送信の許可は、読み戻しが読まないので判断にも入らない

## 確認

`pnpm format`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:moto`、`node --test test/integration/test_emulator_private_database.ts test/integration/test_emulator_private_database_reachability.ts`（`pnpm emulator:start` のあと）、`node --test test/browser/test_private_database.ts`。

- 判断は `node --test test/test_private_database_reachability.ts` で、届く場合、段ごとに届かない場合、`blackhole` の経路、読めなかった場合（送り先が構成に無い・読めない・グループが読めない、送り元も同じ）、崩れた組を確かめる
- 読み戻しは `node --test test/test_private_database_read_back.ts` で、パブリック IP とグループの許可を読むこと、インスタンスが入っていないグループとほかのサーバーのグループを読まないことを確かめる
- 答え合わせは `node --test test/integration/test_emulator_private_database_reachability.ts`。種から構成を生成して反映し、組ごとに判断と `NetworkPathFound` を比べる。シードを表示し、`KUMUZU_SEED` で再現できる。図の接続と、同じ送り元・送り先で許可の無いポートを必ず組に入れ、許可の段だけが違う組が答え合わせに残るようにした
- 段を一つずつ外して、試験が落ちることを確かめた。経路と許可は答え合わせの試験が落ち、パブリック IP と VPC の境目は単体試験が落ちる
- Moto と AWS Emulator には同じ試験（`test/private_database_read_back_contract.ts`）で、接続とパブリック IP を置いた構成の判断が両方の環境で同じになることを通す
- 生成の仕組みは `test/private_database_random_configuration.ts` に切り出し、反映の試験（`test/test_private_database_apply.ts`）と共有する。切り出しの前後で、同じ種から同じ構成が出ることを比べて確かめた
