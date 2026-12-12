import { mkdir, writeFile } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { createServer } from "vite";

const directory = ".verify-evidence/" + Date.now();
await mkdir(directory, { recursive: true });
const server = await createServer({
  configFile: false,
  cacheDir: "node_modules/.vite-moto",
  server: { host: "127.0.0.1", port: 5199, strictPort: true, hmr: false },
  optimizeDeps: {
    noDiscovery: true,
    include: ["zod", "@aws-sdk/client-sqs", "@aws-sdk/client-dynamodb", "@aws-sdk/client-sns"],
  },
});
await server.listen();
const url = "http://127.0.0.1:5199/spike/browser-moto/";
console.log(url);

async function sample(page: Page, label: string) {
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  let bytes = 0;
  const hosts = new Map<string, string>();
  const transferred: Record<string, number> = {};
  session.on("Network.requestWillBeSent", (e) =>
    hosts.set(e.requestId, new URL(e.request.url).hostname),
  );
  const cached = new Set<string>();
  session.on("Network.requestServedFromCache", (e) => cached.add(e.requestId));
  session.on("Network.responseReceived", (e) => {
    if (e.response.fromDiskCache) cached.add(e.requestId);
  });
  session.on("Network.loadingFinished", (e) => {
    if (cached.has(e.requestId)) return;
    bytes += e.encodedDataLength;
    const host = hosts.get(e.requestId) ?? "unknown";
    transferred[host] = (transferred[host] ?? 0) + e.encodedDataLength;
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text());
  });
  page.on("pageerror", (error) => console.error(error.message));
  await page.goto(url);
  try {
    await page.waitForSelector("body[data-result],body[data-error]", { timeout: 180000 });
    const data = await page.locator("body").getAttribute("data-result");
    if (!data) throw Error(await page.locator("pre").innerText());
    const { timings, count, failed } = JSON.parse(data);
    const policy = await page
      .locator("pre")
      .innerText()
      .then((text) => text.split("\n").find((line) => line.includes("Policy")));
    const row = {
      label,
      ...timings,
      bytes,
      transferred,
      policy,
      cached: cached.size,
      count,
      failed,
    };
    console.log(row);
    if (failed) process.exitCode = 1;
    await writeFile(directory + "/" + label + ".json", JSON.stringify(row, null, 2));
    return row;
  } finally {
    await page.screenshot({ path: directory + "/" + label + ".png", fullPage: true });
  }
}
async function measure() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    console.log(browser.version(), directory);
    const rows = [];
    for (let i = 1; i <= 3; i++) {
      const context = await browser.newContext({ viewport: { width: 1080, height: 1100 } });
      for (const mode of ["cold", "warm"]) {
        const page = await context.newPage();
        rows.push(await sample(page, mode + i));
        await page.close();
      }
      await context.close();
    }
    for (const mode of ["cold", "warm"]) {
      for (const key of [
        "Pyodide",
        "install",
        "import + WSGI",
        "first API",
        "ready",
        "fetchWindow",
        "bytes",
      ]) {
        const values = rows
          .filter((r) => r.label.startsWith(mode))
          .map((r) => r[key])
          .sort((a, b) => a - b);
        console.log(mode, key, values[1], values);
      }
    }
  } finally {
    await browser.close();
  }
}
if (!process.argv.includes("--serve")) {
  try {
    await measure();
  } finally {
    await server.close();
  }
}
