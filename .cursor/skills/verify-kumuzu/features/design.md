# 注文配送の構成

## Sub-features

お題の選択、SNS と SQS の配置、改名、購読の反映。

## How to get to it (user POV)

トップで「注文を配送担当に知らせる」を選ぶ。SNS トピックと SQS キューを置き、orders と shipping に改名する。トピックの「つなぐ」からキューの「ここへつなぐ」を押す。

## Driving it with Playwright

drive.ts docker の add は article ごとに「名前」を入力し Enter で確定する。両方の「利用可能」と線の「購読中」を待って 01-connected.png を残す。

## Gotchas

同名コンテナが別作業で稼働中だと、この worktree に証明書が無く emulator:status は「停止中」となる。今回も既存の 9297 を使えず、通常の start は「AWS Emulator が応答しません」で終了した。既存コンテナは維持し、worktree 内の一時コピーで location.ts のポートを 9397、コンテナ名を kumuzu-verify-wasm-9397 に限定変更した。既存イメージを runContainerArgs で専用起動し、コピー側の pnpm emulator:start と pnpm dev で通した。競合時は専用環境を確保し、他作業の証明書を転用しない。
