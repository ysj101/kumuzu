# 確認する機能

| 機能 | Drive 引数 | 証拠 |
|---|---|---|
| [注文配送の構成](design.md) | docker | 01-connected.png |
| [発行と観察](orders.md) | docker | 02-accepted.png、03-received.png |
| [ブラウザ内 Moto](moto.md) | moto | result.png |
| ブラウザ内の指定（`?mode=browser`） | browser-mode | browser-orders-preparing.png、browser-world-boss-preparing.png |
| タブの中の実行部（/verify/browser-runner/） | browser-runner | browser-runner.png |
| ローカルでエミュレーターに届かないときの起動案内 | docker-down | docker-down.png |
| Worker の Moto（/verify/browser-aws/） | aws-worker | worker-starting.png、worker-probe.png、worker-reopened.png |
| 配布物のキャッシュと壊れたときの取り直し | distribution-cache | distribution-refetched.png |
| 許可の取り消しと再許可（ブラウザ内の窓口） | revoke | revoke.png |
| ブラウザ内の世界ボス戦 E1 と終了後の一局 | browser-e1 | e1-1-started.png、e1-2-confirmed-and-refreshed.png、e1-3-next-run.png |
| ブラウザ内の世界ボス戦 E2・同時解放・E5 の手順 | browser-rig | rig-e2.png、rig-release-together.png、rig-e5-procedure.png |
| ブラウザ内の世界ボス戦 E3（集計停止） | browser-e3 | e3-1-sync-not-applicable.png、e3-2-stopped.png、e3-3-resumed.png |
| ブラウザ内の世界ボス戦 E4（片側の表示遅延） | browser-e4 | e4-1-held.png、e4-2-released.png |
| ブラウザ内の E6 の確認（Worker の破棄と起こし直し） | browser-outage | outage-checks.png |
| ブラウザ内の世界ボス戦 E6（製品の画面） | browser-e6 | e6-1-stopped.png、e6-2-rerun-compared.png |
| ブラウザ内の注文配送（受け入れの流れ） | browser-orders | orders-1-accepted-unconfirmed.png 〜 orders-6-after-removing-line.png |
| お題の入口の実行環境（準備・切り替え・遅れた応答） | mode-entry | mode-browser-preparing.png、mode-browser-ready.png、mode-switch-confirm.png、mode-local-docker.png、mode-after-switch.png |

実行手順は [SKILL.md](../SKILL.md) を参照。docker の一回で上の二行を確認する。
