# 領域の課題：構成に接続・パブリック IP・インターネットの印を足す（Issue #190）

親 Issue #189 の 1/5。サーバー同士とインターネットからの許可を置き、届くかを確かめるための、構成の型と検査。

## 方針

- **インターネットの印は構成に一つだけ。** `internet: { position } | null`。要素の配列に入れず、二つ以上置けない形にする
- **接続は要素と別の配列。** `connections: { id, from, to, port }[]`。`from` は `{ kind: "internet" }` か `{ kind: "ec2Instance", id }` で、`to` は EC2 の要素 ID、`port` は TCP のポート番号。反映では、送り先のセキュリティグループの受信の許可になる（#191）
- **パブリック IP は EC2 の項目。** `publicIp: boolean`。AWS では起動時にしか割り当てないので、切り替えると作り直す（#191）
- **接続を持たない構成もそのまま読む。** `internet` は `null`、`connections` は空、`publicIp` は偽を既定にする。接続を試さない試験と画面の最初の構成は `WITHOUT_CONNECTIONS` を使う
- **検査で断るもの。** 送り先・送り元の EC2 が無い接続、自分への接続、範囲外のポート、送り元・送り先・ポートが同じ接続の重複、インターネットを置かずに置いたインターネットからの接続。接続の ID も要素の ID と重ならないようにする
- **EC2 を外すと、関わる接続も外す。** `removeElement` が、外した EC2（枠ごと外した中の EC2 を含む）が送り元か送り先の接続を取り除く
- サブネットの範囲を割り当てる `nextSubnetCidrBlock` は要素しか読まないので、引数を `Pick<…, "elements">` に狭めた

## 確認

`pnpm format`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`node --test test/browser/test_private_database.ts`。

- `node --test test/test_private_database_configuration.ts` で、受け入れる構成、古い形の構成の既定値、断る接続（どれも正しい入力と崩れた入力の両方）を確かめる
- `node --test test/test_private_database_placement.ts` で、EC2 や枠を外したときに関わる接続だけが外れることを確かめる
