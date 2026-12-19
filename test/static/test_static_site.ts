import assert from "node:assert/strict";
import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { preview, type PreviewServer } from "vite";
import manifestJson from "../../src/browserAws/distribution/manifest.json" with { type: "json" };
import { distributionManifestSchema } from "../../src/browserAws/distribution/manifestSchema.ts";
import {
  boxOf,
  checkReachability,
  dragTo,
  entryOf,
  openChallengeFromPicker,
  placeWebAndDatabase,
  pointIn,
  publishWebAndConnectDatabase,
  readBack,
  readBackPanelOf,
  serverFactIn,
  verdictIn,
} from "../browser/private_database_page.ts";

// pnpm build:static --base <BASE> で作った dist を、同じサブパスで静的に配って確かめる
const BASE = process.env.KUMUZU_STATIC_BASE ?? "/kumuzu/";
const READY_TIMEOUT_MS = 180_000;
const LOCAL_RUNNER_PORT = "8787";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const distDirectory = path.join(repositoryRoot, "dist");
const evidenceDirectory = path.join(
  repositoryRoot,
  ".verify-evidence",
  `static-site-${Date.now()}`,
);
const wasm = process.env.VITE_BROWSER_AWS !== "moto";
const manifest = distributionManifestSchema.parse(manifestJson);
const distribution = wasm
  ? `${BASE}browser-aws/`
  : `${BASE}browser-aws/${manifest.distributionVersion}/`;

const state: { server: PreviewServer | null; browser: Browser | null; origin: string } = {
  server: null,
  browser: null,
  origin: "",
};

before(async () => {
  const index = await readFile(path.join(distDirectory, "index.html"), "utf8").catch(() => {
    throw new Error(`dist が無い。先に pnpm build:static --base ${BASE} を実行してください`);
  });
  assert.ok(index.includes(`${BASE}assets/`), `dist は ${BASE} 向けのビルドではない`);
  assert.ok(index.includes(`href="${BASE}favicon.svg"`));
  const server = await preview({
    root: repositoryRoot,
    base: BASE,
    logLevel: "error",
    preview: { host: "127.0.0.1", port: 0 },
  });
  const url = server.resolvedUrls?.local[0];
  assert.ok(url, "配信の URL が分かりません");
  state.server = server;
  state.origin = new URL(url).origin;
  state.browser = await chromium.launch({ executablePath: process.env.CHROME });
});

after(async () => {
  await state.browser?.close();
  await state.server?.close();
});

const contentTypeOf = async (pathName: string): Promise<string> => {
  const response = await fetch(`${state.origin}${pathName}`);
  assert.equal(response.status, 200, pathName);
  await response.arrayBuffer();
  return response.headers.get("content-type") ?? "";
};

test("サブパスの下で、ページ・Worker・WASM・標準ライブラリ・lock・wheel が正しい種類で配られる", async () => {
  const assets = await readdir(path.join(distDirectory, "assets"));
  const worker = assets.find((name) => name.startsWith("awsWorker-") && name.endsWith(".js"));
  assert.ok(worker, "Worker のファイルがビルドに無い");
  const wheel = manifest.packages.find(({ fileName }) => fileName.endsWith(".whl"))?.fileName;
  assert.ok(wheel);

  const expected: [string, RegExp][] = [
    [`${BASE}favicon.svg`, /^image\/svg\+xml/],
    [BASE, /^text\/html/],
    [`${BASE}assets/${worker}`, /^(text|application)\/javascript/],
    [`${distribution}pyodide.asm.js`, /^(text|application)\/javascript/],
    [`${distribution}pyodide.asm.wasm`, /^application\/wasm/],
    [`${distribution}python_stdlib.zip`, /^application\/(zip|octet-stream)/],
    [`${distribution}pyodide-lock.json`, /^application\/json/],
    // wheel は Worker がバイト列として読みハッシュで照らすので、種類は問わない。HTML に差し替わっていないことだけ見る
    [`${distribution}${wheel}`, /^(?!text\/html)/],
  ];
  if (wasm) {
    const digest = (await readFile(".kumuzu/wasm.sha256", "utf8")).trim();
    expected.splice(3, expected.length, [distribution + digest + ".wasm", /^application\/wasm/]);
  }
  for (const [pathName, type] of expected) {
    assert.match(await contentTypeOf(pathName), type, pathName);
  }
});

