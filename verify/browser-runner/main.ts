import { createBrowserRuntime } from "../../src/web/runtime/browserRuntime.ts";

type Probe = { label: string; method: "GET" | "POST"; path: string; body?: string };

const PROBES: Probe[] = [
  { label: "疎通", method: "GET", path: "/api/health" },
  { label: "注文配送の履歴", method: "GET", path: "/api/runs" },
  { label: "「最後の一撃は誰のもの？」の記録", method: "GET", path: "/api/world-boss/runs" },
  { label: "AWS の状態", method: "GET", path: "/api/emulator" },
  { label: "壊れた JSON", method: "POST", path: "/api/runs/input", body: "{" },
  { label: "構成として読めない", method: "POST", path: "/api/design/apply", body: '{"nodes":"x"}' },
];

const { transport } = createBrowserRuntime();
const rows = document.querySelector("tbody");

const cell = (text: string, pre = false): HTMLTableCellElement => {
  const td = document.createElement("td");
  if (pre) {
    const block = document.createElement("pre");
    block.textContent = text;
    td.append(block);
  } else {
    td.textContent = text;
  }
  return td;
};

const run = async (probe: Probe): Promise<void> => {
  const response = await transport(
    new Request(new URL(probe.path, window.location.origin), {
      method: probe.method,
      headers: probe.body === undefined ? undefined : { "content-type": "application/json" },
      body: probe.body,
    }),
  );
  const row = document.createElement("tr");
  row.dataset.path = probe.path;
  row.dataset.status = String(response.status);
  row.append(
    cell(probe.label),
    cell(`${probe.method} ${probe.path}${probe.body === undefined ? "" : ` ${probe.body}`}`),
    cell(String(response.status)),
    cell(await response.text(), true),
  );
  rows?.append(row);
};

const runAll = async (): Promise<void> => {
  for (const probe of PROBES) {
    await run(probe);
  }
  document.body.dataset.done = "true";
};

void runAll();
