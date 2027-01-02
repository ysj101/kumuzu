import { checkCelebration, noCelebration } from "./celebration.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright";
import type { Point } from "../../src/web/design/geometry.ts";
import { inBrowser, useBrowserSession } from "./browser_harness.ts";
import {
  areaCanvasOf,
  arrowOf,
  boxOf,
  checkReachability,
  dragTo,
  drawArrow,
  entryOf,
  internetMarkOf,
  isInside,
  openChallengeFromPicker,
  placeWebAndDatabase,
  pointIn,
  publishWebAndConnectDatabase,
  assertTrafficProgress,
  assertAutomaticChecks,
  readBack,
  readBackPanelOf,
  serverFactIn,
  verdictIn,
  type Box,
} from "./private_database_page.ts";

useBrowserSession();

const PRIVATE_DATABASE_PATH = "/challenges/private-database/?mode=browser";
const VPC_MOVE: Point = { x: 60, y: 90 };

const openAreaCanvas = async (page: Page, origin: string) => {
  await page.goto(origin + PRIVATE_DATABASE_PATH);
  // 起動表示が消えるとパレットと図の座標が変わる。準備完了後にドラッグを始める。
  await page.getByRole("button", { name: "ターミナルを開く" }).click();
  const terminal = page.getByRole("region", { name: /ターミナル/ });
  await terminal.getByText(/準備できました/).waitFor({ timeout: 180_000 });
  await terminal.getByRole("button", { name: "閉じる" }).click();
  await page.locator(".environment-notice").waitFor({ state: "hidden" });
  return areaCanvasOf(page);
};

