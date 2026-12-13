import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { RUNNER_ORIGIN } from "./src/runner/address.ts";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    proxy: { "/api": RUNNER_ORIGIN },
  },
  // Pyodide は自分の場所から wasm や標準ライブラリを読むので、事前の束ね直しをしない
  optimizeDeps: { exclude: ["pyodide"] },
  // ブラウザ内の AWS の Worker は Pyodide を動的に読み込むので、モジュール形式で出す
  worker: { format: "es" },
});
