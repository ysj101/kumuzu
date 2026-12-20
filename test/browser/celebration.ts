import assert from "node:assert/strict";
import type { Page } from "playwright";

const closeButton = (page: Page) => page.getByRole("button", { name: "お祝いを閉じる" });

export async function checkCelebration(
  page: Page,
  title: string,
  dismiss: "click" | "auto" | "escape" = "click",
) {
  const close = closeButton(page);
  await close.waitFor({ timeout: 5000 });
  await page
    .getByRole("status")
    .filter({ hasText: title + " おめでとう！" })
    .waitFor();
  const card = page.locator(".celebration");
  assert.equal(await card.locator("strong").innerText(), title);
  assert.ok(
    await card.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.left >= 0 &&
        r.right <= innerWidth &&
        r.top >= 0 &&
        r.bottom <= innerHeight &&
        Math.abs(r.top + r.height / 2 - innerHeight / 2) < 1
      );
    }),
  );
  assert.equal(await close.evaluate((el) => el === document.activeElement), false);
  if (dismiss === "click") {
    const focused = await page.evaluateHandle(() => document.activeElement);
    await close.click();
    assert.ok(await focused.evaluate((el) => el === document.activeElement));
    await focused.dispose();
  }
  if (dismiss === "escape") await page.keyboard.press("Escape");
  await close.waitFor({ state: "detached", timeout: dismiss === "auto" ? 6000 : 1000 });
}

export async function noCelebration(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  assert.equal(await closeButton(page).count(), 0);
}
