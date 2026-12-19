import { areaCanvasOf, boxOf, pointIn, dragTo } from "../browser/private_database_page.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, type Page } from "playwright";
import { preview } from "vite";

const act = async (page: Page, challenge: string) => {
  const click = async (name: string) => page.getByRole("button", { name }).click();
  if (challenge === "orders") {
    await click("SQS キュー");
    await page
      .getByRole("article", { name: /SQS キュー/ })
      .getByText(/利用可能/)
      .waitFor();
  } else if (challenge === "reservation") {
    await page.getByRole("textbox").fill("先着順に確保する");
    for (const name of ["設計を記録して試す", "即時確保", "申込を受付", "購入権を割り当てる"])
      await click(name);
    await page
      .getByText(/確定 99.*確保中 1.*残り 0/)
      .first()
      .waitFor();
  } else if (challenge === "world-boss") {
    await click("攻撃を1件送る");
    await page.getByRole("button", { name: "受付の後にSQSを追加" }).waitFor();
  } else {
    const { canvas, palette } = await areaCanvasOf(page);
    await dragTo(page, palette("VPC"), pointIn(await boxOf(canvas), 0.4, 0.3));
    await page
      .getByText(/利用可能/)
      .first()
      .waitFor();
  }
};

test(
  "4題を直接開いてWASM取得失敗から再試行し、操作後に再読み込みできる",
  { skip: process.env.VITE_BROWSER_AWS === "moto" },
  async () => {
    const base = process.env.KUMUZU_STATIC_BASE ?? "/kumuzu/";
    const server = process.env.KUMUZU_PUBLIC_URL
      ? undefined
      : await preview({ base, preview: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
    const root = process.env.KUMUZU_PUBLIC_URL ?? server?.resolvedUrls?.local[0];
    assert.ok(root);
    const browser = await chromium.launch({ executablePath: process.env.CHROME });
    try {
      for (const challenge of ["orders", "reservation", "world-boss", "private-database"]) {
        const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
        const unwanted: string[] = [];
        page.context().on("request", (req) => {
          const url = new URL(req.url());
          if (
            url.origin !== new URL(root).origin ||
            /pyodide|python_stdlib|\.whl/i.test(url.pathname)
          )
            unwanted.push(url.href);
        });
        await page.context().route("**/*.wasm", (route) => route.abort(), { times: 1 });
        await page.goto(new URL("challenges/" + challenge + "/", root).href);
        await page.getByRole("button", { name: "再試行", exact: true }).first().click();
        const notice = page.locator(".environment-notice");
        await notice.waitFor({ state: "hidden", timeout: 90000 });
        await act(page, challenge);
        await page.reload();
        await page.waitForLoadState("networkidle");
        await notice.waitFor({ state: "hidden", timeout: 90000 });
        await act(page, challenge);
        assert.deepEqual(unwanted, []);
        await page.close();
      }
    } finally {
      await browser.close();
      await server?.close();
    }
  },
);
