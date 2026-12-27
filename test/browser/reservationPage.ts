import type { Page } from "playwright";
export async function configureReservation(
  page: Page,
  mode: "none" | "version" | "safe" | "different",
) {
  const click = async (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("＋ DynamoDB テーブル");
  if (mode === "different") await click("＋ DynamoDB テーブル");
  await click("＋ Lambda（予約受付）");
  await click("申込者 A・Bをつなぐ");
  await page.getByLabel("予約受付の接続先").selectOption("T1");
  await click("＋ Lambda（決済通知）");
  await click("決済サービスをつなぐ");
  await page.getByLabel("決済通知の接続先").selectOption(mode === "different" ? "T2" : "T1");
  if (mode !== "none") await page.getByLabel("読み取った版").check();
  if (mode === "safe") {
    for (const label of ["通知と予約のID", "予約中である", "予約期限"])
      await page.getByRole("checkbox", { name: new RegExp(label) }).check();
  }
}
