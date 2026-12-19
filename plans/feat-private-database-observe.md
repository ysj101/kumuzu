# 領域の課題：各サーバーの所属とインターネットへの経路を読み戻して表示する（Issue #135）

親 Issue #130 の 5/5。「調べる」で構成を反映してから、エミュレーターが持つ各サーバーの所属サブネットと、そのサブネットが使う経路表に `0.0.0.0/0` → インターネットゲートウェイの経路があるかを読み戻し、サーバーごとに根拠と一緒に示す。お題を一覧に出す。

## 方針

- **観察は経路表の読み戻しに限る。** 通信は流さない。届くかどうかを推測して表示しない。画面にも「エミュレーターが持つ経路表を読み戻した結果で、通信は流していない」と書く
- **「調べる」は反映してから読む。** `POST /api/private-database/read-back` が構成を受け取り、反映（#134 の `applyConfiguration`）を済ませてから読み戻す。反映と読み戻しは反映と同じ列に並べて一つずつ行う。読み戻しの途中に別の反映が割り込むと、結果に付けた構成とエミュレーターの中身が食い違うため
- **反映が止まったら読み戻さない。** 一つでも反映できなかった要素があれば、サーバーごとに「反映が終わらなかったため読み戻していない」と返す。図と違う中身を読んで、その構成の結果として示さないため
- **サブネットが実際に使う経路表を読む。** AWS では、経路表を関連付けていないサブネットは VPC のメイン経路表を使う。メイン経路表は kumuzu が作らないのでタグが無く、反映が使う `observe` には入らない。そこで `PrivateNetwork` に `readRouteTables(vpcResourceIds)` を足し、`DescribeRouteTables` を `vpc-id` で絞って、メインかどうかと関連付けたサブネットを読む。関連付けがあればその経路表、無ければメイン経路表を根拠に示す。「なし」にも、読んだ経路表の ID が付く
- **事実を決めるのは純粋関数。** `readBackServers(configuration, observed, routeTables)`（`src/runner/privateDatabase/serverReadBack.ts`）が、読んだインスタンス・サブネット・経路表から、構成の EC2 ごとの事実を作る。動いているインスタンス（終了も終了中でもないもの）だけを数える。終了したインスタンスは SDK の読み取り（#134）が除き、終了中は `state` で除く。Moto は終了したインスタンスにも所属を残すため
- **読めなかったものは理由を付けて返す。** 動いているインスタンスが無い・複数ある、所属サブネットが空か kumuzu のサブネットでない、サブネットに経路表が複数関連付いている、使う経路表が見つからない、のどれも「読めなかった」として理由を示し、所属や経路を作らない
- **所属は図ではなくエミュレーターから取る。** 示す所属サブネットは、インスタンスの `SubnetId` とサブネットのタグから引いた要素 ID。名前は、結果を取ったときの構成から引く
- **結果に構成の版を付ける。** 画面は結果ごとに、送った構成をそのまま持つ。反映が見る項目（種類・ID・所属・アドレス範囲・インターネットへの切り替え）が同じ構成には同じ版を付け、違えば次の番号にする。名前や座標を変えても版は変わらない。前の結果は消さずに残し、今の構成の版かどうかを示す。結果は画面のメモリにだけ持つ（注文配送の実行履歴と同じく保存しない）
- **お題の一覧。** `BUILTIN_CHALLENGES` は注文配送の設計画面で開くお題の一覧で、送信の入力例を持つ。このお題は入力例を持たず画面も別なので、型を広げずに、世界ボス戦と同じく入口に専用の行を置く。行の見た目は三つの行で共有する

## 型

```ts
// 構成の EC2 の要素 ID ごと
type ServerReadBack =
  | {
      status: "located";
      instanceResourceId: string;
      subnet: { elementId: string; resourceId: string };
      // subnet はサブネットに関連付けた経路表、main は関連付けが無く VPC のメイン経路表を使う
      routeTable: { resourceId: string; association: "subnet" | "main" };
      internetRoute: { present: true; internetGatewayResourceId: string } | { present: false };
    }
  | { status: "unread"; reason: string };
```

## 残すこと

- 経路の状態（`blackhole` など）は読まない。読み戻すのは経路表に経路があるかどうかまで。#174 で `blackhole` を読むようにした（[fix-read-blackhole-route.md](fix-read-blackhole-route.md)）
- NAT ゲートウェイ、セキュリティグループ、ネットワーク ACL は対象外（#130）
- 結果は保存しない。再読み込みで消える
- 構成を変えた直後（自動の反映が始まる前）に「調べる」を押すと、調べた結果が出たあと少しのあいだ、構成図の欄が反映中のまま残ることがある。#173 で、「調べる」が自動の反映を待つようにして直した（[fix-read-back-after-apply.md](fix-read-back-after-apply.md)）

## 確認

`pnpm format`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:moto`、`pnpm test:integration`（`pnpm emulator:start` のあと）、`pnpm test:browser`、`pnpm build:static`、`pnpm test:static`。

- 事実の決め方は `node --test test/test_private_database_read_back.ts`。経路のある・無いサブネット、関連付けの無いサブネット、終了中のインスタンス、別の VPC のサブネット、空や壊れた読み取りを確かめる
- 版の付け方は `node --test test/test_private_database_read_back_history.ts`
- Moto と AWS Emulator には同じ試験（`test/private_database_read_back_contract.ts`）を通す
- 画面は `node --test test/browser/test_private_database.ts`。Issue の受け入れ手順の三つと、お題が一覧に出ることを確かめる。静的配信版は `pnpm test:static` で、一覧から開いて調べられることを確かめる。手で通した記録は `docs/private-database-acceptance.md`
