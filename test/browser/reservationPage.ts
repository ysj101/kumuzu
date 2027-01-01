import type { Page } from "playwright";
export const resource = (page: Page, id: string) => page.locator('[data-node-id="' + id + '"]');
export async function connect(page: Page, from: string, to: string) {
  await resource(page, from).getByRole("button", { name: "つなぐ", exact: true }).click();
  await resource(page, to).getByRole("button", { name: "ここへつなぐ" }).click();
  await page.locator('[data-from="' + from + '"][data-to="' + to + '"]').waitFor({ timeout: 4000 });
}
export async function configureReservation(
  page: Page,
  mode: "none" | "version" | "different" | "noCheckout" | "noNotification",
) {
  const add = async (name: string) =>
    page.locator(".palette").getByRole("button", { name, exact: true }).click();
  await add("Lambda（予約受付）");
  await add("Lambda（決済通知）");
  await add("DynamoDB テーブル");
  if (mode === "different") await add("DynamoDB テーブル");
  await connect(page, "buyers", "entry");
  if (mode !== "noCheckout") await connect(page, "buyers", "gateway");
  if (mode !== "noNotification") await connect(page, "gateway", "payment");
  await connect(page, "entry", "T1");
  await connect(page, "payment", mode === "different" ? "T2" : "T1");
  if (mode !== "none") await page.getByLabel("予約受付での在庫更新").selectOption("revision");
}
