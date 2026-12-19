import assert from "node:assert/strict";
import type { Locator, Page } from "playwright";
import type { Point } from "../../src/web/design/geometry.ts";

export type Box = { x: number; y: number; width: number; height: number };

const CHALLENGE_TITLE = "注文データベースをインターネットから隠す";
const READ_BACK_TIMEOUT_MS = 180_000;

export const boxOf = async (element: Locator): Promise<Box> => {
  const box = await element.boundingBox();
  assert.ok(box, "要素が画面にありません");
  return box;
};

export const pointIn = (box: Box, ratioX: number, ratioY: number): Point => ({
  x: box.x + box.width * ratioX,
  y: box.y + box.height * ratioY,
});

export const isInside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

export const dragTo = async (page: Page, from: Locator, to: Point): Promise<void> => {
  const start = pointIn(await boxOf(from), 0.5, 0.5);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
};

export type AreaCanvas = {
  area: Locator;
  palette: (name: string) => Locator;
  canvas: Locator;
};

// 領域のお題の画面が開いたあとの、構成図の部品
export const areaCanvasOf = async (page: Page): Promise<AreaCanvas> => {
  await page.getByRole("heading", { name: CHALLENGE_TITLE }).waitFor();
  const area = page.getByRole("region", { name: "構成" });
  return {
    area,
    palette: (name: string) => area.getByRole("button", { name, exact: true }),
    canvas: area.locator(".canvas"),
  };
};

export const openChallengeFromPicker = async (page: Page): Promise<AreaCanvas> => {
  await page.getByRole("button", { name: new RegExp(CHALLENGE_TITLE) }).click();
  return areaCanvasOf(page);
};

const serverCard = (area: Locator, name: string) =>
  area.getByRole("article", { name: `EC2 インスタンス ${name}` });

// VPC に二つのサブネットを置き、左だけをインターネットへつなぎ、左に server-1、右に server-2 を置く
export const placeWebAndDatabase = async (page: Page, { area, palette, canvas }: AreaCanvas) => {
  await dragTo(page, palette("VPC"), pointIn(await boxOf(canvas), 0.4, 0.3));
  const vpc = area.getByRole("region", { name: "VPC vpc-1" });
  await palette("サブネット").press("Enter");
  await vpc.getByRole("button", { name: "ここに置く" }).click();
  await area.getByRole("region", { name: "サブネット subnet-1" }).waitFor();
  await palette("サブネット").press("Enter");
  await vpc.getByRole("button", { name: "ここに置く" }).click();
  const publicSubnet = area.getByRole("region", { name: "サブネット subnet-1" });
  const privateSubnet = area.getByRole("region", { name: "サブネット subnet-2" });
  await privateSubnet.waitFor();
  await palette("EC2 インスタンス").press("Enter");
  await publicSubnet.getByRole("button", { name: "ここに置く" }).click();
  await serverCard(area, "server-1").waitFor();
  await palette("EC2 インスタンス").press("Enter");
  await privateSubnet.getByRole("button", { name: "ここに置く" }).click();
  await serverCard(area, "server-2").waitFor();
  await publicSubnet.getByRole("checkbox", { name: "インターネットへつなぐ" }).check();
  return {
    vpc,
    publicSubnet,
    privateSubnet,
    web: serverCard(area, "server-1"),
    database: serverCard(area, "server-2"),
  };
};

export const internetMarkOf = ({ area }: AreaCanvas): Locator =>
  area.getByRole("article", { name: "インターネット", exact: true });

export const arrowOf = ({ area }: AreaCanvas, from: string, to: string): Locator =>
  area.getByRole("group", { name: `${from} から ${to} への矢印`, exact: true });

// 送り元の「つなぐ」を送り先のカードへドラッグし、出てきた候補からポートを選ぶ
export const drawArrow = async (
  page: Page,
  from: Locator,
  to: Locator,
  portLabel: string,
): Promise<void> => {
  await from.getByRole("button", { name: "つなぐ" }).dragTo(to);
  await page
    .getByRole("form", { name: "矢印のポート" })
    .getByRole("button", { name: portLabel })
    .click();
};

// お題の構成：Web をインターネットに公開し、データベースは公開しないまま Web からつなぐ
export const publishWebAndConnectDatabase = async (page: Page, canvas: AreaCanvas) => {
  const placed = await placeWebAndDatabase(page, canvas);
  await internetMarkOf(canvas).waitFor();
  await placed.web.getByRole("checkbox", { name: "パブリック IP" }).check();
  await drawArrow(page, internetMarkOf(canvas), placed.web, "HTTPS 443");
  await drawArrow(page, placed.web, placed.database, "PostgreSQL 5432");
  return placed;
};