const isOutsideOf = (url: URL): boolean =>
  url.origin !== state.origin || url.pathname.includes("/api/") || url.port === LOCAL_RUNNER_PORT;

type Visit = { outside: string[]; distributionTransfers: string[] };

// 一つのブラウザ文脈で、入口から両お題を開く。ページの外への要求と、配布物を取りに行った要求を数える
const visitBothChallenges = async (context: BrowserContext, label: string): Promise<Visit> => {
  const outside: string[] = [];
  const distributionTransfers: string[] = [];
  const page: Page = await context.newPage();
  page.context().on("request", (request) => {
    if (
      isOutsideOf(new URL(request.url())) ||
      (wasm && /pyodide|python_stdlib|\.whl/i.test(request.url()))
    ) {
      outside.push(request.url());
    }
  });
  page.context().on("requestfinished", (request) => {
    void request.sizes().then(({ responseBodySize }) => {
      if (request.url().includes(distribution) && responseBodySize > 0) {
        distributionTransfers.push(request.url());
      }
    });
  });
  try {
    await page.goto(`${state.origin}${BASE}`);
    await page.locator('main[data-runtime-state="ready"]').waitFor({ timeout: READY_TIMEOUT_MS });
    assert.equal(await page.getByRole("region", { name: "実行環境" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: /に切り替える/ }).count(), 0);
    assert.equal(await page.locator(".distribution-table").count(), 0);
    await page.getByRole("button", { name: /注文を配送担当に知らせる/ }).click();
    await page.getByRole("region", { name: "結果を調べる" }).waitFor();
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    await page.getByRole("button", { name: /世界ボス戦/ }).click();
    await page.getByRole("button", { name: "対戦例を見る" }).click();
    for (const name of [
      "攻撃を1件送る",
      "受付の後にSQSを追加",
      "集計を止めて同じ攻撃を送る",
      "集計を再開",
    ]) {
      await page.getByRole("button", { name }).click();
    }
    await page.getByRole("heading", { name: "同じ攻撃の結果を比べる" }).waitFor();
    assert.match(
      await page.locator(".lesson-compare tbody").innerText(),
      /HP 1・勝者未確定[\s\S]*HP 0・勝者 アオイ/,
    );
    await page.getByRole("button", { name: "構成を自分で試す" }).click();
    await page.getByRole("combobox", { name: "実験メニュー" }).waitFor();
    await page.screenshot({ path: path.join(evidenceDirectory, `${label}.png`), fullPage: true });
    return { outside, distributionTransfers };
  } catch (error) {
    await page.screenshot({
      path: path.join(evidenceDirectory, `${label}-failure.png`),
      fullPage: true,
    });
    throw error;
  } finally {
    await page.close();
  }
};

test("クリーンなブラウザで両お題を開け、ローカル実行部にも第三者にも送らず、再訪では配布物を取り直さない", async () => {
  await mkdir(evidenceDirectory, { recursive: true });
  assert.ok(state.browser);
  const context = await state.browser.newContext({ viewport: { width: 1400, height: 900 } });
  try {
    const first = await visitBothChallenges(context, "first-visit");
    const revisit = await visitBothChallenges(context, "revisit");

    assert.deepEqual(first.outside, []);
    assert.deepEqual(revisit.outside, []);
    assert.ok(first.distributionTransfers.length > 0, "初回に配布物を取得していない");
    assert.deepEqual(revisit.distributionTransfers, []);
  } finally {
    await context.close();
  }
});

