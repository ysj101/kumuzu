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

実行手順は [SKILL.md](../SKILL.md) を参照。docker の一回で上の二行を確認する。
