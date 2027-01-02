import assert from "node:assert/strict";
import type { Page } from "playwright";
import { names, type NodeId } from "../../src/domain/festival.ts";
export const openFestival = async (page: Page) =>
  page.getByRole("button", { name: /会場マップは公開/ }).click();
export async function wire(page: Page, from: NodeId, to: NodeId) {
  await page.locator('[data-node-id="' + from + '"] .connect-handle').click();
  await page
    .locator('[data-node-id="' + to + '"]')
    .getByText("ここへつなぐ")
    .click();
  await page.locator('[data-from="' + from + '"][data-to="' + to + '"]').waitFor();
}
export const place = async (page: Page, id: NodeId) =>
  page.locator(".palette").getByRole("button", { name: names[id], exact: true }).click();
export const setting = (page: Page, label: string) =>
  page.locator("#challenge-controls").getByLabel(label);
export async function configureFestival(page: Page, variant: "A" | "B" | "C") {
  await place(page, "cf");
  await wire(page, "map", "cf");
  await place(page, "s3");
  await wire(page, "cf", "s3");
  await place(page, "dynamoDbTable");
  const target = variant === "A" ? "cf" : "gateway";
  if (target === "gateway") await place(page, target);
  await wire(page, "api", target);
  if (variant === "C") {
    await wire(page, target, "dynamoDbTable");
    await setting(page, "REST API のポリシー").check();
  } else {
    await place(page, "lambda");
    await wire(page, target, "lambda");
    await wire(page, "lambda", "dynamoDbTable");
    await place(page, "waf");
    await wire(page, "waf", target);
    if (variant === "A")
      for (const item of ["IAM 認証", "OAC で", "この CloudFront"])
        await setting(page, item).check();
  }
  await setting(page, "マップを60秒").check();
}
export async function runFestival(page: Page) {
  await page.getByRole("button", { name: "来場者のアクセスを再現" }).click();
  const result = page.locator(".run-area > .festival-results");
  await result.waitFor({ timeout: 10000 });
  return result;
}
export async function observeFestival(page: Page) {
  const result = await runFestival(page);
  assert.match(await page.locator(".current-assessment").innerText(), /3 \/ 3 達成/);
  assert.deepEqual(
    await result
      .locator("strong")
      .allTextContents()
      .then((list) => list.slice(0, 5).map((s) => s.replace(/\s+/g, " ").trim())),
    ["0秒 A 200 map-v1", "1秒 B 200 map-v1", "2秒 A 200 10分", "3秒 B 403", "5秒 A 200 25分"],
  );
  return result.locator(".festival-count").innerText();
}