export const assertTrafficProgress = async (
  page: Page,
  expected: readonly [string, string, string],
) => {
  const panel = page.getByRole("region", { name: "要件ごとの達成状況" });
  const titles = [
    "インターネット → Web:443 に届く",
    "インターネット → DB:5432 に届かない",
    "Web → DB:5432 に届く",
  ];
  for (const [index, title] of titles.entries()) {
    const status = expected[index];
    if (!status) throw new Error("判定の期待値がありません");
    await panel
      .getByRole("listitem")
      .filter({ has: page.getByText(title, { exact: true }) })
      .getByText(status, { exact: true })
      .waitFor();
  }
};

// 手動の確認操作をする前に、同じ読み戻しに3組がそろうことを確認する。
export const assertAutomaticChecks = async (page: Page, panel: Locator) => {
  await assertTrafficProgress(page, ["達成", "達成", "達成"]);
  const batch = entryOf(panel, 1).locator(".reachability-verdict");
  assert.deepEqual(await batch.locator(".reachability-status").allInnerTexts(), [
    "届く",
    "届かない",
    "届く",
  ]);
  assert.deepEqual(await batch.locator(".reachability-route").allInnerTexts(), [
    "インターネット → server-1:443",
    "インターネット → server-2:5432",
    "server-1 → server-2:5432",
  ]);
  assert.equal(await panel.locator(".read-back-entry").count(), 1);
};

export const readBackPanelOf = (page: Page): Locator =>
  page.getByRole("region", { name: "所属と経路", exact: true });

export const entryOf = (panel: Locator, order: number): Locator =>
  panel.getByRole("listitem", { name: new RegExp(`^${order} 回目の結果`) });

// 「調べる」を押し、増えた結果を返す
export const readBack = async (panel: Locator): Promise<Locator> => {
  const before = await panel.getByRole("listitem", { name: /回目の結果/ }).count();
  await panel.getByRole("button", { name: "調べる" }).click({ timeout: READ_BACK_TIMEOUT_MS });
  const entry = entryOf(panel, before + 1);
  await entry.waitFor({ timeout: READ_BACK_TIMEOUT_MS });
  return entry;
};

export type ReachabilityPick = { from: string; to: string; port: string };

// 送り元・送り先・ポートを選んで「確かめる」を押し、増えた結果を返す
export const checkReachability = async (
  panel: Locator,
  { from, to, port }: ReachabilityPick,
): Promise<Locator> => {
  const form = panel.getByRole("form", { name: "届くかを確かめる" });
  const choose = (name: string, label: string) =>
    form.getByRole("combobox", { name, exact: true }).selectOption({ label });
  await choose("送り元", from);
  await choose("送り先", to);
  await choose("ポート", port);
  const before = await panel.getByRole("listitem", { name: /回目の結果/ }).count();
  await form.getByRole("button", { name: "確かめる" }).click({ timeout: READ_BACK_TIMEOUT_MS });
  const entry = entryOf(panel, before + 1);
  await entry.waitFor({ timeout: READ_BACK_TIMEOUT_MS });
  return entry;
};

export type ShownVerdictText = { route: string; status: string; stages: string[] };

// 結果の中の判断について、画面に出た組・届くかどうか・段ごとの根拠
export const verdictIn = async (entry: Locator): Promise<ShownVerdictText> => {
  const verdict = entry.locator(".reachability-verdict");
  const summary = verdict.locator("summary");
  const detail = verdict.locator(".reachability-stages");
  assert.equal(await detail.isVisible(), false);
  assert.equal(await verdict.locator(".reachability-status").isVisible(), true);
  await summary.click();
  assert.equal(await detail.isVisible(), true);
  const [route, status, stages] = await Promise.all([
    verdict.locator(".reachability-route").innerText(),
    verdict.locator(".reachability-status").innerText(),
    verdict.locator(".reachability-stages li").allInnerTexts(),
  ]);
  await summary.click();
  assert.equal(await detail.isVisible(), false);
  return { route, status, stages };
};

export type ShownServerFact = { subnet: string; route: string; evidence: string };

// 結果の中の一台について、画面に出た所属サブネット・経路の有無・根拠
export const serverFactIn = async (entry: Locator, server: string): Promise<ShownServerFact> => {
  const fact = entry.getByRole("listitem", { name: server, exact: true });
  const summary = fact.locator("summary");
  const detail = fact.locator(".read-back-evidence");
  assert.equal(await detail.isVisible(), false);
  assert.equal(await fact.locator(".read-back-route").isVisible(), true);
  await summary.click();
  assert.equal(await detail.isVisible(), true);
  const [subnet, route, evidence] = await Promise.all(
    [".read-back-subnet", ".read-back-route", ".read-back-evidence"].map((selector) =>
      fact.locator(selector).innerText(),
    ),
  );
  await summary.click();
  assert.equal(await detail.isVisible(), false);
  return { subnet: subnet ?? "", route: route ?? "", evidence: evidence ?? "" };
};
