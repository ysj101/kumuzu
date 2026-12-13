import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";

const mode = process.argv[2];
if (mode !== "docker" && mode !== "moto") throw Error("drive.ts docker | moto");
const dir = ".verify-evidence/" + mode + "-" + Date.now();
await mkdir(dir, { recursive: true });
console.log(dir);
const capture = (page: Page, name: string) =>
  page.screenshot({ path: dir + "/" + name + ".png", fullPage: true });

async function order(page: Page) {
  await page.goto("http://127.0.0.1:5173/");
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  await button(/注文を配送担当に知らせる/).click();
  const add = async (kind: string, name: string) => {
    await button(kind).click();
    const card = page.getByRole("article", { name: new RegExp(kind) });
    const field = card.getByLabel("名前");
    await field.fill(name);
    await field.press("Enter");
    await card.getByText(/利用可能/).waitFor();
    return card;
  };
  const topic = await add("SNS トピック", "orders");
  const queue = await add("SQS キュー", "shipping");
  await topic.getByRole("button", { name: "つなぐ" }).click();
  await queue.getByRole("button", { name: "ここへつなぐ" }).click();
  await page.getByText("購読中", { exact: true }).waitFor();
  await capture(page, "01-connected");
  await page.getByLabel("入力先").selectOption({ label: "orders（SNS トピック）" });
  const payload = JSON.stringify({ orderId: "verify-" + Date.now() });
  await page.getByLabel("流すデータ").fill(payload);
  await button("トピックへ発行").click();
  await page
    .getByText(/API が受け付けた/)
    .first()
    .waitFor();
  const result = page.getByRole("region", { name: "結果を調べる" });
  await result.getByText(/未確認/).waitFor();
  await capture(page, "02-accepted");
  await button("受信して調べる").click();
  await result.getByText(payload, { exact: true }).waitFor();
  await capture(page, "03-received");
}

async function moto(page: Page) {
  await page.goto("http://127.0.0.1:5199/spike/browser-moto/");
  await page.waitForSelector("body[data-result],body[data-error]", { timeout: 180000 });
  await capture(page, "result");
  const result = await page.locator("body").getAttribute("data-result");
  if (!result || JSON.parse(result).failed || JSON.parse(result).count < 19)
    throw Error(await page.locator("pre").innerText());
  console.log(result);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  try {
    await (mode === "docker" ? order : moto)(page);
  } catch (error) {
    await capture(page, "failure");
    throw error;
  }
} finally {
  await browser.close();
}
