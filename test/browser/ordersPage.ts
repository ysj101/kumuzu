import type { Locator, Page } from "playwright";

export const APPLY_TIMEOUT_MS = 60_000;

export const ordersPage = (page: Page) => {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const result = page.getByRole("region", { name: "結果を調べる" });
  const queueRow = (name: string) =>
    result.locator("li.queue-row", { has: page.locator(".queue-row-name", { hasText: name }) });
  const add = async (kind: string, name: string): Promise<Locator> => {
    await button(kind).click();
    const field = page
      .getByRole("article", { name: new RegExp(`^${kind}`) })
      .last()
      .getByLabel("名前");
    await field.fill(name);
    await field.press("Enter");
    const named = page.getByRole("article", { name: `${kind} ${name}` });
    await named.getByText(/利用可能/).waitFor({ timeout: APPLY_TIMEOUT_MS });
    return named;
  };
  const connect = async (from: Locator, to: Locator, connectedCount: number) => {
    await from.getByRole("button", { name: "つなぐ" }).click();
    await to.getByRole("button", { name: "ここへつなぐ" }).click();
    await page
      .getByText("購読中", { exact: true })
      .nth(connectedCount - 1)
      .waitFor({ timeout: APPLY_TIMEOUT_MS });
  };
  const publish = async (orderId: string) => {
    await page.getByLabel("流すデータ").fill(JSON.stringify({ orderId }));
    const accepted = page.getByText(/API が受け付けた/);
    const before = await accepted.count();
    await button("トピックへ発行").click();
    await accepted.nth(before).waitFor({ state: "attached" });
    await accepted.first().waitFor();
  };
  const receive = async (queue: string): Promise<string> => {
    const receives = page.locator(".run-entry[data-kind=receive]");
    const before = await receives.count();
    await queueRow(queue).getByRole("button", { name: "受信して調べる" }).click();
    await receives.nth(before).waitFor({ state: "attached" });
    if (await queueRow(queue).locator("details.fact").count()) {
      return queueRow(queue).locator(".fact summary").innerText();
    }
    await queueRow(queue)
      .getByText(/に調べた結果/)
      .waitFor();
    return queueRow(queue).locator(".fact").innerText();
  };
  const observationOf = (queue: string) => queueRow(queue).getAttribute("data-observation");
  return { button, add, connect, publish, receive, observationOf };
};