test("VPC にサブネット二つ、各サブネットに EC2 を置き、片方だけインターネットへつなぐ", async () => {
  await inBrowser("private-database-areas", async ({ page, origin }) => {
    const { area, palette, canvas } = await openAreaCanvas(page, origin);
    assert.equal(await page.getByText(/同じサブネットに管理画面のサーバー/).isVisible(), false);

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

    await privateSubnet.getByRole("button", { name: "subnet-2を構成図から削除" }).click();
    await privateSubnet.waitFor({ state: "detached" });
    await vpc.getByRole("button", { name: "vpc-1を構成図から削除" }).click();
    await vpc.waitFor({ state: "detached" });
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
    assert.equal(await area.getByRole("article").count(), 3);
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

test("置いた構成をブラウザ内の Wasm へ反映すると要素が利用可能になり、EC2 を移すと作り直したことを示す", async () => {
  await inBrowser("private-database-apply", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const { area } = canvas;
    const { vpc, publicSubnet, privateSubnet, web, database } = await placeWebAndDatabase(
      page,
      canvas,
    );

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

test("調べると、経路を関連付けたサブネットの Web サーバーは経路あり、データベースは経路なしと根拠つきで出て、移して調べ直すと前の結果は前の構成に付いたまま残る", async () => {
  await inBrowser("private-database-read-back", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const panel = readBackPanelOf(page);
    await panel.getByText(/所属サブネットと経路表を読み戻します。通信は流しません/).waitFor();
    assert.equal(await panel.getByRole("button", { name: "調べる" }).isDisabled(), true);
    const { publicSubnet, database } = await placeWebAndDatabase(page, canvas);

    const first = await readBack(panel);

    const web = await serverFactIn(first, "server-1");
    const privateDatabase = await serverFactIn(first, "server-2");
    assert.equal(web.subnet, "subnet-1");
    assert.equal(web.route, "あり");
    assert.match(web.evidence, /関連付けた経路表 rtb-\S+ に、0\.0\.0\.0\/0 → igw-\S+ がある/);
    assert.equal(privateDatabase.subnet, "subnet-2");
    assert.equal(privateDatabase.route, "なし");
    assert.match(
      privateDatabase.evidence,
      /メイン経路表 rtb-\S+ を使う。その経路表に、0\.0\.0\.0\/0 の経路は無い/,
    );
    assert.match((await first.getAttribute("aria-label")) ?? "", /構成 1/);

    await dragTo(
      page,
      database.locator(".node-handle"),
      pointIn(await boxOf(publicSubnet), 0.8, 0.75),
    );
    await panel.getByText("今の構成は構成 2（まだ調べていません）").waitFor();
    await entryOf(panel, 1).getByText("前の構成").waitFor();
    const second = await readBack(panel);

    const movedDatabase = await serverFactIn(second, "server-2");
    assert.equal(movedDatabase.subnet, "subnet-1");
    assert.equal(movedDatabase.route, "あり");
    assert.equal(movedDatabase.evidence, web.evidence);
    assert.match((await second.getAttribute("aria-label")) ?? "", /構成 2/);
    await second.getByText("今の構成").waitFor();
    const previous = entryOf(panel, 1);
    assert.match((await previous.getAttribute("aria-label")) ?? "", /構成 1/);
    await previous.getByText("前の構成").waitFor();
    assert.deepEqual(await serverFactIn(previous, "server-2"), privateDatabase);
  });
});

test("構成を変えた直後に調べても、結果が出たときには構成図も反映を終え、作り直したことを示す", async () => {
  await inBrowser("private-database-read-after-edit", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const panel = readBackPanelOf(page);
    const { publicSubnet, database } = await placeWebAndDatabase(page, canvas);
    await readBack(panel);

    await dragTo(
      page,
      database.locator(".node-handle"),
      pointIn(await boxOf(publicSubnet), 0.8, 0.75),
    );
    await readBack(panel);

    const progress = canvas.area.getByRole("status", { name: "エミュレーターへの反映" });
    assert.equal(await progress.getAttribute("data-state"), "applied");
    assert.equal(await database.locator(".apply-status").innerText(), "入れ替え済み");
  });
});

test("追加要件のとおり、管理画面のサーバーをデータベースと同じサブネットに足して調べると、両方が同じ結果になる", async () => {
  await inBrowser("private-database-follow-up", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const assessment = page.getByRole("region", { name: "要件ごとの達成状況" });
    assert.doesNotMatch(await assessment.innerText(), /管理画面/);
    const followUp = page.getByText(/同じサブネットに管理画面のサーバー/);
    assert.equal(await followUp.isVisible(), false);
    await page.getByRole("button", { name: "追加要件に挑戦する →" }).click();
    await followUp.waitFor();
    assert.match(await assessment.innerText(), /管理画面/);
    const { privateSubnet } = await placeWebAndDatabase(page, canvas);
    await dragTo(
      page,
      canvas.palette("EC2 インスタンス"),
      pointIn(await boxOf(privateSubnet), 0.85, 0.75),
    );
    await canvas.area.getByText("VPC 1 / サブネット 2 / EC2 インスタンス 3").waitFor();

    const entry = await readBack(readBackPanelOf(page));

    const database = await serverFactIn(entry, "server-2");
    const admin = await serverFactIn(entry, "server-3");
    assert.equal(database.route, "なし");
    assert.deepEqual(admin, database);
    await page.getByRole("button", { name: "← STEP 1 に戻る" }).click();
    assert.doesNotMatch(await assessment.innerText(), /管理画面/);
    assert.equal((await serverFactIn(entry, "server-1")).route, "あり");
  });
});

test("Web を公開しデータベースを公開しない構成で確かめると、インターネットから Web には届き、データベースには理由つきで届かず、Web からデータベースには届く", async () => {
  await inBrowser("private-database-reachability", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const panel = readBackPanelOf(page);
    await panel.getByText(/通信は流さず、エミュレーターから読んだ/).waitFor();
    const { web } = await publishWebAndConnectDatabase(page, canvas);
    await assertAutomaticChecks(page, panel);
    await checkCelebration(page, "基本要件クリア！");

    await page.getByRole("button", { name: "ターミナルを開く" }).click();
    const terminal = page.locator(".terminal-panel");
    assert.ok((await terminal.innerText()).includes("インターネット → DB TCP/5432 · 到達不可"));
    assert.ok((await terminal.innerText()).includes("Web → DB TCP/5432 · 到達可能"));
    await terminal.getByRole("button", { name: "閉じる" }).click();
    const roles = page.getByRole("region", { name: "Web と DB の役割" });
    assert.equal(await roles.locator("select").count(), 0);
    assert.match(await roles.innerText(), /server-1[\s\S]*server-2/);
    await panel.getByRole("button", { name: "ユーザー → server-1:443 を確認" }).click();
    await entryOf(panel, 2).waitFor();
    const toWeb = await verdictIn(entryOf(panel, 2));

    assert.equal(toWeb.route, "インターネット → server-1:443");
    assert.equal(toWeb.status, "届く");
    assert.equal(toWeb.stages.length, 3);
    assert.match(toWeb.stages.join("\n"), /インターネットへの経路[\s\S]*active な経路があります/);
    assert.match(toWeb.stages.join("\n"), /パブリック IP[\s\S]*パブリック IP があります/);
    assert.match(toWeb.stages.join("\n"), /許可[\s\S]*0\.0\.0\.0\/0 から TCP 443 を許可/);

    const toDatabase = await verdictIn(
      await checkReachability(panel, {
        from: "インターネット",
        to: "server-2",
        port: "PostgreSQL 5432",
      }),
    );

    assert.equal(toDatabase.route, "インターネット → server-2:5432");
    assert.equal(toDatabase.status, "届かない");
    assert.match(toDatabase.stages.join("\n"), /0\.0\.0\.0\/0 の経路がありません/);
    assert.match(toDatabase.stages.join("\n"), /パブリック IP がありません/);
    assert.match(toDatabase.stages.join("\n"), /TCP 5432 を許可する規則がありません/);

    const webToDatabase = await verdictIn(
      await checkReachability(panel, { from: "server-1", to: "server-2", port: "PostgreSQL 5432" }),
    );

    assert.equal(webToDatabase.route, "server-1 → server-2:5432");
    assert.equal(webToDatabase.status, "届く");
    assert.match(webToDatabase.stages.join("\n"), /同じ VPC[\s\S]*local の経路で届きます/);
    assert.match(webToDatabase.stages.join("\n"), /グループ sg-\S+ から TCP 5432 を許可/);

    await assertTrafficProgress(page, ["達成", "達成", "達成"]);
    await noCelebration(page);
    // 判断は、同じ結果に並ぶ所属と経路から決まる
    assert.equal((await serverFactIn(entryOf(panel, 4), "server-2")).route, "なし");
    assert.match((await entryOf(panel, 4).getAttribute("aria-label")) ?? "", /構成 1/);
    await web.getByRole("checkbox", { name: "パブリック IP" }).uncheck();
    await entryOf(panel, 5).waitFor();
    await assertTrafficProgress(page, ["未達成", "達成", "達成"]);
    assert.deepEqual(await verdictIn(entryOf(panel, 4)), webToDatabase);
  });
});

test("お題の一覧から開け、注文配送と「最後の一撃は誰のもの？」の画面も今までどおり開ける", async () => {
  await inBrowser("private-database-picker", async ({ page, origin }) => {
    await page.goto(origin + "/?mode=browser");
    await page.getByRole("heading", { name: "お題", exact: true }).waitFor();
    await openChallengeFromPicker(page);
    assert.equal(new URL(page.url()).pathname, "/challenges/private-database/");
    await readBackPanelOf(page).waitFor();
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    await page
      .getByRole("region", { name: "構成" })
      .getByRole("button", { name: "SQS キュー" })
      .waitFor();
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    await page.getByRole("button", { name: /最後の一撃は誰のもの？/ }).click();
    await page.getByRole("button", { name: "お題を選び直す" }).waitFor();
  });
});

const ARROW_MOVE: Point = { x: 40, y: 60 };
const CUSTOM_PORT = "8080";

const movedBy = (before: Box, after: Box): Point => ({
  x: Math.round(after.x - before.x),
  y: Math.round(after.y - before.y),
});

test("インターネットと EC2 から矢印を引き、ポートを選ぶと矢印に出て、枠を動かすと矢印も付いてくる", async () => {
  await inBrowser("private-database-arrows", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const { area } = canvas;
    const { vpc, web, database } = await placeWebAndDatabase(page, canvas);
    const internet = internetMarkOf(canvas);

    // 「つなぐ」を押してから送り先を選ぶ道筋
    await internet.getByRole("button", { name: "つなぐ" }).click();
    await area
      .getByText("矢印の先にする EC2 インスタンスの「ここへつなぐ」を押してください。")
      .waitFor();
    await web.getByRole("button", { name: "ここへつなぐ" }).click();
    await page
      .getByRole("form", { name: "矢印のポート" })
      .getByRole("button", { name: "HTTP 80" })
      .click();
    await arrowOf(canvas, "インターネット", "server-1").getByText("TCP 80").waitFor();

    // インターネットは矢印の先になれないので、送り先を選んでいる間も「ここへつなぐ」を出さない
    await web.getByRole("button", { name: "つなぐ" }).click();
    await database.getByRole("button", { name: "ここへつなぐ" }).waitFor();
    assert.equal(await internet.getByRole("button", { name: "ここへつなぐ" }).count(), 0);
    await area.getByRole("button", { name: "やめる" }).click();

    await web.getByRole("button", { name: "つなぐ" }).click();
    await database.getByRole("button", { name: "ここへつなぐ" }).click();
    const picker = page.getByRole("form", { name: "矢印のポート" });
    await picker.waitFor();
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "hidden" });

    // ドラッグで引く道筋と、候補に無いポート
    await web.getByRole("button", { name: "つなぐ" }).dragTo(database);
    await picker.getByRole("spinbutton", { name: "ほかのポート" }).fill(CUSTOM_PORT);
    await picker.getByRole("button", { name: "このポートで引く" }).click();
    const inner = arrowOf(canvas, "server-1", "server-2");
    await inner.getByText(`TCP ${CUSTOM_PORT}`).waitFor();
    await area.getByText("VPC 1 / サブネット 2 / EC2 インスタンス 2 / 矢印 2").waitFor();
    assert.equal(await area.getByRole("alert").count(), 0);

    await web.getByRole("checkbox", { name: "パブリック IP" }).check();
    assert.equal(await web.getByRole("checkbox", { name: "パブリック IP" }).isChecked(), true);
    assert.equal(
      await database.getByRole("checkbox", { name: "パブリック IP" }).isChecked(),
      false,
    );

    const beforeMove = await boxOf(inner);
    const handle = pointIn(await boxOf(vpc.locator(".area-handle")), 0.5, 0.5);
    await dragTo(page, vpc.locator(".area-handle"), {
      x: handle.x + ARROW_MOVE.x,
      y: handle.y + ARROW_MOVE.y,
    });
    assert.deepEqual(movedBy(beforeMove, await boxOf(inner)), ARROW_MOVE);

    await inner
      .getByRole("button", {
        name: `server-1 から server-2 への矢印（TCP ${CUSTOM_PORT}）を構成図から削除`,
      })
      .click();
    assert.equal(await inner.count(), 0);
    await area.getByText("VPC 1 / サブネット 2 / EC2 インスタンス 2 / 矢印 1").waitFor();
  });
});

