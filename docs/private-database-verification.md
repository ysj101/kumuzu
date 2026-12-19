# EC2 の実機確認（注文データベースをインターネットから隠す）

> 以下は移行前の記録。現行の手順は [AWS Emulator のブラウザ版](aws-wasm.md) を参照。現在は `pnpm test:wasm` と `pnpm test:integration` で共通の試験を実行する。

Issue #131 の記録。お題「注文データベースをインターネットから隠す」（#130）が使う EC2 の操作が、ブラウザ版の Moto とローカルの AWS Emulator で動くかを確かめた。

確認日は 2026-12-19。セキュリティグループとパブリック IP の行は、同じ版で Issue #191 のときに確かめた。確認した版は次のとおり。

- AWS Emulator 1.0.1046（2026-12-04 公開、コミット `b781565bf7905b502dfd7e495b136ef677cac3cc`）。手元のイメージの版は `docker run --rm --entrypoint aws-emulator kumuzu-aws-emulator -v` で表示できる
- ブラウザ版の Moto は配布物 `pyodide-0.29.3-moto-5.2.7-r1`（Moto 5.2.7）
- SDK は `@aws-sdk/client-ec2` 3.1192.0

## 確認方法

```bash
pnpm browser-aws:vendor        # 配布物が無いときだけ必要
pnpm test:moto                 # ブラウザ版の Moto
pnpm emulator:start
pnpm test:integration          # AWS Emulator
```

EC2 の試験だけを流すときは `node --test test/moto/test_moto_ec2.ts` と `node --test test/integration/test_emulator_ec2.ts`。到達性の分析との答え合わせだけを流すときは `node --test test/integration/test_emulator_private_database_reachability.ts`。

二つの実行環境に、同じ契約テスト（`test/ec2_contract.ts`）を通す。

- ブラウザ版の Moto（`test/moto/test_moto_ec2.ts`）は、ブラウザの Worker と同じ配布物と同じ受け渡し口（`src/browserAws/bridge.py`）を Node の Pyodide に読み込み、SDK の送信を `browserAwsClientConfig("ec2", …)` で渡す（`test/moto/node_moto.ts`）
- AWS Emulator（`test/integration/test_emulator_ec2.ts`）は、`pnpm emulator:start` のコンテナに、エミュレーターが書き出した認証情報と証明書で署名して送る。起動していなければ `pnpm emulator:start` を案内して失敗する

試験はそれぞれ自分の VPC を作り、終わったら中身ごと消す。インスタンスを終了して `terminated` になるまで待ち、経路表の関連付けを外して経路表を消し、インターネットゲートウェイを外して消し、サブネット、VPC の順に消す。試験を流したあとのエミュレーターには、既定の VPC とそのインターネットゲートウェイだけが残ることを確かめた。

試験のほかに、同じ SDK で各操作を一度ずつ呼んで応答を見た。下の表で「試験なし」と書いた行は、その一度の観察だけによる。

## ブラウザ版の受け渡し

- 変更前の `bridge.py` は SQS・SNS・DynamoDB の三つしか用意しておらず、`ec2` を渡すと `KeyError: 'ec2'` で失敗した。受け渡しのサービス一覧（`src/browserAws/awsWorkerProtocol.ts` の `awsServiceSchema`）も三つに限っていた。どちらにも `ec2` を加えた
- Moto の EC2 は、配布物に wheel を足さずに Pyodide の上で読み込めた
- EC2 は SNS と同じ Query プロトコル（フォーム形式の本文に `Action`）なので、`src/browserAws/sdkRequestHandler.ts` の受け渡しは変えずに通った
- EC2 の読み込みは重い。起動時に読み込むと、EC2 を使わない既存のお題まで起動が遅くなる。そこで `bridge.py` は、SQS・SNS・DynamoDB を今までどおり起動時に用意し、EC2 は最初の呼び出しで用意する。既存のお題の起動の重さは変わらない。EC2 を使うお題では、最初の EC2 の呼び出しだけが読み込みのぶん遅い

## 観察したこと

