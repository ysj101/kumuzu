# AWS Emulator のブラウザ版

[aws/aws-emulator の固定コミット](https://github.com/aws/aws-emulator/tree/813af480bf7f16d5418b64e4f5644a74a7da11c5) を、Rust 1.100.0、wasm32-wasip1、WASI SDK 34 でビルドする。Docker 版は公式 RPM 1.0.1046 を使用する。両者のリリースは独立している。

## 手元で再現する

Node 26、pnpm 10.30.2、git、rustup、curl、shasum、tar、CMake とホストのビルドツールがある Linux x86_64 または macOS arm64 で実行する。初回は Rust と WASI SDK の取得、サービスのコンパイルに時間がかかる。

```sh
pnpm install --frozen-lockfile
pnpm wasm:build
pnpm exec playwright install chromium
export VITE_BROWSER_AWS=wasm
pnpm test:moto
pnpm test:browser
pnpm exec vite build --mode static --base /kumuzu/
pnpm test:static
```

検証版では VITE_BROWSER_AWS=wasm を設定して開発サーバーを起動する。実行環境はブラウザ内を選ぶ。起動に失敗しても自動切り替えは行わない。Worker ごとにインメモリの状態を作り、再試行で破棄する。

## 移植範囲

- wasm/prepare.mjs が固定版の通常依存をたどり、サービスと共通処理を含むワークスペースを作る。解決結果は wasm/Cargo.lock で固定する。
- AWS SDK v3 の HTTP 要求を Worker 内で MultiServiceRouter に渡す。4サービスは同一の InMemoryEngine を共有する。署名の検証は公式のインプロセス試験と同様に無効。実アカウントの認証情報は使用しない。
- HTTP リスナー、テレメトリ送信・保存、JSONata 式評価は使用できない。WASI の単一スレッドで動かし、共有メモリや COOP・COEP を要求しない。SQS の待機はメイン側から短い受信を繰り返す。SNS の許可はサービス自身が判定する。
- 注文 DB の結果は読み戻した設定に基づく判定であり、実サーバーへ通信しない。

## 配布時の表示

サービス本体は CC0-1.0、vendor は Apache-2.0。変更内容、原文、NOTICE、依存クレートの表示は wasm/notices.mjs で public/browser-aws/wasm-licenses.txt に集め、WASM と一緒に配布する。JavaScript の WASI 実装は @bjorn3/browser_wasi_shim。外部の移植例のコードやバイナリは同梱しない。
