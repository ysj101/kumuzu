# URL から試せる kumuzu の Issue 計画

> 以下は移行前の記録。現行の手順は [AWS Emulator のブラウザ版](aws-wasm.md) を参照。現在は `pnpm test:wasm` と `pnpm test:integration` で共通の試験を実行する。

以下の連番は GitHub Issue の B01〜B17（#48〜#64）に対応する。GitHub で [既存のクローズ済み Issue](https://github.com/ysj101/kumuzu/issues?q=is%3Aissue%20is%3Aclosed) を照合した。#1〜#33 のうち Issue は #1〜#10、#21、#23〜#33。基盤・注文配送・アイコン・「最後の一撃は誰のもの？」 T01〜T11 の既存成果を使い、各項目ではブラウザ実行に必要な差分を扱う。

静的サイトではブラウザを既定にし、ローカル起動では従来の Docker を既定とする案。早期の動作確認には開発用のモード指定と検証ページを使う。依存欄は直前に必要な成果物の番号だけを示す。

### 1. [#48] AWS Emulator と Moto のブラウザ適性を測り、verify-kumuzu を用意する

- 仕様参照: spec.md §3・6、docs/browser-wasm-spike.md、.cursor/skills/verify-kumuzu/
- 範囲: この worktree の RPM 調査、SDK 検証、起動計測、Docker 注文配送と Moto の画面操作、Issue 計画。製品 UI への接続は含めない。
- 完了条件: 検証ページで 19 コマンドの結果、条件失敗、許可取消後の配送差分が読める。cold/warm 各 3 回の記録と注文 ID 受信の画像が残る。
- 依存: なし

### 2. [#49] 画面の通信先を実行環境ごとに選べるようにする

- 仕様参照: spec.md §1・3・7、src/web/runnerClient.ts、src/web/useExecutionEnvironment.ts、src/domain/emulatorStatus.ts
- 範囲: GET/POST の transport、起動状態と復旧操作の契約を定義し、開発時の環境指定を追加する。データ寿命と実 AWS へ接続しない方針を仕様に追記する。公開用の切替 UI は後続。
- 完了条件: 従来の起動で注文を流せる。ブラウザ指定で未初期化なら準備中と表示し、ネットワーク欄に /api 送信やローカルへのフォールバックがない。
- 依存: 1（#48）

### 3. [#50] Hono の実行部をブラウザから呼び出せるようにする

- 仕様参照: docs/browser-wasm-spike.md「HTTP 境界と移植先」、src/runner/{main,app,emulatorConnection,emulatorUnreachableError}.ts、src/runner/worldBoss/runManager.ts
- 範囲: Node の起動・CA・パス処理を分離し、時刻、UUID、待機、health、エラー案内を注入する。ブラウザの transport から app.fetch を呼ぶ。SDK 操作とクライアント生成を分ける。Moto の実装は含めない。
- 完了条件: 開発用ページで外部 runner を停止しても /api/health と空の履歴が表示され、不正な入力は 400 になる。Docker では既存の起動案内が残る。
- 依存: 2（#49）

### 4. [#51] Moto と SDK ハンドラを専用 Web Worker で起動する

- 仕様参照: docs/browser-wasm-spike.md「再現」、src/browserAws/bridge.py、verify/browser-aws/{main.ts,probe.ts}
- 範囲: 3 サービスを一つの Worker に置き、要求 ID、応答、例外、起動段階、破棄を扱う。架空の署名を使い AWS 通信を行わない。製品のシナリオは扱わない。
- 完了条件: 検証ページで起動中も操作でき、Worker 経由で 27 件の検査と Policy 差分を見られる。破棄して開き直すと旧キューが残らない。
- 依存: 1（#48）

### 5. [#52] Pyodide と wheel を固定して再取得を減らす

- 仕様参照: docs/browser-wasm-spike.md「計測」、scripts/browserAws/measure.ts
- 範囲: 必要な配布物の版・ハッシュ・ライセンスを確認し、同一オリジンで提供する。版別キャッシュと破損時の再取得を実装する。全画面のオフライン対応は含めない。
- 完了条件: 初回と再訪の時間・転送量を各 3 回比較できる。再訪で同じ大型 wheel の再転送がなく、配布物の版を変えると新しい版で起動する。
- 依存: 4（#51）

