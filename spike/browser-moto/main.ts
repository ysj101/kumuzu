import type { loadPyodide } from "pyodide";
import bridge from "./bridge.py?raw";
import { probe } from "./probe.ts";

const base = "https://cdn.jsdelivr.net/pyodide/v0.29.3/full/";
const log = (x: string) => {
  console.log(x);
  document.querySelector("pre")?.append(x + "\n");
};
const timings: Record<string, number> = {};
let last = performance.now();
function mark(label: string) {
  const now = performance.now();
  timings[label] = Math.round(now - last);
  last = now;
  log(label + "  " + timings[label] + " ms");
}
async function run() {
  log("Pyodide 0.29.3 を起動中…");
  const loader: { loadPyodide: typeof loadPyodide } = await import(
    /* @vite-ignore */ base + "pyodide.mjs"
  );
  const py = await loader.loadPyodide({ indexURL: base });
  mark("Pyodide");
  const installStart = last;
  await py.loadPackage(["micropip", "cryptography", "pyyaml", "markupsafe", "ssl"]);
  await py.runPythonAsync(`
import micropip
await micropip.install(["moto==5.2.7","flask","flask-cors","py-partiql-parser==0.6.3","docker"])
`);
  mark("install");
  const installEnd = last;
  py.runPython(bridge);
  mark("import + WSGI");
  const dispatch = py.globals.get("dispatch");
  const handler = (service: string) => ({
    async handle(request: {
      method: string;
      path: string;
      hostname: string;
      headers: Record<string, string>;
      body?: unknown;
    }) {
      const body =
        request.body instanceof Uint8Array
          ? new TextDecoder().decode(request.body)
          : (request.body ?? "");
      const response = JSON.parse(dispatch(service, JSON.stringify({ ...request, body })));
      return { response: { ...response, body: new TextEncoder().encode(response.body) } };
    },
  });
  const config = (service: string) => ({
    region: "us-east-1",
    endpoint: "https://" + service + ".us-east-1.amazonaws.com",
    credentials: { accessKeyId: crypto.randomUUID(), secretAccessKey: crypto.randomUUID() },
    maxAttempts: 1,
    disableHostPrefix: true,
    requestHandler: handler(service),
  });
  let failed = 0;
  let count = 0;
  await probe(
    config,
    (name, ok) => {
      if (count++ === 0) {
        mark("first API");
        timings.ready = Math.round(performance.now());
        log("navigation → CreateQueue  " + timings.ready + " ms");
      }
      if (!ok) failed++;
      log((ok ? "PASS" : "FAIL") + "  " + name);
    },
    log,
  );
  // 並列取得の重複を除き、install 中にリソースを待った区間の和を取る。
  let end = installStart;
  let busy = 0;
  for (const entry of performance.getEntriesByType("resource")) {
    if (entry.startTime >= installEnd) break;
    const until = Math.min(installEnd, entry.startTime + entry.duration);
    busy += Math.max(0, until - Math.max(entry.startTime, end));
    end = Math.max(end, until);
  }
  timings.fetchWindow = Math.round(busy);
  log("install 内の取得区間 " + timings.fetchWindow + " ms");
  dispatch.destroy();
  document.body.dataset.result = JSON.stringify({ timings, count, failed });
  log(count - failed + "/" + count + " checks");
}
run().catch((e) => {
  log(String(e));
  document.body.dataset.error = "true";
});
