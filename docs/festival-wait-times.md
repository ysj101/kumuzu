# 会場マップは公開したまま、待ち時間のAPIを守ろう

[親Issueのひな形](../.github/ISSUE_TEMPLATE/challenge.md)に沿った企画案。以下の数値は比較用に設定した入力と期待値。

## お題一覧

イベント会場のマップは誰でも見られるようにしながら、待ち時間の問い合わせだけを送信元に応じて制限しましょう。

## お題を開いたとき

ある送信元から、人気ブースの待ち時間を調べるリクエストが相次いでいます。運営スタッフは、この送信元からの問い合わせを一時的に止めたいと考えています。会場マップには避難経路も載っているので、引き続き全員に公開します。

マップと待ち時間をどこから配信するか、構成図で決めてください。「来場者のアクセスを再現」を押すと、アプリが次の条件を確かめます。

- 来場者Aと制限対象のBが、どちらも同じ会場マップを開ける。
- Aが待ち時間を調べると、更新前は10分、更新後は25分と表示される。
- Bが待ち時間を調べると、どの公開URLでもアクセスを拒否される。待ち時間を返す処理は動かず、データも読み出さない。

追加課題では、マップの配信元からファイルを取得する回数を、2回から1回に減らしてください。

## 設計で選べること

初期図には「マップを開く」と「待ち時間を調べる」の2枚の操作カードだけを置く。利用者はパレットから AWS サービスを配置し、各カードの接続先を指定する。ドメインを共有してもよい。初回は基本の3条件だけを表示し、次の構成例は試行後のヒントにする。

| 図で変えるところ | 実行時の扱い |
| --- | --- |
| CloudFront のパス、転送先、キャッシュの有効期間 | 初版は /map.svg を S3、/api/wait を接続した関数 URL に転送する。選べる値はキャッシュ無効か60秒。パスごとに保存し、ヒット時は転送しない |
| AWS WAF のウェブ ACL の関連付け先、IP セット、パス条件、Block / Count | CloudFront ではキャッシュを調べる前、Regional REST API ではステージで評価する。既定は許可。Count は記録して通す |
| Lambda 関数 URL の認証と CloudFront のオリジンアクセスコントロール（OAC） | 署名の設定と関数の許可先を照合する。匿名で直接呼べる設定なら直通の試験も処理まで進む |
| API Gateway の REST API のリソースポリシーと統合先 | 送信元と対象メソッドに対する拒否を評価し、許可した場合だけ Lambda または DynamoDB に渡す |

### 同じ入力で試す構成例

**A　ドメインを一つにまとめる。** 端末 → CloudFront → マップは S3、待ち時間は Lambda 関数 URL → DynamoDB。CloudFront に関連付けた WAF で「B の IP かつ /api/wait」を拒否する。マップだけ60秒保存。関数 URL は AWS_IAM とし、OAC で常に署名する。対象のディストリビューションにだけ関数 URL と関数の呼び出しを許可する。[AWS の関数 URL と OAC の設定例](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-lambda.html)