### 6. [#53] 起動状況とモード切替をお題の入口に表示する

- 仕様参照: spec.md §2・5、src/web/useExecutionEnvironment.ts、src/runner/app.ts
- 範囲: ブラウザ内 Hono と Worker をつなぎ、準備段階、実行可否、失敗理由、再試行、モード名を表示。切替時に破棄対象を示し、未対応のお題は実行不可とする。静的版でローカル接続を自動開始しない。
- 完了条件: Docker なしでブラウザを選ぶと準備状況が進み、取得失敗から再試行できる。ローカル版でモードを戻すと Docker の状態が見える。切替前の遅延応答が混入しない。
- 依存: 3（#50）、4（#51）

### 7. [#54] SNS の購読と SQS の許可を独立して反映する

- 仕様参照: spec.md §7、src/runner/{messagingGateway,queuePolicy}.ts、test/gateway_contract.ts、docs/browser-wasm-spike.md「SDK と互換性」
- 範囲: ブラウザ用 MessagingGateway でキュー・トピックと購読を管理し、Moto の許可取消差分を補う。多対多、再反映、購読一覧、解除を扱う。任意の IAM ポリシー評価は対象外。
- 完了条件: 検証ページで 2 キューを購読し片側の許可を外すと、その側の購読は残り通知だけが止まる。再許可で次の注文が 1 件届く。
- 依存: 3（#50）、4（#51）

### 8. [#55] 注文配送をブラウザ内で完結させる

- 仕様参照: spec.md §5・7、docs/poc-acceptance.md、src/runner/orders/provisioning/、src/runner/orders/runs/、src/web/orders/runs/
- 範囲: ブラウザモードに applyDesign、入力・受信、構成付き履歴を接続する。既存キャンバスを利用し、変更時と実行直前の再反映を維持する。永続保存は追加しない。
- 完了条件: Docker なしで注文を発行し、未確認から受信済みへの変化を見られる。監査キュー追加後に両方で同じ ID を確認でき、過去の構成を開ける。線を外すと以後は届かない。
- 依存: 6（#53）、7（#54）

### 9. [#56] 「最後の一撃は誰のもの？」の同期攻撃をブラウザ内で確定する

- 仕様参照: spec.md §8、src/runner/worldBoss/{emulatorWorldBossStore,verdictTransaction,confirmAttack,runManager}.ts、test/world_boss_store_contract.ts
- 範囲: ブラウザ用 WorldBossStore と実行別の記録を接続し、初期化、同期攻撃、競合再判定、端末の読直し、終了時の削除を通す。実験手順・非同期経路は含めない。
- 完了条件: HP3 でアオイが攻撃すると同じ攻撃 ID から確定 HP2、勝者なし、両端末の更新まで追える。終了後の新しい一局に前回の結果が混ざらない。
- 依存: 6（#53）

### 10. [#57] 実験装置の保留・同時解放・再送をブラウザで再現する

- 仕様参照: docs/world-boss.md §5 E2・E5、src/runner/worldBoss/{experimentRig,holdGate,observationWaiters,procedureRunner}.ts
- 範囲: 手順と観測番号、押下保留、解放、再送、観測待ちとタイムアウトの解除を接続する。別構成への流し直しは後続。
- 完了条件: HP1 で先に押したアオイを保留し、レンが勝つ履歴を確認できる。別 ID の同時解放と決定打再送でも勝者 1 人・HP0 のまま、双方の攻撃と再送が読める。
- 依存: 9（#56）

### 11. [#58] 集計ワーカーの待ち受けを中断可能にする

- 仕様参照: docs/world-boss.md §5 E3、src/runner/worldBoss/{asyncPath,tallyWorker,workerControl}.ts、test/integration/test_world_boss_async_path.ts
- 範囲: 実行別 SQS、短い受信を繰り返す期限管理、AbortSignal、停止・再開、再配送と終了処理を実装。受信済み処理を終えてから停止する。通知の保留は含めない。
- 完了条件: 空キュー待機中に停止でき、停止中に押すと受付済み・HP3、再開後は同じ ID で HP2 になる。再配送で二重減算せず、同期構成では停止不可の理由が出る。
- 依存: 7（#54）、10（#57）

