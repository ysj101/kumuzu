# ブラウザ内 AWS Emulator WASM

`pnpm wasm:build` と `pnpm dev:web` のあと、別端末で以下を実行する。

```sh
node .cursor/skills/verify-kumuzu/scripts/drive.ts aws-worker
```

http://127.0.0.1:5173/verify/browser-aws/ で起動中の操作、API 検査、開き直した後にキューが残らないことを確認する。出力の passed と count が一致し、amazonaws.com への通信が 0 件であることを確認する。既知の差分は notes に出る。

起動時間と転送量は `pnpm browser-aws:measure` で初回と再訪を各 3 回計測する。
