# 反映で、消えたゲートウェイへの経路を付け替える（Issue #187）

kumuzu が作ったインターネットゲートウェイを、利用者が AWS CLI などで VPC から外して消すと、その後の反映が毎回「経路表に、0.0.0.0/0 からインターネットゲートウェイへの経路を足す」で止まっていた。反映はゲートウェイが無いのを見て新しく作って付けるが、kumuzu の経路表には消えたゲートウェイへの `0.0.0.0/0` が残っていて、`CreateRoute` が `RouteAlreadyExists` で断られる。Moto と AWS Emulator の両方で同じだった。外すだけなら、反映が付け直して経路は `active` に戻る。

## 方針

- **経路が残っていれば付け替える。** 計画（`planApply`）は、kumuzu の経路表の `0.0.0.0/0` が今のゲートウェイ以外を送り先にしているとき、経路を足す手順の代わりに `replaceInternetRoute` を出す。実行は `ReplaceRoute`。経路が無ければ今までどおり `addInternetRoute`
- **手順の説明に前の送り先を出す。** 「VPC「…」の経路表の 0.0.0.0/0 の送り先を、前の `igw-…` からインターネットゲートウェイへ付け替える」
- **前の送り先が消えたかどうかは確かめない。** 今のゲートウェイ以外を送り先にしていれば、どれも付け替える。AWS では一つの VPC に付けられるゲートウェイは一つだけなので、前の送り先は VPC に付いていない
- kumuzu が作らないメイン経路表の経路には手を入れない

## 確認

`pnpm format`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:moto`、`pnpm test:integration`（`pnpm emulator:start` のあと）。

- `node --test test/test_private_database_apply_plan.ts` で、前の送り先が残る経路表には付け替えの手順を出すことを確かめる
- `node --test test/test_private_database_apply.ts` で、メモリ内の実装でゲートウェイを消してから反映し直すと、手順が止まらずに揃うことを確かめる
- 反映の両環境の試験（`test/private_database_apply_contract.ts`）で、kumuzu のゲートウェイを外して消してから反映し直すと、新しいゲートウェイを送り先にした `active` の経路になることを確かめる。計画をいつも経路を足す形に戻すと、ここで足した四つの試験が失敗する