const refusalIn = (area: Locator, reason: string) =>
  area.getByRole("alert").getByText(`置けません：${reason}`).waitFor();

test("重複した矢印・EC2 以外への矢印・二つ目のインターネットは理由を示して断り、EC2 を外すと関わる矢印も消える", async () => {
  await inBrowser("private-database-arrow-refusals", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const { area, palette } = canvas;
    const { web, database } = await placeWebAndDatabase(page, canvas);
    const internet = internetMarkOf(canvas);
    await drawArrow(page, internet, web, "HTTP 80");
    await drawArrow(page, web, database, "MySQL 3306");

    await palette("インターネット").click();
    await refusalIn(area, "インターネットは構成図に一つだけ置けます");
    assert.equal(await internet.count(), 1);

    await drawArrow(page, internet, web, "HTTP 80");
    await refusalIn(area, "同じ送り元・送り先で、ポート 80 の矢印はすでにあります");
    // ポートが違えば引けるので、候補を出したまま選び直せる
    await page
      .getByRole("form", { name: "矢印のポート" })
      .getByRole("button", { name: "HTTPS 443" })
      .click();
    await arrowOf(canvas, "インターネット", "server-1").getByText("TCP 443").waitFor();

    await web.getByRole("button", { name: "つなぐ" }).dragTo(internet);
    await refusalIn(area, "矢印の先は EC2 インスタンスにします");
    await area.getByText("VPC 1 / サブネット 2 / EC2 インスタンス 2 / 矢印 3").waitFor();

    await database.getByRole("button", { name: "server-2を構成図から削除" }).click();
    await area.getByText("VPC 1 / サブネット 2 / EC2 インスタンス 1 / 矢印 2").waitFor();
    assert.equal(await arrowOf(canvas, "server-1", "server-2").count(), 0);

    await internet.getByRole("button", { name: "インターネットを構成図から削除" }).click();
    await area.getByText("VPC 1 / サブネット 2 / EC2 インスタンス 1 / 矢印 0").waitFor();
  });
});

