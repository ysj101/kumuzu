import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright";
import type { Point } from "../../src/web/design/geometry.ts";
import { inBrowser, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

type Box = { x: number; y: number; width: number; height: number };

const PRIVATE_DATABASE_PATH = "/challenges/private-database/?mode=browser";
const VPC_MOVE: Point = { x: 60, y: 90 };

const boxOf = async (element: Locator): Promise<Box> => {
  const box = await element.boundingBox();
  assert.ok(box, "要素が画面にありません");
  return box;
};

const pointIn = (box: Box, ratioX: number, ratioY: number): Point => ({
  x: box.x + box.width * ratioX,
  y: box.y + box.height * ratioY,
});

const isInside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

const dragTo = async (page: Page, from: Locator, to: Point): Promise<void> => {
  const start = pointIn(await boxOf(from), 0.5, 0.5);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
};

const openAreaCanvas = async (page: Page, origin: string) => {
  await page.goto(origin + PRIVATE_DATABASE_PATH);
  await page.getByRole("heading", { name: "注文データベースをインターネットから隠す" }).waitFor();
  const area = page.getByRole("region", { name: "構成" });
  return {
    area,
    palette: (name: string) => area.getByRole("button", { name, exact: true }),
    canvas: area.locator(".canvas"),
  };
};

test("VPC にサブネット二つ、各サブネットに EC2 を置き、片方だけインターネットへつなぐ", async () => {
  await inBrowser("private-database-areas", async ({ page, origin }) => {
    const { area, palette, canvas } = await openAreaCanvas(page, origin);
    assert.equal(await page.getByText(/管理画面のサーバーを足し/).isVisible(), false);

    await dragTo(page, palette("サブネット"), pointIn(await boxOf(canvas), 0.4, 0.4));
    await area.getByRole("alert").getByText("サブネットは VPC の中に置きます").waitFor();
    assert.equal(await area.getByRole("region", { name: /^サブネット/ }).count(), 0);

    await dragTo(page, palette("VPC"), pointIn(await boxOf(canvas), 0.4, 0.3));
    const vpc = area.getByRole("region", { name: "VPC vpc-1" });
    await dragTo(page, palette("サブネット"), pointIn(await boxOf(vpc), 0.25, 0.6));
    await dragTo(page, palette("サブネット"), pointIn(await boxOf(vpc), 0.75, 0.6));
    const publicSubnet = area.getByRole("region", { name: "サブネット subnet-1" });
    const privateSubnet = area.getByRole("region", { name: "サブネット subnet-2" });
    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(publicSubnet), 0.5, 0.6));
    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(privateSubnet), 0.5, 0.6));
    const web = area.getByRole("article", { name: "EC2 インスタンス server-1" });
    const database = area.getByRole("article", { name: "EC2 インスタンス server-2" });
    await area.getByText("VPC 1 / サブネット 2 / EC2 インスタンス 2").waitFor();

    assert.equal(await area.getByRole("alert").count(), 0);
    assert.ok(isInside(await boxOf(publicSubnet), await boxOf(vpc)));
    assert.ok(isInside(await boxOf(privateSubnet), await boxOf(vpc)));
    assert.ok(isInside(await boxOf(web), await boxOf(publicSubnet)));
    assert.ok(isInside(await boxOf(database), await boxOf(privateSubnet)));
    await publicSubnet.getByText("10.0.0.0/24").waitFor();
    await privateSubnet.getByText("10.0.1.0/24").waitFor();

    await publicSubnet.getByRole("checkbox", { name: "インターネットへつなぐ" }).check();
    assert.equal(await publicSubnet.getByRole("checkbox").isChecked(), true);
    assert.equal(await privateSubnet.getByRole("checkbox").isChecked(), false);
  });
});