test("静的サイトでお題別のHTMLを配信し、直接開いて再読み込みできる", async () => {
  assert.ok(state.browser);
  const page = await state.browser.newPage();
  try {
    for (const pathName of [
      "challenges/orders/",
      "challenges/orders/guide/",
      "challenges/orders/follow-up/",
      "challenges/world-boss/",
      "challenges/world-boss/design/",
      "challenges/custom/",
      "challenges/private-database/",
      "challenges/reservation/",
    ]) {
      // preview の SPA フォールバックだけで成功しないよう実ファイルも確認する
      assert.equal(
        await readFile(path.join(distDirectory, pathName, "index.html"), "utf8"),
        await readFile(path.join(distDirectory, "index.html"), "utf8"),
      );
    }
    const url = state.origin + BASE + "challenges/world-boss/design/";
    await page.goto(url);
    const explore = page.getByRole("combobox", { name: "実験メニュー" });
    await explore.waitFor();
    await page.reload();
    await explore.waitFor();
    assert.equal(page.url(), url);
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    assert.equal(page.url(), state.origin + BASE);
    await page.goto(state.origin + BASE + "challenges/orders/guide/");
    await page.getByRole("button", { name: "SNS トピック", exact: true }).click();
    await page.getByRole("button", { name: "ガイドを終了" }).click();
    assert.equal(page.url(), state.origin + BASE + "challenges/orders/");
    await page.getByRole("article", { name: /SNS トピック orders/ }).waitFor();
    await page.goto(state.origin + BASE + "challenges/orders/follow-up/");
    await page.getByRole("heading", { name: "追加要件" }).waitFor();
    await page.goto(state.origin + BASE + "challenges/orders/");
    await page.getByRole("region", { name: "結果を調べる" }).waitFor();
  } finally {
    await page.close();
  }
});