test("Web の複数候補から選び、選んだ接続を外すと残りの1台に切り替わる", async () => {
  await inBrowser("database-roles", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const roles = page.getByRole("region", { name: "Web と DB の役割" });
    const { web, database } = await placeWebAndDatabase(page, canvas);
    const internet = internetMarkOf(canvas);
    await drawArrow(page, internet, web, "HTTPS 443");
    await drawArrow(page, internet, database, "HTTPS 443");
    const select = roles.getByRole("combobox", { name: "Web の EC2" });
    assert.equal(await select.inputValue(), "");
    await select.selectOption({ index: 1 });
    await arrowOf(canvas, "インターネット", "server-1")
      .getByRole("button", {
        name: "インターネット から server-1 への矢印（TCP 443）を構成図から削除",
      })
      .click();
    assert.equal(await select.count(), 0);
    assert.match(await roles.innerText(), /server-2/);
    await drawArrow(page, internet, web, "HTTPS 443");
    assert.equal(await select.inputValue(), "");
  });
});

test("別の VPC の DB は外部からも Web からも届かず、役割の選択変更で再確認する", async () => {
  await inBrowser("database-auto-vpc", async ({ page, origin }) => {
    const canvas = await openAreaCanvas(page, origin);
    const { area, palette } = canvas;
    const panel = readBackPanelOf(page);
    const { web } = await publishWebAndConnectDatabase(page, canvas);
    await assertTrafficProgress(page, ["達成", "達成", "達成"]);
    await palette("VPC").press("Enter");
    const other = area.getByRole("region", { name: "VPC vpc-2" });
    await palette("サブネット").press("Enter");
    await other.getByRole("button", { name: "ここに置く" }).click();
    const subnet = area.getByRole("region", { name: "サブネット subnet-3" });
    await palette("EC2 インスタンス").press("Enter");
    await subnet.getByRole("button", { name: "ここに置く" }).click();
    const remote = area.getByRole("article", { name: "EC2 インスタンス server-3" });
    await web.getByRole("button", { name: "つなぐ" }).click();
    await remote.getByRole("button", { name: "ここへつなぐ" }).click();
    await page
      .getByRole("form", { name: "矢印のポート" })
      .getByRole("button", { name: "PostgreSQL 5432" })
      .click();
    const select = page.getByRole("combobox", { name: "DB の EC2" });
    assert.equal(await select.inputValue(), "");
    await assertTrafficProgress(page, ["未確認", "未確認", "未確認"]);
    await select.selectOption({ index: 2 });
    await assertTrafficProgress(page, ["達成", "達成", "未達成"]);
    const latest = panel.locator(".read-back-entry").first();
    assert.deepEqual(await latest.locator(".reachability-status").allInnerTexts(), [
      "届く",
      "届かない",
      "届かない",
    ]);
    await select.selectOption({ index: 1 });
    await assertTrafficProgress(page, ["達成", "達成", "達成"]);
    assert.match(await latest.innerText(), /server-2:5432/);
    await arrowOf(canvas, "server-1", "server-2")
      .getByRole("button", { name: "server-1 から server-2 への矢印（TCP 5432）を構成図から削除" })
      .click();
    await assertTrafficProgress(page, ["達成", "達成", "未達成"]);
    assert.equal(await select.count(), 0);
    assert.match(await latest.innerText(), /server-3:5432/);
  });
});