| 操作 | ブラウザ版の Moto | AWS Emulator | 試験 |
|---|---|---|---|
| `CreateVpc`（`10.0.0.0/16`） | 成功。`State` は `available` | 成功。`State` は `pending`。そのまま続けてサブネットを作れる | あり |
| `CreateSubnet`（VPC の範囲内） | 成功 | 成功 | あり |
| `CreateSubnet`（VPC の範囲外、`192.168.0.0/24`） | `InvalidSubnet.Range` で断られる | 同じ | あり |
| `CreateSubnet`（既存のサブネットと重なる範囲） | `InvalidSubnet.Conflict` で断られる | 同じ | あり（#134 の反映の試験） |
| `DescribeSubnets`（`vpc-id` で絞る） | その VPC のサブネットだけを返す | 同じ | あり |
| `CreateInternetGateway` → `AttachInternetGateway` | 成功。`DescribeInternetGateways` の `Attachments` にその VPC が入る | 同じ | あり |
| `CreateRouteTable` | 成功。VPC の範囲を `local` へ送る経路を最初から持つ | 同じ | あり |
| `CreateRoute`（`0.0.0.0/0` → インターネットゲートウェイ） | 成功 | 同じ | あり |
| 消えたゲートウェイへの `0.0.0.0/0` が残る経路表への `CreateRoute` | `RouteAlreadyExists` で断られる | 同じ | あり（#187 の反映の試験） |
| `ReplaceRoute`（`0.0.0.0/0` の送り先を新しいゲートウェイへ） | 成功。経路は `active` | 成功。`blackhole` だった経路が `active` になる | あり（#187 の反映の試験） |
| `AssociateRouteTable` | 成功。`AssociationId` が返る | 同じ | あり |
| `DescribeRouteTables`（`association.subnet-id` で絞る） | 関連付けたサブネットでは、その経路表（`local` と `0.0.0.0/0` → インターネットゲートウェイ）を返す。関連付けていないサブネットでは空 | 同じ | あり |
| `DescribeRouteTables`（`vpc-id` で絞る） | メイン経路表（`Main` が真、サブネットの関連付けなし、`local` の経路だけ）と、作った経路表を返す | 同じ | あり（#135 の読み戻しの試験） |
| `DescribeRouteTables`（`vpc-id` と `association.main` で絞る） | メイン経路表だけを返す。`0.0.0.0/0` の経路は無い | 同じ | あり（#135 の読み戻しの試験が答え合わせに使う） |
| `DisassociateRouteTable` | 成功。以後、そのサブネットで絞っても空 | 同じ | あり |
| `DescribeImages`（所有者 `amazon`） | Moto が持つ一覧を返す（先頭は Windows Server） | エミュレーターが持つ一覧を返す（先頭は Amazon Linux）。ID は Moto と違う | あり（試験は先頭の ID で起動する） |
| `RunInstances`（サブネットを指定） | 成功。応答の `State` は `pending`、プライベートアドレスはサブネットの範囲内 | 同じ | あり |
| `RunInstances`（存在しないマシンイメージの ID） | 成功 | 成功 | あり（#134 の反映は固定の ID で起動する） |
| 起動直後の `DescribeInstances` | `SubnetId` と `VpcId` は指定どおり。`State` は `running` | `SubnetId` と `VpcId` は指定どおり。`State` は `pending` | あり（所属だけ） |
| `TerminateInstances` | 成功。直後の `DescribeInstances` で `terminated` | 成功。直後は `shutting-down`。問い合わせを繰り返すと `terminated` になる | あり（`terminated` になるまで待つ） |
| 終了したインスタンスの `DescribeInstances` | `SubnetId` と `VpcId` を残す。`subnet-id` で絞ると返る | `SubnetId` と `VpcId` が空になる。`subnet-id` で絞っても返らない | 試験なし |
| `CreateTags`（VPC・サブネット・インターネットゲートウェイ・経路表・インスタンス） | 成功 | 同じ | あり |
| タグで絞った `DescribeVpcs`・`DescribeSubnets`・`DescribeInternetGateways`・`DescribeRouteTables`・`DescribeInstances` | それぞれ、タグを付けた要素だけを返す。タグの無いサブネットは返らない | 同じ | あり |
| `CreateVpc`・`CreateSubnet`・`CreateInternetGateway`・`CreateRouteTable`・`RunInstances` の `TagSpecifications` | 成功。応答にタグが入る | 同じ | あり（#134 の反映の試験） |
| `tag-key` で絞った `DescribeVpcs`・`DescribeSubnets`・`DescribeInternetGateways`・`DescribeRouteTables`・`DescribeInstances` | そのキーのタグを持つ要素だけを返す。終了したインスタンスも返る | 同じ | あり（#134 の反映の試験） |
| 送り先のインターネットゲートウェイを外した（または消した）経路の `State` | `active` のまま | `blackhole` | あり（#174 の読み戻しの試験） |
| 経路表を関連付けたままのサブネットの `DeleteSubnet` | 成功。経路表には消えたサブネットへの関連付けが残る | 成功。関連付けも消える | 試験なし |
| 終了していないインスタンスがあるサブネットの `DeleteSubnet` | 成功（サブネットが消える） | `DependencyViolation` で断られる | 試験なし |
| サブネットが残っている VPC の `DeleteVpc` | `DependencyViolation` で断られる | 同じ | 試験なし |
| `CreateSecurityGroup`（`TagSpecifications` 付き） | 成功。応答にタグが入る | 同じ | あり（#191 の反映の試験） |
| 同じ名前のグループを同じ VPC に作る | `InvalidGroup.Duplicate` で断られる | 同じ（メッセージに VPC が入る） | 試験なし |
| 同じ名前のグループを別の VPC に作る | 成功 | 同じ | 試験なし |
| `DescribeSecurityGroups`（`tag-key` で絞る） | そのキーのタグを持つグループだけを返す。既定のグループは返らない | 同じ | あり（#191 の反映の試験） |
| `AuthorizeSecurityGroupIngress`（`0.0.0.0/0` から TCP の一つのポート） | 成功 | 同じ | あり（#191 の反映の試験） |
| `AuthorizeSecurityGroupIngress`（送り元が同じ VPC のグループ） | 成功。読み戻すと `UserIdGroupPairs` に入る | 同じ | あり（#191 の反映の試験） |
| `AuthorizeSecurityGroupIngress`（送り元が別の VPC のグループ） | 成功してしまう | `InvalidGroup.NotFound`「別のネットワークに属する二つのリソース」で断られる | あり（#191 の反映は置かない） |
| 同じ許可をもう一度 `AuthorizeSecurityGroupIngress` | `InvalidPermission.Duplicate` で断られる | 同じ | あり（#191 の反映の試験が、二度目に足さないことを確かめる） |
| `RevokeSecurityGroupIngress`（無い規則） | `InvalidPermission.NotFound` で断られる | 同じ | 試験なし |
| `RevokeSecurityGroupIngress`（送り元のグループが消えている規則） | `InvalidGroup.NotFound` で断られる | その状態を作れない（参照されたグループを消せないため） | 試験なし |
| `DeleteSecurityGroup`（自分の規則を持つ） | 成功 | 同じ | 試験なし |
| `DeleteSecurityGroup`（ほかのグループの規則から参照されている） | 成功 | `DependencyViolation` で断られる | あり（#191 の反映の試験） |
| `DeleteSecurityGroup`（終了していないインスタンスが使っている） | 成功 | `DependencyViolation` で断られる | あり（#191 の反映の試験） |
| `RunInstances`（網の口に `AssociatePublicIpAddress` と `Groups`） | 成功。`PublicIpAddress` が返る | 同じ | あり（#191 の反映の試験） |
| `RunInstances`（上位の `SubnetId` と `NetworkInterfaces` の併用） | `InvalidParameterCombination` で断られる | 同じ | 試験なし |
| 網の口で起動したインスタンスの `DescribeInstances` | `SecurityGroups` は空で、網の口の `Groups` にグループが入る | どちらにも入る | あり（#191 の反映の試験） |
| パブリック IP（インターネットへの経路が無いサブネット） | 付く | 同じ | 試験なし |
| 起動直後の `PublicIpAddress` | 返る（`State` は `running`） | 返る（`State` は `pending`） | あり（#191 の反映の試験） |
| `CreateNetworkInsightsPath` → `StartNetworkInsightsAnalysis` | 無い | 成功。`DescribeNetworkInsightsAnalyses` は最初 `running` を返し、繰り返すと `succeeded` になる | あり（#193 の答え合わせの試験） |
| 到達性の分析（インターネットゲートウェイ → パブリック IP とグループの許可があるインスタンス） | 無い | `NetworkPathFound` は真 | あり（#193 の答え合わせの試験） |
| 到達性の分析（インターネットへの経路が無いサブネットのインスタンスへ） | 無い | 偽。`NO_ROUTE_TO_DESTINATION` と、送り先のサブネットが使う経路表を返す | あり（#193 の答え合わせの試験） |
| 到達性の分析（グループがそのポートを許可していないインスタンスへ） | 無い | 偽。`ENI_SG_RULES_MISMATCH` と、グループ・網の口・ポートを返す | あり（#193 の答え合わせの試験） |
| 到達性の分析（パブリック IP の無いインスタンスへ、経路と許可はある） | 無い | **真**。本物の AWS と違い、送り先のパブリック IP を見ない | 試験なし（#193 の答え合わせは、この段を外して比べる） |
| 到達性の分析（別の VPC のインスタンスどうし、送り先の許可は `0.0.0.0/0`） | 無い | **真**。本物の AWS と違い、インスタンスどうしの VPC の境目を見ない | 試験なし（#193 の答え合わせは、この段を外して比べる） |
| 到達性の分析（送り元が送り先の VPC に付いていないインターネットゲートウェイ） | 無い | 偽。`NO_ROUTE_TO_DESTINATION` | 試験なし |
| `DeleteNetworkInsightsAnalysis` → `DeleteNetworkInsightsPath` | 無い | 成功 | あり（#193 の答え合わせの試験の後始末） |
| 既定の VPC | `172.31.0.0/16` の既定の VPC がある | 同じ | 試験なし |
| 既定のセキュリティグループ | VPC ごとに `default` が一つある。タグは無い | 同じ | 試験なし |
| 要素の ID | 乱数の 16 進 | 0 で埋めた 16 進（例 `vpc-000000000000000df`）。作るたびに値が増えていた | 試験なし |

