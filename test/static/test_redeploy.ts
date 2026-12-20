import assert from "node:assert/strict";
import { cp, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { chromium, type Page } from "playwright";
import { build, preview } from "vite";
import { retainPagesAssets } from "../../scripts/retainPagesAssets.ts";
import { areaCanvasOf, boxOf, dragTo, pointIn } from "../browser/private_database_page.ts";

const base = process.env.KUMUZU_STATIC_BASE ?? "/kumuzu/";
const sdk = (page: Page) => page.locator('meta[name="kumuzu-ec2"]').getAttribute("content");

async function placeVpc(page: Page) {
  const { canvas, palette } = await areaCanvasOf(page);
  await page.locator(".environment-notice").waitFor({ state: "hidden" });
  await dragTo(page, palette("VPC"), pointIn(await boxOf(canvas), 0.4, 0.3));
}
const available = (page: Page) => page.locator(".area-frame").getByText("利用可能").waitFor();

test("版Aのタブで初めてEC2を使う直前に版Bを配信する", async (t) => {
  const temp = await mkdtemp(path.join(tmpdir(), "kumuzu-pages-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const live = path.join(temp, "live");
  const old = path.join(temp, "A");
  await build({
    mode: "static",
    base,
    logLevel: "error",
    build: {
      outDir: old,
      rolldownOptions: { output: { chunkFileNames: "assets/[name]-A-[hash].js" } },
    },
  });
  const server = await preview({
    base,
    build: { outDir: live },
    preview: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
  });
  t.after(() => server.close());
  const root = server.resolvedUrls?.local[0];
  assert.ok(root);
  const url = new URL("challenges/private-database/", root).href;
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  for (const scenario of ["保持", "一時的な通信障害", "期限切れ", "保存失敗"]) {
    await t.test(scenario, async (t) => {
      await cp(old, live, { recursive: true });
      const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
      t.after(() => page.close());
      const errors: Error[] = [];
      page.on("pageerror", (error) => errors.push(error));
      const requests: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("sdkPrivateNetwork-")) requests.push(request.url());
      });
      await page.goto(url);
      await areaCanvasOf(page);
      await page.locator(".environment-notice").waitFor({ state: "hidden" });
      const versionA = await sdk(page);
      assert.match(versionA ?? "", /-A-/);
      const worker = page.workers()[0];
      assert.ok(worker);
      assert.equal(requests.length, 0);
      const next = path.join(temp, "B");
      await cp("dist", next, { recursive: true });
      if (scenario === "保持" || scenario === "一時的な通信障害")
        await retainPagesAssets(next, old);
      await rm(live, { recursive: true });
      await rename(next, live);
      const fresh = await browser.newPage();
      await fresh.goto(url);
      const versionB = await sdk(fresh);
      assert.ok(versionB && versionB !== versionA);
      await areaCanvasOf(fresh);
      await fresh.close();
      if (scenario === "一時的な通信障害") {
        await page.route("**/sdkPrivateNetwork-*.js", (route) => route.abort(), { times: 1 });
      }
      await placeVpc(page);
      if (scenario !== "保持") {
        const alert = page.getByRole("alert").filter({ hasText: "通信が途切れた" });
        await alert.waitFor({ timeout: 10000 });
        await alert.getByText(/メッセージや DB の実行状態は復元されません/).waitFor();
        if (scenario === "一時的な通信障害") {
          await page.getByRole("button", { name: "再試行", exact: true }).click();
        } else {
          const name = page.locator(".area-frame").getByLabel("名前");
          await name.fill("my-vpc");
          await name.press("Enter");
          if (scenario === "保存失敗") {
            await page.evaluate(() => {
              Storage.prototype.setItem = () => {
                throw new DOMException("quota", "QuotaExceededError");
              };
            });
          }
          await alert.getByRole("button", { name: "図を保存して更新" }).click();
          if (scenario === "保存失敗") {
            await alert.getByText(/保存できませんでした/).waitFor();
            assert.equal(await name.inputValue(), "my-vpc");
            assert.equal(await sdk(page), versionA);
            assert.deepEqual(errors, []);
            return;
          }
          await page.getByRole("region", { name: "VPC my-vpc" }).waitFor();
        }
      }
      await available(page);
      assert.ok(requests[0]?.endsWith(String(versionA)));
      if (scenario === "期限切れ") {
        assert.equal(await sdk(page), versionB);
        assert.equal(
          await page.evaluate(() => sessionStorage.getItem("kumuzu:private-database:reload:v1")),
          null,
        );
      } else {
        assert.equal(await sdk(page), versionA);
        assert.equal(page.workers()[0], worker);
      }
      assert.deepEqual(errors, []);
    });
    await rm(live, { recursive: true });
  }
});