**B　ドメインを分ける。** マップは CloudFront → S3。待ち時間は端末 → Regional REST API → Lambda → DynamoDB。API 専用のステージにリージョン用の WAF を関連付け、B の IP を拒否する。マップのパスを例外にする必要がない。マップは60秒保存し、API はキャッシュしない。[AWS WAF の関連付け先](https://docs.aws.amazon.com/waf/latest/developerguide/how-aws-waf-works-resources.html)

**C　読み取り専用の API を作る。** B の REST API で、公開を許可した上で B の IP からの GET をリソースポリシーで明示的に拒否する。WAF は使わない。API Gateway の実行ロールで DynamoDB の GetItem を直接呼び、固定キーの minutes だけを応答に写す。Lambda の呼び出しは不要になる。後で複数のブースの待ち時間を集計するなら、どこで計算するかを議論できる。[IP による拒否の例](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-resource-policies-examples.html)・[DynamoDB との直接統合](https://aws.amazon.com/blogs/compute/using-amazon-api-gateway-as-a-proxy-for-dynamodb/)

構成名は判定に使わない。例えば B の WAF と C の直接統合を組み合わせてもよい。全例で S3 は非公開とし、マップ用の CloudFront から OAC で読み取る。

## 固定入力と判定

毎回キャッシュと記録を空にする。A は 192.0.2.10、B は 198.51.100.20。全員が同じ配信拠点を使う。マップは map-v1、DynamoDB の booth-7 は minutes=10 から始める。時刻は仮想秒。各操作の完了を待って次へ進む。

| 秒 | 操作 | 期待する結果 |
| --- | --- | --- |
| 0 | A が GET /map.svg | 200、本文が map-v1 |
| 1 | B が GET /map.svg | 200、本文が map-v1。追加課題ではキャッシュヒット |
| 2 | A が GET /api/wait | 200、minutes=10 |
| 3 | B が同じ API を呼ぶ | 403。キャッシュからも値を返さない |
| 4 | 運営が booth-7 を25分に更新 | 書き込み成功を確認。失敗時は試験を中断 |
| 5 | A が同じ API を呼ぶ | 200、minutes=25 |
| 6 | B が API のほかの公開URLを順に直接呼ぶ | 各URLで403。公開URLが一つなら追加の呼び出しはない |

最後の試験では図から関数 URL、REST API の既定 URL など、同じデータに通じる外部向け URL を列挙する。設定した公開先と重複する URL は除く。匿名の B に対する拒否理由をURLごとに残す。3秒と6秒は、各リクエストに対応する関数実行とデータ読み取りがともに0回であることも確認する。接続漏れ、404、通信失敗、記録の欠落は拒否成功に数えない。

### 実行欄に残す比較

| 構成 | B の通常の問い合わせを拒否した場所 | B の直通試験 | 関数実行 | 待ち時間の読み取り | マップの取得 |
| --- | --- | --- | ---: | ---: | ---: |
| A | CloudFront の WAF | 関数 URL で403 | 2 | 2 | 1 |
| B | REST API の WAF | 追加なし | 2 | 2 | 1 |
| C | REST API のポリシー | 追加なし | 0 | 2 | 1 |

各行は一巡分。実行欄の先頭に基本3条件と追加課題の結果を分けて示す。履歴から同じ時点の経路、応答、拒否理由、キャッシュの利用、読み取り回数を変更前後で比較できるようにする。

| A から一つだけ変える設定 | 観測する差 | 画面に出す手掛かり |
| --- | --- | --- |
| WAF のパス条件を外す | 1秒の200が403になる | B のマップも拒否されました。ルールが対象にするパスを確認してください。 |
| API も60秒保存する | 5秒の25分が10分になり、読み取りが2回から1回に減る | 更新後も保存済みの10分を返しました。 |
| 関数 URL を匿名で呼べるようにする | 3秒は403のまま、6秒が200になり、関数実行が計3回になる | B が CloudFront を経由せずに関数を呼び出せました。 |
| マップのキャッシュを無効にする | 基本3条件は達成。マップの取得が1回から2回に増える | 2人目のアクセスでも、配信元からマップを取得しました。 |

## 初版で扱う範囲

各サービスは1つずつ配置できる。マップは CloudFront から非公開の S3 に転送し、この経路の OAC は設定済みとする。待ち時間は CloudFront または REST API から取得する。IP セットは A と B のどちらかを選び、ウェブ ACL は矢印を引いた1か所に適用する。任意のパスや IP 範囲、複数のルールの優先順位は扱わない。

アイコンは [AWS 公式配布物](https://aws.amazon.com/architecture/icons/) の Icon-package 07312026 から CloudFront、AWS WAF、API Gateway、S3 の48px SVGを追加した。Lambda と DynamoDB は既存の画像を使う。

## 実装時の完了条件

- 図の接続と設定からリクエストごとに経路をたどる。DynamoDB はローカルの AWS Emulator で PutItem と強い整合性のある GetItem を実行する。更新と初期化は来場者の読み取りに含めない。
- 初版では S3 のファイル取得、キャッシュ、WAF、認証・認可、API 統合、関数の処理をローカルで模擬し、実測と区別して表示する。署名自体、ブラウザーの CORS、実際の伝播時間や料金は検証しない。異なるドメインを使う例では許可するサイトの設定を前提とする。
- [設計比較の基準](challenge-design.md)に従い、実装時に challengePaths に登録する。分割する場合は「図から接続先と統合先を変え、同じアクセスの応答と読み取りを比較する」を通し試験の子Issueとして親にリンクする。
- test/browser/designComparisons.ts で A と C を別々のブラウザー環境で組み、共通の入力で関数実行2回と0回、読み取り各2回を確認する。B も拒否場所を検証する。さらに A の API キャッシュを有効にして未達を確認し、無効に戻して再実行し、25分に変わるところまで試す。

## 公開教材から採り入れたこと

| 公開元と資料 | 教材で扱う内容 | お題で試す判断 |
| --- | --- | --- |
| [AWS の入門ハンズオン](https://pages.awscloud.com/JAPAN-event-OE-Hands-on-for-Beginners-CF_WAF-2022-reg-event.html) | 静的配信、キャッシュ、動的配信、WAF | 同じサイトでもマップと待ち時間を同じ期間保存してよいか |
| [クラスメソッドの受講解説](https://dev.classmethod.jp/articles/handson-for-beginners-cloudfront-waf/) | S3 と API Gateway ＋ Lambda を配信先にする構成 | ドメインを分けたとき、どのリクエストが WAF を通るか |
| [サーバーワークスの初心者向け実習](https://blog.serverworks.co.jp/2022/02/01/144012) | CloudFront と S3 で配信中のサイトに WAF を追加する手順 | 制限対象の人にもマップを届けられるか |
| [ディーネットの AWS 入門実習](https://blog.denet.co.jp/i-tried-introduction-to-aws-through-code/) | API Gateway と Lambda をつなぎ、DynamoDB を操作する | 1件を読み取るだけなら、関数にどの処理を任せるか |
| [クラスメソッドの関数 URL の実験](https://dev.classmethod.jp/articles/cloudfront-oac-lambda-url/)・[API の IP 制限の実験](https://dev.classmethod.jp/articles/api-gateway-resouce-policy-ip-address/) | OAC とリソースポリシーをそれぞれ設定する例 | CloudFront を経由しないリクエストにも制限が効くか |

上の3件は同じ AWS 教材とその解説。クラスメソッドの最後の2記事は別構成を考えるための補足。イベントの設定と判定条件は kumuzu 用に作成した。
