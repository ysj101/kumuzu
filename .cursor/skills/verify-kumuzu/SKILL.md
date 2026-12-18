---
name: verify-kumuzu
description: kumuzu の注文配送を Docker 版の画面から検証し、ブラウザ内 Moto の API 互換性と起動時間を Playwright で記録する。注文配送 UI、runner、エミュレーター境界、ブラウザ内の実行環境の変更確認に使う。
---

リポジトリ直下で実行する。[操作別の確認点](features/README.md) から対象を選ぶ。

## Launch

先に Doctor で占有状況を確認する。Docker 版は端末 A で以下を実行する。起動したコンテナの ID を控える。

```sh
pnpm emulator:start
docker ps --filter name=^kumuzu-aws-emulator$ --format '{{.ID}}'
pnpm dev
```

ブラウザ版は配布物を用意する。すでに pnpm dev が起動中なら dev:web の追加起動は不要。

```sh
pnpm browser-aws:vendor
pnpm dev:web
```

## Doctor

- Node 24 以上、pnpm、依存を確認する。初回は `pnpm install --frozen-lockfile` と `pnpm exec playwright install chromium`。手元の Chromium 実行ファイルを使う場合は環境変数 CHROME に絶対パスを指定できる。
- Docker 版は `docker info --format '{{.ServerVersion}}'`、`docker ps -a --filter name=^kumuzu-aws-emulator$ --format '{{.ID}} {{.Status}}'`、`pnpm emulator:status` を照合する。他作業のコンテナがあれば起動・停止・テスト投入を避ける。[競合時の記録](features/design.md) を参照。
- Web は 5173、Docker 版はさらに 8787、9297 を使う。Docker 版は起動後に `curl -fsS http://127.0.0.1:5173/api/emulator` の reachable が true になるまで待つ。

## Drive

```sh
node .cursor/skills/verify-kumuzu/scripts/drive.ts docker
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-mode
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-runner   # pnpm dev:web だけを起動して実行
node .cursor/skills/verify-kumuzu/scripts/drive.ts docker-down      # エミュレーターに届かない実行部で実行
node .cursor/skills/verify-kumuzu/scripts/drive.ts aws-worker       # pnpm browser-aws:vendor と pnpm dev:web のあとで実行
node .cursor/skills/verify-kumuzu/scripts/drive.ts distribution-cache
node .cursor/skills/verify-kumuzu/scripts/drive.ts mode-entry       # pnpm dev とエミュレーターを起動して実行
node .cursor/skills/verify-kumuzu/scripts/drive.ts revoke
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-orders   # ローカル実行部を止めて実行
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-e1
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-rig
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-e3
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-e4
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-outage
node .cursor/skills/verify-kumuzu/scripts/drive.ts browser-e6
pnpm browser-aws:measure                                           # 初回と再訪を各 3 回
```

必要な行だけ実行する。Moto の API 検査と再起動の確認には aws-worker を使う。

## Evidence

標準出力の `.verify-evidence/<モード>-<時刻>/` 内の PNG を開き、発行前後と受信結果、または API 検査の合格数と差分を報告する。失敗時は failure.png と失敗した操作を添える。計測コマンドは別の時刻ディレクトリへ PNG と JSON を残す。証拠をコミットしない。

## Cleanup

ヘルパーは自分の Chromium だけを finally で閉じる。自分で開いた dev / dev:web の端末だけ Ctrl+C で止める。開始前に存在せず、自分が起動したコンテナだけを控えた ID で `docker stop <ID>` する。共有名で一律に停止しない。スクリーンショット・JSON は残す。

## Helpers

[drive.ts](scripts/drive.ts) は Node の TypeScript 直接実行を利用する。起動時間の計測には Web サーバーを起動したまま `pnpm browser-aws:measure` を使う。