## 二つの実行環境の差と、お題にとっての意味

- **AWS Emulator は EC2 を扱える。** 上の操作はすべて両方で通った。お題はブラウザ版とローカルの両方で出せる
- **状態が変わる速さが違う。** エミュレーターは VPC を `pending`、起動直後のインスタンスを `pending`、終了直後を `shutting-down` で返す。Moto はすぐに `available`・`running`・`terminated` を返す。反映（#134）は、VPC が `pending` のままでも続けてよい（両方でサブネットを作れた）。片付けはインスタンスが `terminated` になるまで待つ
- **終了したインスタンスの所属が違う。** Moto は終了後も所属を返し、エミュレーターは消す。状態で除かないと、Moto でだけ終了したサーバーがサブネットに残って見える。読み戻し（#135）は、`DescribeInstances` の応答から終了したものと終了中のものを除いてから数える。EC2 を移したあとの読み戻しが新しいインスタンスだけを示すことを、両方の環境の試験で確かめた。状態で絞る `instance-state-name` は確かめていない
- **消す順序の厳しさが違う。** エミュレーターは、終了していないインスタンスのあるサブネットを消させない。Moto は消す。Moto で通る後始末がエミュレーターで落ちることがあるので、後始末の順序はエミュレーターで確かめる
- **マシンイメージの一覧が違う。** 両方に共通の ID は無い。どちらも存在しない ID で起動できた。反映（#134）は固定の ID で起動する（`plans/feat-private-database-apply.md`）
- **インターネットへの経路の読み方は同じ。** サブネットで絞った `DescribeRouteTables` に `0.0.0.0/0` → インターネットゲートウェイの経路があれば、そのサブネットはインターネットへ出られる。空なら明示の関連付けが無い。AWS の仕様では、そのサブネットはメイン経路表を使う。読み戻し（#135）は、空を「経路なし」と読まずに、`vpc-id` で絞った `DescribeRouteTables` からメイン経路表を探し、その経路表の経路を読む。根拠には、読んだ経路表の ID を示す
- **インスタンスのグループの読み戻しが違う。** 網の口（`NetworkInterfaces`）で起動すると、Moto はインスタンスの `SecurityGroups` を空で返し、網の口の `Groups` にだけ返す。AWS Emulator は両方に返す。反映（#191）は、インスタンスが自分のグループに入っているかを見て作り直すかを決めるので、両方を合わせて読む
- **グループを消させない厳しさが違う。** AWS Emulator は、ほかのグループの規則から参照されているグループと、終了していないインスタンスが使っているグループを消させない。Moto はどちらも消す。反映（#191）は厳しい側に合わせ、許可を取り消し、インスタンスを終了してからグループを消す
- **別の VPC のグループを送り元にできるかが違う。** AWS Emulator は本物と同じく断る。Moto は通してしまう。反映（#191）は、送り元と送り先が別の VPC の接続には許可を置かない。#189 の範囲外「VPC 間は届かない」に沿う
- **送り先の外れた経路の状態が違う。** エミュレーターは、送り先のゲートウェイを VPC から外すと経路を `blackhole` で返す。Moto は `active` のまま返す。読み戻し（#174）は `blackhole` を「経路なし」とするので、同じ操作でもブラウザ版では「経路あり」と出る
- **到達性の分析はエミュレーターにしかない。** Moto は `CreateNetworkInsightsPath` を持たない。主に使われるのはブラウザ版なので、届くかどうかは kumuzu が読み戻した設定から判断し（#193）、エミュレーターの分析は答え合わせにだけ使う

