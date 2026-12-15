# ブラウザ内の AWS のターミナル：画面と起動の流れ（#82）

## 範囲

- 画面下に開閉できるターミナルを足し、お題の入口と両お題の画面から開けるようにする（`src/web/terminal/`）
- Worker の状態の変化を 1 行ずつ記録する。記録はタブのメモリにだけ持ち、上限を超えたら古いものから捨てる（`src/browserAws/activityLog.ts`）
- 状態から行を作る規則と、上限で切る規則は純粋関数に分ける（`lifecycleActivity.ts`、`awsActivity.ts`）
- 記録は実行環境（`Runtime.activity`）が持ち、再試行で Worker を作り直しても続けて残す。ローカルの実行環境は `null` で、ターミナルを出さない

## 扱わないもの

- AWS への API 呼び出しの行（#83）

## 確かめ方

- `pnpm test`（`test_activity_log`、`test_lifecycle_activity`、`test_terminal_line`、`test_runtimes`）
- `node --test test/browser/test_browser_terminal.ts`（実際の Pyodide と Moto で、起動・停止・再試行の行が順に並ぶ）
