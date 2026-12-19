# 経路の状態 blackhole を読み、経路なしとする（Issue #174）

「調べる」は、サブネットが使う経路表に `0.0.0.0/0` → インターネットゲートウェイの経路があるかだけを読んでいた。AWS Emulator は、送り先のゲートウェイを VPC から外した経路を `blackhole` で返すが、kumuzu はそれを「経路あり」と出していた。

## 届く道

反映（#134）は、インターネットへつなぐサブネットがある VPC では、kumuzu のゲートウェイが外れていれば付け直す。そのため kumuzu の経路表の経路は、読み戻しの前の反映で `active` に戻る。インターネットへつなぐサブネットが無い VPC では、反映はゲートウェイに手を入れない。利用者が AWS CLI などでメイン経路表に経路を足し、送り先のゲートウェイを外すと、`blackhole` の経路が残る。

## 方針

- **経路を状態つきで読む。** `RouteTableReading` は `0.0.0.0/0` の経路ごとに、送り先と状態（`active` か `blackhole`）を持つ。`State` が `blackhole` のときだけ `blackhole` とし、それ以外は今までどおり `active` とする
- **結果の型で三つを分ける。** `internetRoute` は `active`・`blackhole`・`absent` のどれか。`blackhole` にも送り先の ID を残し、根拠に示す
- **画面は `active` だけを「あり」とする。** `blackhole` は「なし」とし、根拠に「0.0.0.0/0 → `igw-…` はあるが、状態は blackhole（送り先のゲートウェイが VPC に付いていない）」と出す
- 反映が読む `ObservedRouteTable` は変えない。反映で `blackhole` の経路を直すことは範囲外。kumuzu の経路表の経路は #187 で直した（[fix-replace-stale-route.md](fix-replace-stale-route.md)）

## 型

```ts
type InternetRouteReading = { internetGatewayResourceId: string; state: "active" | "blackhole" };

internetRoute:
  | { state: "active"; internetGatewayResourceId: string }
  | { state: "blackhole"; internetGatewayResourceId: string }
  | { state: "absent" };
```

## 確認

`pnpm format`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:moto`、`pnpm test:integration`（`pnpm emulator:start` のあと）、`pnpm test:browser`。

- `node --test test/test_private_database_read_back.ts` で、`blackhole` の経路を送り先つきで返すことを確かめる
- 読み戻しの両環境の試験（`test/private_database_read_back_contract.ts`）に、インターネットへつなぐサブネットの無い VPC のメイン経路表に経路を足して送り先を外す場面を足した。期待する状態は環境ごとに渡す（AWS Emulator は `blackhole`、Moto は `active`）。状態を読まない形に戻すと、AWS Emulator の試験が失敗する