### 12. [#59] 端末ごとの通知遅延をブラウザで観察する

- 仕様参照: docs/world-boss.md §5 E4、src/runner/worldBoss/{notificationDelivery,notificationHold,terminalReflection}.ts
- 範囲: 確定更新から端末への通知、保留と解放、版による古い通知の除外をつなぐ。読直し構成との差を維持し、SNS リソースは追加しない。
- 完了条件: アオイへの通知を保留してレンが討伐すると、確定 HP0 とアオイの HP1 が並ぶ。解放後に HP0 へ揃い、旧版が遅れても戻らない。
- 依存: 10（#57）

### 13. [#60] 障害からの復旧と構成をまたぐ再実行を通す

- 仕様参照: docs/world-boss.md §5 E6、src/runner/worldBoss/{rerun,runRegistry,missingTable}.ts、test/integration/test_world_boss_rerun.ts
- 範囲: Worker 異常終了時の要求失敗と再初期化、古い実行の終了、保存した手順の新 ID での再生、適用不能手順と比較を扱う。ページを閉じた後の復元は対象外。
- 完了条件: 実行中に Worker を停止すると失敗箇所が見え、架空の成功は増えない。復旧後に通知から読直しへ流し直すと前後の表示差と適用不能理由が読め、古い通知は届かない。
- 依存: 11（#58）、12（#59）

### 14. [#61] 注文配送と E1〜E6 のブラウザ結合試験を追加する

- 仕様参照: docs/poc-acceptance.md、docs/world-boss-acceptance.md、test/integration/、.cursor/skills/verify-kumuzu/
- 範囲: 既存フィクスチャと期待値を共有し、Playwright から実 Worker と製品 UI を動かす。外部 runner・AWS 通信の不在と失敗時の画像も検査する。Docker 試験は維持する。
- 完了条件: 実行記録から注文 ID、E1〜E6 の確定 HP、勝者、端末表示、再送、障害復旧を追える。誤った期待値を入れると対象場面で失敗し画像が残る。
- 依存: 8（#55）、13（#60）

### 15. [#62] 静的配信用ビルドを検証する

- 仕様参照: docs/browser-wasm-spike.md「計測」、vite.config.ts、package.json
- 範囲: ブラウザ既定の静的ビルド、サブパスでの Worker と WASM の参照、MIME、キャッシュ更新、配布物のライセンス表示を確認する。公開操作は別 Issue。
- 完了条件: dist をサブパスで静的配信し、クリーンなブラウザで両お題を開ける。ローカル実行部・第三者 CDN への通信がなく、再訪で依存を再利用できる。
- 依存: 5（#52）、14（#61）

### 16. [#63] CI で静的ビルドとブラウザ試験を継続する

- 仕様参照: package.json、test/integration/、docs/browser-wasm-spike.md「検証範囲」
- 範囲: 新規 .github/workflows で依存固定、整形、lint、型、単体、ビルド、Chromium 結合試験を実行する。失敗時の画像を保存する。公開権限は付与しない。
- 完了条件: PR のチェックから合否を確認できる。配送や HP の期待値が崩れた場合は失敗した画面を開ける。
- 依存: 15（#62）

### 17. [#64] 静的サイトを公開し README から試せるようにする

- 仕様参照: spec.md §1・2・5、README.md、docs/world-boss-playtest.md
- 範囲: 配信先を決定し、検証済み成果物のデプロイとロールバックを用意する。公開 URL、初回待ち時間、状態の寿命、Docker 版との差と従来の起動手順を記載する。共有バックエンドは設けない。
- 完了条件: 新規ブラウザで README の URL を開くだけで注文配送と「最後の一撃は誰のもの？」を試せる。別タブと状態を共有せず、更新時に何が消えるかを事前に確認できる。
- 依存: 16（#63）
