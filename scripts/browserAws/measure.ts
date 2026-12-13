// 確認ページ（/verify/browser-aws/）を、新しいブラウザ文脈での初回と、同じ文脈での再訪とで、各 3 回開いて測る。
// 使い方: pnpm dev:web を起動してから node scripts/browserAws/measure.ts [確認ページの URL]
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, type BrowserContext, type Request } from "playwright";
import manifestJson from "../../src/browserAws/distribution/manifest.json" with { type: "json" };
import { distributionManifestSchema } from "../../src/browserAws/distribution/manifestSchema.ts";

const ROUNDS = 3;
const READY_TIMEOUT_MS = 180_000;
const LARGE_PACKAGES = ["botocore", "moto"];
const BYTES_PER_MB = 1_000_000;

const pageUrl = process.argv[2] ?? "http://127.0.0.1:5173/verify/browser-aws/";
const manifest = distributionManifestSchema.parse(manifestJson);
const largeFiles = [
  ...manifest.packages
    .filter(({ name }) => LARGE_PACKAGES.includes(name))
    .map(({ fileName }) => fileName),
  "pyodide.asm.wasm",
];
const evidenceDirectory = `.verify-evidence/measure-distribution-${Date.now()}`;

type Visit = {
  readyMs: number;
  transferredBytes: number;
  largeFileTransfers: Record<string, number>;
  distribution: unknown;
};

const visit = async (context: BrowserContext, label: string): Promise<Visit> => {
  const transfers: { url: string; bytes: number }[] = [];
  const record = async (request: Request) => {
    const sizes = await request.sizes();
    transfers.push({
      url: request.url(),
      bytes: sizes.responseBodySize + sizes.responseHeadersSize,
    });
  };
  const listener = (request: Request) => void record(request);
  context.on("requestfinished", listener);
  const page = await context.newPage();
  await page.goto(pageUrl);
  await page.waitForSelector("body[data-ready-at-ms]", { timeout: READY_TIMEOUT_MS });
  await page.screenshot({ path: `${evidenceDirectory}/${label}.png`, fullPage: true });
  const body = page.locator("body");
  const readyMs = Number(await body.getAttribute("data-ready-at-ms"));
  const distribution: unknown = JSON.parse(
    (await body.getAttribute("data-distribution")) ?? "null",
  );
  await page.close();
  context.off("requestfinished", listener);
  const largeFileTransfers = Object.fromEntries(
    largeFiles.map((fileName) => [
      fileName,
      transfers.filter(({ url, bytes }) => url.endsWith(`/${fileName}`) && bytes > 0).length,
    ]),
  );
  return {
    readyMs,
    transferredBytes: transfers.reduce((sum, { bytes }) => sum + bytes, 0),
    largeFileTransfers,
    distribution,
  };
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
};

const summary = (visits: Visit[]) => ({
  readyMs: { median: median(visits.map((v) => v.readyMs)), each: visits.map((v) => v.readyMs) },
  transferredMb: visits.map((v) => Number((v.transferredBytes / BYTES_PER_MB).toFixed(2))),
  largeFileTransfers: visits.map((v) => v.largeFileTransfers),
  distribution: visits.map((v) => v.distribution),
});

await mkdir(evidenceDirectory, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const cold: Visit[] = [];
  const warm: Visit[] = [];
  for (let round = 1; round <= ROUNDS; round++) {
    const context = await browser.newContext();
    cold.push(await visit(context, `cold${round}`));
    warm.push(await visit(context, `warm${round}`));
    await context.close();
  }
  const result = {
    distributionVersion: manifest.distributionVersion,
    cold: summary(cold),
    warm: summary(warm),
  };
  await writeFile(`${evidenceDirectory}/result.json`, `${JSON.stringify(result, null, 2)}\n`);
  console.log(evidenceDirectory);
  const rows = [cold, warm].flatMap((visits, index) =>
    visits.map((each, round) => ({
      visit: `${index === 0 ? "初回" : "再訪"}${round + 1}`,
      readyMs: each.readyMs,
      transferredMb: Number((each.transferredBytes / BYTES_PER_MB).toFixed(2)),
      ...each.largeFileTransfers,
    })),
  );
  console.table(rows);
} finally {
  await browser.close();
}
