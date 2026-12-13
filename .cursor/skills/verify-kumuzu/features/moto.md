# ブラウザ内 Moto

## Sub-features

Pyodide 起動、インストール、WSGI 初期化、SDK 互換性、追加のポリシー検査。

## How to get to it (user POV)

専用 Vite の http://127.0.0.1:5199/spike/browser-moto/ を開く。自動実行され、時間とコマンドごとの結果が並ぶ。

## Driving it with Playwright

drive.ts moto は body の data-result または data-error を最大 180 秒待ち、全画面を保存する。27 件のチェックと Policy 行を読む。数値比較は計測コマンドの JSON を使う。

## Gotchas

初回は外部配布物を取得する。更新すると状態が消える。Policy 解除後の配送は既知差分で、27 件の API 検査とは別に表示する。製品のお題画面はまだ Docker 版のみ。