test("VPC を動かすと中身も動き、サブネットの外への配置は理由を示して断る", async () => {
  await inBrowser("private-database-move", async ({ page, origin }) => {
    const { area, palette, canvas } = await openAreaCanvas(page, origin);
    await dragTo(page, palette("VPC"), pointIn(await boxOf(canvas), 0.4, 0.3));
    const vpc = area.getByRole("region", { name: "VPC vpc-1" });
    await dragTo(page, palette("サブネット"), pointIn(await boxOf(vpc), 0.25, 0.6));
    await dragTo(page, palette("サブネット"), pointIn(await boxOf(vpc), 0.75, 0.6));
    const left = area.getByRole("region", { name: "サブネット subnet-1" });
    const right = area.getByRole("region", { name: "サブネット subnet-2" });
    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(left), 0.5, 0.6));
    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(right), 0.5, 0.6));
    const moved = area.getByRole("article", { name: "EC2 インスタンス server-2" });

    const before = await Promise.all([vpc, left, right, moved].map(boxOf));
    const handle = pointIn(await boxOf(vpc.locator(".area-handle")), 0.5, 0.5);
    await dragTo(page, vpc.locator(".area-handle"), {
      x: handle.x + VPC_MOVE.x,
      y: handle.y + VPC_MOVE.y,
    });
    const after = await Promise.all([vpc, left, right, moved].map(boxOf));
    after.forEach((box, index) => {
      const origin = before[index];
      assert.ok(origin);
      assert.deepEqual(
        { x: Math.round(box.x - origin.x), y: Math.round(box.y - origin.y) },
        VPC_MOVE,
        `${index} 番目の要素が VPC と一緒に動いていません`,
      );
    });

    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(vpc), 0.5, 0.05));
    await area.getByRole("alert").getByText("EC2 インスタンスはサブネットの中に置きます").waitFor();
    assert.equal(await area.getByRole("article").count(), 2);
    const beforeRefusal = await boxOf(moved);
    await dragTo(page, moved.locator(".node-handle"), pointIn(await boxOf(vpc), 1.05, 0.5));
    await area.getByRole("alert").getByText("EC2 インスタンスはサブネットの中に置きます").waitFor();
    assert.deepEqual(await boxOf(moved), beforeRefusal);

    await dragTo(page, moved.locator(".node-handle"), pointIn(await boxOf(left), 0.2, 0.5));
    assert.equal(await area.getByRole("alert").count(), 0);
    assert.ok(isInside(await boxOf(moved), await boxOf(left)));
  });
});

const APPLY_TIMEOUT_MS = 180_000;

const waitUntilAvailable = (element: Locator) =>
  element.locator('.apply-status[data-state="available"]').waitFor({ timeout: APPLY_TIMEOUT_MS });

test("置いた構成をブラウザ内の Moto へ反映すると要素が利用可能になり、EC2 を移すと作り直したことを示す", async () => {
  await inBrowser("private-database-apply", async ({ page, origin }) => {
    const { area, palette, canvas } = await openAreaCanvas(page, origin);
    await dragTo(page, palette("VPC"), pointIn(await boxOf(canvas), 0.4, 0.3));
    const vpc = area.getByRole("region", { name: "VPC vpc-1" });
    await dragTo(page, palette("サブネット"), pointIn(await boxOf(vpc), 0.25, 0.6));
    await dragTo(page, palette("サブネット"), pointIn(await boxOf(vpc), 0.75, 0.6));
    const publicSubnet = area.getByRole("region", { name: "サブネット subnet-1" });
    const privateSubnet = area.getByRole("region", { name: "サブネット subnet-2" });
    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(publicSubnet), 0.5, 0.6));
    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(privateSubnet), 0.5, 0.6));
    await publicSubnet.getByRole("checkbox", { name: "インターネットへつなぐ" }).check();
    const web = area.getByRole("article", { name: "EC2 インスタンス server-1" });
    const database = area.getByRole("article", { name: "EC2 インスタンス server-2" });

    for (const element of [vpc, publicSubnet, privateSubnet, web, database]) {
      await waitUntilAvailable(element);
      assert.equal(await element.locator(".apply-status").innerText(), "利用可能");
    }
    const progress = area.getByRole("status", { name: "エミュレーターへの反映" });
    await progress.getByText(/エミュレーター(へ反映しました|は図のとおりです)/).waitFor();
    const firstInstance = await web.locator(".apply-status").getAttribute("title");
    assert.match(firstInstance ?? "", /^i-/);

    await dragTo(page, web.locator(".node-handle"), pointIn(await boxOf(privateSubnet), 0.2, 0.7));

    await web.getByText("入れ替え済み").waitFor({ timeout: APPLY_TIMEOUT_MS });
    const replacement = await web.locator(".apply-status").getAttribute("title");
    assert.ok(replacement?.includes(`${firstInstance} を終了して`), replacement ?? "");
    await progress.getByText("反映の手順").click();
    await progress.getByText(/server-1」はサブネットを移せないので、前のインスタンス/).waitFor();
    assert.equal(await database.locator(".apply-status").innerText(), "利用可能");
  });
});

