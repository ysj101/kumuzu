import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

test(
  "AWS Emulator の SDK 往復、再起動、破損キャッシュの再取得",
  { skip: process.env.VITE_BROWSER_AWS !== "wasm" },
  async () => {
    await inBrowser("wasm", async ({ page, origin }) => {
      const transfers: string[] = [];
      page.on("request", (req) => transfers.push(req.url()));
      await page.goto(origin + "/verify/browser-aws/");
      await page.click("#probe");
      await page.waitForSelector("body[data-probe]");
      const log = await page.innerText("#log");
      assert.match(log, /PASS +ReceiveMessage after delete/);
      assert.doesNotMatch(log, /FAIL|DIFF/);
      await page.click("#reopen");
      await page.waitForSelector("body[data-reopen]");
      assert.match(await page.innerText("#log"), /開き直した後のキュー: 0 件/);
      assert.match(await page.innerText("#distribution"), /キャッシュから 1 件/);
      await page.click("#corrupt");
      await page.getByText(/壊れていて取り直し 1 件/).waitFor();
      assert.equal(transfers.filter((url) => url.endsWith(".wasm")).length, 2);
      assert.deepEqual(
        transfers.filter((url) => /\.whl|pyodide\.asm|python_stdlib/.test(url)),
        [],
      );
    });
  },
);
