import { existsSync, readFileSync } from "node:fs";
import { appendFile, copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { challengePaths } from "./src/web/challengePaths.ts";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { RUNNER_ORIGIN } from "./src/runner/address.ts";

export default defineConfig(({ mode }) => {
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
        // import に失敗した URL をブラウザが記憶しても、同じ版にクエリを付けて再試行できるようにする。
        transformIndexHtml(_, { bundle }) {
          const sdk = Object.values(bundle ?? {}).find(
            (file) =>
              file.type === "chunk" && file.facadeModuleId?.endsWith("/sdkPrivateNetwork.ts"),
          );
          if (sdk) return [{ tag: "meta", attrs: { name: "kumuzu-ec2", content: sdk.fileName } }];
        },
        async writeBundle({ dir }, bundle) {
          // GitHub Pages は任意のパスをルートの index.html に書き換えない。
          if (!dir || !bundle["index.html"]) return;
          // Vite のライセンス一覧には別ビルドの Worker だけが使う依存が入らない。
          const shim = "node_modules/@bjorn3/browser_wasi_shim";
          await appendFile(
            path.join(dir, "javascript-licenses.txt"),
            "\n## @bjorn3/browser_wasi_shim (MIT)\n\n" +
              readFileSync(path.join(shim, "LICENSE-MIT"), "utf8"),
          );
          if (mode === "static") {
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
      copyPublicDir: mode !== "static",
      rolldownOptions: { input: ["index.html", "licenses.html"] },
      license: { fileName: "javascript-licenses.txt" },
    },
    server: {
      host: "127.0.0.1",
      proxy: { "/api": RUNNER_ORIGIN },
    },
    worker: { format: "es" },
  };
});