const VPC_GROWTH: Point = { x: 200, y: 120 };
const FAR_TOP_LEFT: Point = { x: 0, y: 0 };
const KEYBOARD_STEP_PX = 16;

const sizeOf = ({ width, height }: Box): Point => ({
  x: Math.round(width),
  y: Math.round(height),
});

test("枠の角で大きさを変えられ、中身より小さくも、所属先より大きくもならない", async () => {
  await inBrowser("private-database-resize", async ({ page, origin }) => {
    const { area, palette, canvas } = await openAreaCanvas(page, origin);
    await dragTo(page, palette("VPC"), pointIn(await boxOf(canvas), 0.4, 0.3));
    const vpc = area.getByRole("region", { name: "VPC vpc-1" });
    await dragTo(page, palette("サブネット"), pointIn(await boxOf(vpc), 0.25, 0.6));
    const subnet = area.getByRole("region", { name: "サブネット subnet-1" });
    await dragTo(page, palette("EC2 インスタンス"), pointIn(await boxOf(subnet), 0.5, 0.6));
    const server = area.getByRole("article", { name: "EC2 インスタンス server-1" });
    const vpcHandle = area.getByRole("button", { name: "VPC vpc-1 の大きさを変える" });
    const subnetHandle = area.getByRole("button", { name: "サブネット subnet-1 の大きさを変える" });

    const beforeGrowth = await Promise.all([vpc, subnet, server].map(boxOf));
    const corner = pointIn(await boxOf(vpcHandle), 0.5, 0.5);
    await dragTo(page, vpcHandle, { x: corner.x + VPC_GROWTH.x, y: corner.y + VPC_GROWTH.y });
    const [vpcBefore, ...contentsBefore] = beforeGrowth;
    assert.ok(vpcBefore);
    const vpcSize = sizeOf(await boxOf(vpc));
    assert.deepEqual(vpcSize, {
      x: sizeOf(vpcBefore).x + VPC_GROWTH.x,
      y: sizeOf(vpcBefore).y + VPC_GROWTH.y,
    });
    assert.deepEqual(await Promise.all([subnet, server].map(boxOf)), contentsBefore);
    await area.getByText("VPC 1 / サブネット 1 / EC2 インスタンス 1").waitFor();

    const subnetBefore = await boxOf(subnet);
    await dragTo(page, subnetHandle, FAR_TOP_LEFT);
    const shrunk = await boxOf(subnet);
    assert.ok(shrunk.width < subnetBefore.width, "サブネットが小さくなっていません");
    assert.ok(isInside(await boxOf(server), shrunk), "中身より小さくなりました");
    await subnetHandle.press("ArrowLeft");
    await subnetHandle.press("ArrowUp");
    assert.deepEqual(await boxOf(subnet), shrunk);
    await subnetHandle.press("ArrowRight");
    assert.equal(sizeOf(await boxOf(subnet)).x, sizeOf(shrunk).x + KEYBOARD_STEP_PX);

    const viewport = await boxOf(area.locator(".canvas-scroll"));
    await dragTo(page, subnetHandle, pointIn(viewport, 1, 1));
    assert.ok(isInside(await boxOf(subnet), await boxOf(vpc)), "所属先の外へ広がりました");
    assert.equal(await area.getByRole("alert").count(), 0);
  });
});

test("お題の一覧には出さず、注文配送と世界ボス戦の画面は今までどおり開ける", async () => {
  await inBrowser("private-database-picker", async ({ page, origin }) => {
    await page.goto(origin + "/?mode=browser");
    await page.getByRole("heading", { name: "収録お題" }).waitFor();
    assert.equal(await page.getByText("注文データベースをインターネットから隠す").count(), 0);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    await page
      .getByRole("region", { name: "構成" })
      .getByRole("button", { name: "SQS キュー" })
      .waitFor();
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    await page.getByRole("button", { name: /世界ボス戦/ }).click();
    await page.getByRole("button", { name: "お題を選び直す" }).waitFor();
  });
});
