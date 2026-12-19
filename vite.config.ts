import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { challengePaths } from "./src/web/challengePaths.ts";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { RUNNER_ORIGIN } from "./src/runner/address.ts";

export default defineConfig(({ mode }) => {
  const wasm = process.env.VITE_BROWSER_AWS
    ? process.env.VITE_BROWSER_AWS === "wasm"
    : mode === "static";
  const digest = existsSync(".kumuzu/wasm.sha256")
    ? readFileSync(".kumuzu/wasm.sha256", "utf8").trim()
    : "";
  return {
    define: {
      "import.meta.env.VITE_WASM_DIGEST": JSON.stringify(digest),
    },
    plugins: [
      react(),
      {
        name: "challenge-pages",
        apply: "build",
        async writeBundle({ dir }, bundle) {
          // GitHub Pages は任意のパスをルートの index.html に書き換えない。
          if (!dir || !bundle["index.html"]) return;
          if (wasm) {
            await mkdir(path.join(dir, "browser-aws"), { recursive: true });
            for (const file of [
              "favicon.svg",
              "browser-aws/wasm-licenses.txt",
              "browser-aws/" + digest + ".wasm",
            ])
              await copyFile(path.join("public", file), path.join(dir, file));
          }
          for (const route of challengePaths) {
            const target = path.join(dir, route);
            await mkdir(target, { recursive: true });
            await copyFile(path.join(dir, "index.html"), path.join(target, "index.html"));
          }
        },
      },
    ],
    build: {
      copyPublicDir: !wasm,
      rolldownOptions: { input: ["index.html", "licenses.html"] },
      license: { fileName: "javascript-licenses.txt" },
    },
    server: {
      host: "127.0.0.1",
      proxy: { "/api": RUNNER_ORIGIN },
    },
    // Pyodide は自分の場所から wasm や標準ライブラリを読むので、事前の束ね直しをしない
    optimizeDeps: { exclude: ["pyodide"] },
    // ブラウザ内の AWS の Worker は Pyodide を動的に読み込むので、モジュール形式で出す
    worker: { format: "es" },
  };
});