## 到達性の分析との答え合わせ（#193）

`test/integration/test_emulator_private_database_reachability.ts` が、種から構成を生成して AWS Emulator に反映し、組ごとに kumuzu の判断と `NetworkPathFound` を比べる。種は実行のたびに表示し、`KUMUZU_SEED` で同じ構成を再現できる。

判断の段のうち、**経路**（`internetRoute`）と**許可**（`ingress`）は分析と一致した。残る二つの段は、エミュレーターの分析が見ないので答え合わせから外してある。

- **送り先のパブリック IP**（`publicIp`）。経路と許可がそろっていれば、パブリック IP の無いインスタンスにも分析は真を返す。本物の AWS では、インターネットゲートウェイはパブリック IP の無いインスタンスへ通信を渡せない。kumuzu は AWS の決まりに合わせてこの段を見る
- **インスタンスどうしの VPC の境目**（`sameVpc`）。別の VPC のインスタンスどうしでも、送り先のグループが `0.0.0.0/0` を許可していれば分析は真を返す。本物の AWS では、ピアリングの無い VPC 間は届かない。kumuzu は #189 の範囲外「VPC 間は届かない」に沿ってこの段を見る

どちらもエミュレーターの癖で、kumuzu の判断のほうが AWS の決まりに近い。試験を緩めるのではなく、分析が見ない段だけを外し、その二つは単体試験（`test/test_private_database_reachability.ts`）で確かめている。段を一つずつ外して試験が落ちることも確かめた。経路と許可を外すと答え合わせの試験が落ち、パブリック IP と VPC の境目を外すと単体試験だけが落ちる。

本物のブラウザの Worker での EC2 の呼び出しは、#134 のブラウザ試験（`test/browser/test_private_database.ts`）が構成を反映して確かめている。

## 確認していないこと

- ターミナルの 1 行表示での EC2 の見え方（コードからは、操作名は本文の `Action` から出て、対象は空になると読める。推測）
- 誤った署名での EC2 の呼び出しの拒否
- 状態で絞る `DescribeInstances`（`instance-state-name`）
- Linux と Windows での AWS Emulator の起動（macOS でだけ実行した）