test("専用ページで配布物と原文を確認でき、AWS実行環境を読み込まない", async () => {
  assert.ok(state.browser);
  const page = await state.browser.newPage({ viewport: { width: 375, height: 740 } });
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  try {
    await page.goto(state.origin + BASE + "licenses.html");
    await page.getByRole("heading", { name: "ライセンス", exact: true }).waitFor();
    assert.equal(
      await page.locator(".distribution-table tbody tr").count(),
      wasm ? 0 : manifest.packages.length,
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    assert.equal(
      requests.some((url) => url.includes("/browser-aws/") || url.includes("/awsWorker-")),
      false,
    );
    for (const [label, expected] of [
      wasm
        ? ["AWS Emulator・Rust", "AWS Emulator 813af480"]
        : ["Python", manifest.distributionVersion],
      ["JavaScript", "## react -"],
    ] as const) {
      const href = await page
        .getByRole("link", { name: new RegExp("^" + label) })
        .getAttribute("href");
      assert.ok(href);
      const response = await fetch(new URL(href, page.url()));
      assert.ok(response.ok);
      const text = await response.text();
      assert.ok(text.includes(expected));
      if (label === "Python") {
        for (const pkg of manifest.packages)
          assert.ok(text.includes("## " + pkg.name + " " + pkg.version + " (" + pkg.license + ")"));
        assert.match(text, /boto3-.*dist-info\/NOTICE/);
      }
    }
    await page.getByRole("link", { name: /トップに戻る/ }).click();
    await page.locator("main.picker").waitFor();
    assert.equal(page.url(), state.origin + BASE);
    assert.equal(await page.getByRole("link", { name: "ライセンス" }).count(), 0);
    await page.getByRole("button", { name: "使い方" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "ライセンス" }).click();
    await page.getByRole("heading", { name: "ブラウザ内の実行環境" }).waitFor();
    assert.equal(page.url(), state.origin + BASE + "licenses.html");
  } finally {
    await page.close();
  }
});

test("静的サイトで領域のお題を一覧から開き、所属と経路を調べ、構成を変えても前の結果は前の構成に付いたまま残る", async () => {
  assert.ok(state.browser);
  await mkdir(evidenceDirectory, { recursive: true });
  const page = await state.browser.newPage({ viewport: { width: 1600, height: 1100 } });
  const outside: string[] = [];
  page.on("request", (request) => {
    if (isOutsideOf(new URL(request.url()))) outside.push(request.url());
  });
  const shot = (label: string) =>
    page.screenshot({ path: path.join(evidenceDirectory, `${label}.png`), fullPage: true });
  try {
    await page.goto(`${state.origin}${BASE}`);
    const canvas = await openChallengeFromPicker(page);
    assert.equal(page.url(), `${state.origin}${BASE}challenges/private-database/`);
    const panel = readBackPanelOf(page);
    const { publicSubnet, privateSubnet, database } = await placeWebAndDatabase(page, canvas);

    const first = await readBack(panel);
    assert.equal((await serverFactIn(first, "server-1")).route, "あり");
    const privateDatabase = await serverFactIn(first, "server-2");
    assert.equal(privateDatabase.route, "なし");
    await shot("private-database-1-placed");

    await dragTo(
      page,
      database.locator(".node-handle"),
      pointIn(await boxOf(publicSubnet), 0.8, 0.75),
    );
    const second = await readBack(panel);
    assert.equal((await serverFactIn(second, "server-2")).route, "あり");
    await entryOf(panel, 1).getByText("前の構成").waitFor();
    assert.deepEqual(await serverFactIn(entryOf(panel, 1), "server-2"), privateDatabase);
    await shot("private-database-2-moved");

    await page.getByRole("button", { name: "追加要件に挑戦する →" }).click();
    await dragTo(
      page,
      database.locator(".node-handle"),
      pointIn(await boxOf(privateSubnet), 0.5, 0.6),
    );
    await dragTo(
      page,
      canvas.palette("EC2 インスタンス"),
      pointIn(await boxOf(privateSubnet), 0.85, 0.75),
    );
    const third = await readBack(panel);
    const admin = await serverFactIn(third, "server-3");
    assert.equal(admin.route, "なし");
    assert.deepEqual(admin, await serverFactIn(third, "server-2"));
    await shot("private-database-3-follow-up");
    assert.deepEqual(outside, []);
  } catch (error) {
    await shot("private-database-failure");
    throw error;
  } finally {
    await page.close();
  }
});

test("静的配信版で、Web を公開しデータベースを公開しない構成の届くかどうかを、組ごとに確かめられる", async () => {
  assert.ok(state.browser);
  await mkdir(evidenceDirectory, { recursive: true });
  const page = await state.browser.newPage({ viewport: { width: 1600, height: 1100 } });
  const outside: string[] = [];
  page.on("request", (request) => {
    if (isOutsideOf(new URL(request.url()))) outside.push(request.url());
  });
  const shot = (label: string) =>
    page.screenshot({ path: path.join(evidenceDirectory, `${label}.png`), fullPage: true });
  try {
    await page.goto(`${state.origin}${BASE}`);
    const canvas = await openChallengeFromPicker(page);
    const panel = readBackPanelOf(page);
    await publishWebAndConnectDatabase(page, canvas);

    const toWeb = await verdictIn(
      await checkReachability(panel, { from: "インターネット", to: "server-1", port: "HTTPS 443" }),
    );
    assert.deepEqual(
      { route: toWeb.route, status: toWeb.status },
      { route: "インターネット → server-1:443", status: "届く" },
    );
    await shot("private-database-4-reachable");

    const toDatabase = await verdictIn(
      await checkReachability(panel, {
        from: "インターネット",
        to: "server-2",
        port: "PostgreSQL 5432",
      }),
    );
    assert.deepEqual(
      { route: toDatabase.route, status: toDatabase.status },
      { route: "インターネット → server-2:5432", status: "届かない" },
    );
    assert.match(toDatabase.stages.join("\n"), /0\.0\.0\.0\/0 の経路がありません/);
    await shot("private-database-5-unreachable");

    const webToDatabase = await verdictIn(
      await checkReachability(panel, { from: "server-1", to: "server-2", port: "PostgreSQL 5432" }),
    );
    assert.deepEqual(
      { route: webToDatabase.route, status: webToDatabase.status },
      { route: "server-1 → server-2:5432", status: "届く" },
    );
    await shot("private-database-6-server-to-server");
    assert.deepEqual(outside, []);
  } catch (error) {
    await shot("private-database-reachability-failure");
    throw error;
  } finally {
    await page.close();
  }
});
