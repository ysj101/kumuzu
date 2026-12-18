import { stopMoto } from "../../../../test/browser/stopMoto.ts";
import { mkdir } from "node:fs/promises";
import { chromium, type Locator, type Page } from "playwright";

const mode = process.argv[2];
const modes = [
  "docker",
  "moto",
  "browser-mode",
  "browser-runner",
  "docker-down",
  "aws-worker",
  "distribution-cache",
  "mode-entry",
  "revoke",
  "browser-orders",
  "browser-e1",
  "browser-rig",
  "browser-e3",
  "browser-e4",
  "browser-outage",
  "browser-e6",
];
if (!mode || !modes.includes(mode)) throw Error("drive.ts " + modes.join(" | "));
const dir = ".verify-evidence/" + mode + "-" + Date.now();
await mkdir(dir, { recursive: true });
console.log(dir);
const capture = (page: Page, name: string) =>
  page.screenshot({ path: dir + "/" + name + ".png", fullPage: true });

async function order(page: Page) {
  await page.goto("http://127.0.0.1:5173/");
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  await button(/注文を配送担当に知らせる/).click();
  const add = async (kind: string, name: string) => {
    await button(kind).click();
    const card = page.getByRole("article", { name: new RegExp(kind) });
    const field = card.getByLabel("名前");
    await field.fill(name);
    await field.press("Enter");
    await card.getByText(/利用可能/).waitFor();
    return card;
  };
  const topic = await add("SNS トピック", "orders");
  const queue = await add("SQS キュー", "shipping");
  await topic.getByRole("button", { name: "つなぐ" }).click();
  await queue.getByRole("button", { name: "ここへつなぐ" }).click();
  await page.getByText("購読中", { exact: true }).waitFor();
  await capture(page, "01-connected");
  await page.getByLabel("入力先").selectOption({ label: "orders（SNS トピック）" });
  const payload = JSON.stringify({ orderId: "verify-" + Date.now() });
  await page.getByLabel("流すデータ").fill(payload);
  await button("トピックへ発行").click();
  await page
    .getByText(/API が受け付けた/)
    .first()
    .waitFor();
  const result = page.getByRole("region", { name: "結果を調べる" });
  await result.getByText(/未確認/).waitFor();
  await capture(page, "02-accepted");
  await button("受信して調べる").click();
  await result.getByText(payload, { exact: true }).waitFor();
  await capture(page, "03-received");
}

async function moto(page: Page) {
  await page.goto("http://127.0.0.1:5199/spike/browser-moto/");
  await page.waitForSelector("body[data-result],body[data-error]", { timeout: 180000 });
  await capture(page, "result");
  const result = await page.locator("body").getAttribute("data-result");
  if (!result || JSON.parse(result).failed || JSON.parse(result).count < 19)
    throw Error(await page.locator("pre").innerText());
  console.log(result);
}

// ?mode=browser では、/api にもローカル実行部にも送らずに準備中を示す
async function browserMode(page: Page) {
  const leaked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api") || url.port === "8787") leaked.push(request.url());
  });
  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await page.getByRole("button", { name: /注文を配送担当に知らせる/ }).click();
  await page.getByRole("status").getByText("準備中です（未初期化）", { exact: false }).waitFor();
  // 状態の読み直し（4 秒ごと）が一巡するまで待ってから送信を数える
  await page.waitForTimeout(5000);
  await capture(page, "browser-orders-preparing");
  await page.getByRole("button", { name: "お題を選び直す" }).click();
  await page.getByRole("button", { name: /世界ボス戦/ }).click();
  await page.getByRole("status").getByText("準備中です（未初期化）", { exact: false }).waitFor();
  await page.waitForTimeout(5000);
  await capture(page, "browser-world-boss-preparing");
  if (leaked.length > 0) throw Error("ブラウザ内の指定で送信があった: " + leaked.join(", "));
  console.log("ブラウザ内の指定で /api・8787 への送信 0 件");
}

// タブの中の実行部へ直接依頼する確認ページ。ローカル実行部を止めた状態で開く
async function browserRunner(page: Page) {
  const leaked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api") || url.port === "8787") leaked.push(request.url());
  });
  await page.goto("http://127.0.0.1:5173/verify/browser-runner/");
  await page.waitForSelector("body[data-done]");
  await capture(page, "browser-runner");
  const statuses = await page
    .locator("tbody tr")
    .evaluateAll((rows) =>
      rows.map((row) =>
        row instanceof HTMLElement ? row.dataset.path + " " + row.dataset.status : "",
      ),
    );
  console.log(statuses.join("\n"));
  const expected = ["200", "200", "200", "200", "400", "400"];
  if (statuses.map((line) => line.split(" ")[1]).join() !== expected.join())
    throw Error("想定と違う状態: " + statuses.join(", "));
  if (leaked.length > 0) throw Error("送信があった: " + leaked.join(", "));
}

// ローカル指定で、エミュレーターに届かないときの起動案内を見る
async function dockerDown(page: Page) {
  await page.goto("http://127.0.0.1:5173/");
  await page.getByRole("button", { name: /注文を配送担当に知らせる/ }).click();
  await page.getByRole("alert").getByText("pnpm emulator:start").waitFor();
  await capture(page, "docker-down");
}

// Moto を専用 Worker で起動し、起動中に画面を操作し、検査と破棄・開き直しを流す
async function awsWorker(page: Page) {
  const toAws: string[] = [];
  const hosts = new Map<string, number>();
  page.context().on("request", (request) => {
    const host = new URL(request.url()).hostname;
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
    if (host.endsWith("amazonaws.com")) toAws.push(request.url());
  });
  await page.goto("http://127.0.0.1:5173/verify/browser-aws/");
  await page.waitForSelector("body[data-state=starting]");
  for (let tap = 0; tap < 3; tap++) {
    await page.getByRole("button", { name: /起動中に押せるか/ }).click({ timeout: 1000 });
    await page.waitForTimeout(300);
  }
  await capture(page, "worker-starting");
  await page.waitForSelector("body[data-state=ready],body[data-state=failed]", { timeout: 180000 });
  await page.getByRole("button", { name: "検査を流す" }).click();
  await page.waitForSelector("body[data-probe]", { timeout: 60000 });
  await capture(page, "worker-probe");
  const probe = JSON.parse((await page.locator("body").getAttribute("data-probe")) ?? "{}");
  console.log(JSON.stringify(probe));
  if (probe.passed !== probe.count || probe.count < 27) throw Error("検査が通らない");
  await page.getByRole("button", { name: /破棄し、開き直す/ }).click();
  await page.waitForSelector("body[data-reopen]", { timeout: 180000 });
  await capture(page, "worker-reopened");
  const reopened = await page.locator("body").getAttribute("data-reopen");
  console.log(reopened);
  if (JSON.parse(reopened ?? "{}").queues !== 0) throw Error("旧キューが残った");
  if (toAws.length > 0) throw Error("AWS への通信があった: " + toAws.join(", "));
  // Worker の取得も数えていることの対照として、取得先ごとの件数を出す
  console.log("取得先ごとの要求数: " + JSON.stringify(Object.fromEntries(hosts)));
  console.log("amazonaws.com への通信 0 件");
}

// 配布物を取得して起動したあと、キャッシュの wheel を壊して開き直し、取り直して起動できることを見る
async function distributionCache(page: Page) {
  const distribution = async () =>
    JSON.parse((await page.locator("body").getAttribute("data-distribution")) ?? "null");
  await page.goto("http://127.0.0.1:5173/verify/browser-aws/");
  await page.waitForSelector("body[data-distribution]", { timeout: 180000 });
  console.log("初回: " + JSON.stringify(await distribution()));
  await page.getByRole("button", { name: /キャッシュの wheel を壊して開き直す/ }).click();
  await page.waitForSelector("body[data-distribution]", { timeout: 180000 });
  await capture(page, "distribution-refetched");
  const after = await distribution();
  console.log("壊した後: " + JSON.stringify(after));
  if (after.refetched !== 1 || after.fetched !== 1) throw Error("壊れた wheel を取り直していない");
  const cacheNames = await page.evaluate(() => caches.keys());
  console.log("キャッシュ: " + cacheNames.join(", "));
}

// お題の入口で、ブラウザ内の準備が進み、ローカルへ切り替えると Docker の状態が見える。
// 切り替える前に送った依頼の遅れた応答は、切り替えた後の画面に出ない
async function modeEntry(page: Page) {
  const panel = page.getByRole("region", { name: "実行環境" });
  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await panel.getByText(/準備中：/).waitFor();
  await capture(page, "mode-browser-preparing");
  await panel.getByText("実行できます").waitFor({ timeout: 180000 });
  await capture(page, "mode-browser-ready");
  await panel.getByRole("button", { name: /ローカル.*に切り替える/ }).click();
  await panel.getByRole("group", { name: "実行環境の切り替え" }).waitFor();
  await capture(page, "mode-switch-confirm");
  await panel.getByRole("button", { name: "切り替える", exact: true }).click();
  await page.waitForURL(/mode=local/);
  await panel.getByText("実行できます").waitFor();
  await capture(page, "mode-local-docker");
  // ローカルで遅れて返る状態の応答を仕掛けてから、ブラウザ内へ切り替える
  await page.route("**/api/emulator", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.fulfill({
      json: { reachable: false, reason: "切替前の遅れた応答", retryCommand: "x" },
    });
  });
  await page.reload();
  await panel.getByRole("button", { name: /ブラウザ内.*に切り替える/ }).click();
  await panel.getByRole("button", { name: "切り替える", exact: true }).click();
  await page.waitForURL(/mode=browser/);
  await page.waitForTimeout(5000);
  await capture(page, "mode-after-switch");
  if ((await page.getByText("切替前の遅れた応答").count()) > 0) throw Error("遅れた応答が混入した");
  console.log("切替後の画面に、切替前の遅れた応答は出なかった");
}

// ブラウザ内の窓口で、二つのキューを購読し、片方の許可を外して戻す
async function revoke(page: Page) {
  await page.goto("http://127.0.0.1:5173/verify/browser-aws/");
  await page.waitForSelector("body[data-state=ready]", { timeout: 180000 });
  await page.getByRole("button", { name: "許可の取り消しと再許可を試す" }).click();
  await page.waitForSelector("body[data-revoke]", { timeout: 60000 });
  await capture(page, "revoke");
  const result = await page.locator("body").getAttribute("data-revoke");
  console.log(result);
  const expected = JSON.stringify({
    whileRevoked: { subscriptions: ["shipping", "audit"], shipping: ["order-1"], audit: [] },
    afterReallow: {
      subscriptions: ["shipping", "audit"],
      shipping: ["order-2"],
      audit: ["order-2"],
    },
  });
  if (result !== expected) throw Error("期待と違う: " + expected);
}

// Docker もローカル実行部も使わずに、注文配送の受け入れの流れ（docs/poc-acceptance.md）を通す
async function browserOrders(page: Page) {
  const outside: string[] = [];
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api") || url.port === "8787" || url.hostname !== "127.0.0.1")
      outside.push(request.url());
  });
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const result = page.getByRole("region", { name: "結果を調べる" });
  const queueRow = (name: string) =>
    result.locator("li.queue-row", { has: page.locator(".queue-row-name", { hasText: name }) });
  const add = async (kind: string, name: string) => {
    await button(kind).click();
    const card = page.getByRole("article", { name: new RegExp("^" + kind) }).last();
    const field = card.getByLabel("名前");
    await field.fill(name);
    await field.press("Enter");
    const named = page.getByRole("article", { name: kind + " " + name });
    await named.getByText(/利用可能/).waitFor({ timeout: 60000 });
    return named;
  };
  const connect = async (from: Locator, to: Locator) => {
    await from.getByRole("button", { name: "つなぐ" }).click();
    await to.getByRole("button", { name: "ここへつなぐ" }).click();
  };
  const publish = async (orderId: string) => {
    await page.getByLabel("入力先").selectOption({ label: "orders（SNS トピック）" });
    await page.getByLabel("流すデータ").fill(JSON.stringify({ orderId }));
    await button("トピックへ発行").click();
    await page
      .getByText(/API が受け付けた/)
      .first()
      .waitFor();
  };
  const receive = async (queue: string) => {
    await queueRow(queue).getByRole("button", { name: "受信して調べる" }).click();
    await queueRow(queue)
      .getByText(/に調べた結果/)
      .waitFor({ timeout: 30000 });
    return queueRow(queue).locator(".fact").innerText();
  };

  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await page
    .getByRole("region", { name: "実行環境" })
    .getByText("実行できます")
    .waitFor({ timeout: 180000 });
  await button(/注文を配送担当に知らせる/).click();
  const topic = await add("SNS トピック", "orders");
  const shipping = await add("SQS キュー", "shipping");
  await connect(topic, shipping);
  await page.getByText("購読中", { exact: true }).waitFor({ timeout: 60000 });
  const first = "browser-" + Date.now();
  await publish(first);
  await queueRow("shipping")
    .getByText(/未確認/)
    .waitFor();
  await capture(page, "orders-1-accepted-unconfirmed");
  const shippingFirst = await receive("shipping");
  if (!shippingFirst.includes(first)) throw Error("shipping に最初の注文が無い: " + shippingFirst);
  await capture(page, "orders-2-received");

  await page.getByText("追加要件を開く").click();
  const audit = await add("SQS キュー", "audit");
  await connect(topic, audit);
  await page.getByText("購読中", { exact: true }).nth(1).waitFor({ timeout: 60000 });
  const second = "browser-" + Date.now();
  await publish(second);
  const shippingSecond = await receive("shipping");
  await queueRow("audit")
    .getByText(/未確認/)
    .waitFor();
  await capture(page, "orders-3-shipping-only");
  const auditSecond = await receive("audit");
  if (!shippingSecond.includes(second) || !auditSecond.includes(second))
    throw Error("両方に同じ注文 ID が無い: " + shippingSecond + " / " + auditSecond);
  await capture(page, "orders-4-both-received");

  const older = page.locator("details.run-configuration[data-same-as-current=false]").last();
  await older.locator("summary").click();
  const olderLines = await older.locator("li").allInnerTexts();
  await capture(page, "orders-5-past-configuration");
  if (olderLines.some((line) => line.includes("audit")))
    throw Error("過去の構成に audit がある: " + olderLines.join(" / "));

  await page
    .locator(".connection-label", { hasText: "audit" })
    .getByRole("button", { name: "接続を外す" })
    .click();
  const third = "browser-" + Date.now();
  await publish(third);
  const shippingThird = await receive("shipping");
  const auditThird = await receive("audit");
  await capture(page, "orders-6-after-removing-line");
  if (
    !shippingThird.includes(third) ||
    auditThird.includes(third) ||
    !auditThird.includes("メッセージは無かった")
  )
    throw Error("線を外した後の配送が違う: " + shippingThird + " / " + auditThird);
  if (outside.length > 0) throw Error("ページの外への要求があった: " + outside.join(", "));
  console.log(JSON.stringify({ first, second, third, olderLines, outside: outside.length }));
}

// ブラウザ内で、世界ボス戦 E1（同期・読直し、HP3 でアオイが攻撃）を流し、終了してから新しい一局を始める
async function browserE1(page: Page) {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const terminal = (name: string) =>
    page.getByRole("article", { name: `${name}の端末の操作と表示` });
  const displayedHps = async () =>
    Promise.all(
      ["アオイ", "レン"].map(async (name) =>
        terminal(name).locator("[data-displayed-hp]").getAttribute("data-displayed-hp"),
      ),
    );
  const observation = page.getByRole("region", { name: /観察パネル/ });

  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await page
    .getByRole("region", { name: "実行環境" })
    .getByText("実行できます")
    .waitFor({ timeout: 180000 });
  await button(/世界ボス戦/).click();
  await button("構成を自分で試す").click();
  await button("参照の同期構成を読み込む").click();
  await page.locator("button[data-experiment-id=E1]").click();
  await terminal("アオイ").waitFor({ timeout: 60000 });
  await capture(page, "e1-1-started");
  await terminal("アオイ").getByRole("button", { name: "攻撃する" }).click();
  await terminal("アオイ")
    .getByRole("list", { name: /攻撃の状態/ })
    .waitFor();
  await page.waitForTimeout(500);
  await button(/を読み出す/).click();
  await page.waitForTimeout(1000);
  for (const name of ["アオイ", "レン"]) {
    await terminal(name).getByRole("button", { name: "表示を更新" }).click();
    await page.waitForTimeout(500);
  }
  await capture(page, "e1-2-confirmed-and-refreshed");
  const attackLine = await terminal("アオイ")
    .getByRole("list", { name: /攻撃の状態/ })
    .innerText();
  const observed = await observation.innerText();
  const afterE1 = { displayedHps: await displayedHps(), attackLine, observed };
  console.log(JSON.stringify(afterE1));

  await button("この実行を終了する").click();
  await page.getByText("終了した実行").waitFor();
  await button("案内なしで新しい実行を開始").click();
  await page.getByText("実行中の実行").waitFor();
  await page.waitForTimeout(500);
  await button(/を読み出す/).click();
  await page.waitForTimeout(1000);
  await capture(page, "e1-3-next-run");
  const nextRun = { displayedHps: await displayedHps(), observed: await observation.innerText() };
  console.log(JSON.stringify(nextRun));
}

// ブラウザ内で、E2（保留で先に押したアオイが負ける）と、別 ID の同時解放を画面から、
// 決定打の再送を含む E5 の手順を確認ページから流す
async function browserRig(page: Page) {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const terminal = (name: string) =>
    page.getByRole("article", { name: `${name}の端末の操作と表示` });
  const observation = page.getByRole("region", { name: /観察パネル/ });
  const history = async () =>
    (await page.getByRole("region", { name: /履歴（観測番号の順）/ }).innerText()).replace(
      /\t/g,
      " ",
    );
  const readDb = async () => {
    await button(/を読み出す/).click();
    await page.waitForTimeout(800);
    return observation.innerText();
  };

  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await page
    .getByRole("region", { name: "実行環境" })
    .getByText("実行できます")
    .waitFor({ timeout: 180000 });
  await button(/世界ボス戦/).click();
  await button("構成を自分で試す").click();
  await button("参照の同期構成を読み込む").click();
  await page.locator("button[data-experiment-id=E2]").click();
  await page.locator("[data-hold-armed=aoi]").waitFor({ timeout: 60000 });
  await terminal("アオイ").getByRole("button", { name: "攻撃する" }).click();
  await page.locator("[data-held-attack-id]").waitFor();
  await terminal("レン").getByRole("button", { name: "攻撃する" }).click();
  await page.waitForTimeout(800);
  await page.locator("[data-held-attack-id]").getByRole("button", { name: "解放" }).click();
  await page.waitForTimeout(800);
  const e2 = { observed: await readDb(), history: await history() };
  await capture(page, "rig-e2");
  console.log("E2: " + JSON.stringify(e2));

  await button("この実行を終了する").click();
  await page.getByLabel("ボスの初期HP（正の整数）").fill("1");
  await button("案内なしで新しい実行を開始").click();
  await page.getByText("実行中の実行").waitFor();
  await button("アオイの次の攻撃に保留を仕掛ける").click();
  await button("レンの次の攻撃に保留を仕掛ける").click();
  await terminal("アオイ").getByRole("button", { name: "攻撃する" }).click();
  await terminal("レン").getByRole("button", { name: "攻撃する" }).click();
  await button("保留中の攻撃を同時に解放").click();
  await page.waitForTimeout(1500);
  const together = { observed: await readDb(), history: await history() };
  await capture(page, "rig-release-together");
  console.log("同時解放: " + JSON.stringify(together));

  await page.goto("http://127.0.0.1:5173/verify/browser-world-boss/");
  await page.waitForSelector("body[data-result],body[data-error]", { timeout: 180000 });
  await capture(page, "rig-e5-procedure");
  console.log("E5: " + (await page.locator("body").getAttribute("data-result")));
}

// ブラウザ内で、同期構成の停止不可の理由を見てから、参照の非同期構成で E3（集計停止）を流す
async function browserE3(page: Page) {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const terminal = (name: string) =>
    page.getByRole("article", { name: `${name}の端末の操作と表示` });
  const workerState = () =>
    page.locator("[data-worker-state]").first().getAttribute("data-worker-state");
  const readDb = async () => {
    await button(/を読み出す/).click();
    await page.waitForTimeout(800);
    return (await page.getByRole("region", { name: /観察パネル/ }).innerText()).replace(
      /\s+/g,
      " ",
    );
  };

  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await page
    .getByRole("region", { name: "実行環境" })
    .getByText("実行できます")
    .waitFor({ timeout: 180000 });
  await button(/世界ボス戦/).click();
  await button("構成を自分で試す").click();
  await button("参照の同期構成を読み込む").click();
  await button("案内なしで新しい実行を開始").click();
  await page.locator("[data-worker-state=notApplicable]").waitFor();
  const syncReason = await page.locator("[data-worker-state=notApplicable]").innerText();
  await capture(page, "e3-1-sync-not-applicable");
  await button("この実行を終了する").click();

  await page.locator("button[data-experiment-id=E3]").click();
  await page.locator("[data-worker-state=running]").waitFor({ timeout: 60000 });
  // 空のキューを待ち受けている最中に止める
  await page.waitForTimeout(1500);
  const stopStarted = Date.now();
  await button("集計ワーカーを停止").click();
  await page.locator("[data-worker-state=stopped]").waitFor({ timeout: 10000 });
  const stopMs = Date.now() - stopStarted;
  await terminal("アオイ").getByRole("button", { name: "攻撃する" }).click();
  await page.waitForTimeout(1500);
  const aoiWhileStopped = await terminal("アオイ")
    .getByRole("list", { name: /攻撃の状態/ })
    .innerText();
  const whileStopped = await readDb();
  await capture(page, "e3-2-stopped");
  await button("集計ワーカーを再開").click();
  await page.waitForTimeout(3000);
  const afterResume = await readDb();
  await capture(page, "e3-3-resumed");
  const history = (
    await page.getByRole("region", { name: /履歴（観測番号の順）/ }).innerText()
  ).replace(/\s+/g, " ");
  console.log(
    JSON.stringify({
      syncReason,
      stopMs,
      state: await workerState(),
      aoiWhileStopped,
      whileStopped,
      afterResume,
      history,
    }),
  );
}

// ブラウザ内で、参照の通知構成で E4（アオイへの通知だけを保留してレンが討伐）を流す
async function browserE4(page: Page) {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const terminal = (name: string) =>
    page.getByRole("article", { name: `${name}の端末の操作と表示` });
  const displayedHps = async () =>
    Object.fromEntries(
      await Promise.all(
        ["アオイ", "レン"].map(async (name) => [
          name,
          await terminal(name).locator("[data-displayed-hp]").getAttribute("data-displayed-hp"),
        ]),
      ),
    );
  const confirmedHp = async () => {
    await button(/を読み出す/).click();
    await page.waitForTimeout(800);
    return (await page.getByRole("region", { name: /観察パネル/ }).innerText()).match(
      /確定HP \d+/,
    )?.[0];
  };

  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await page
    .getByRole("region", { name: "実行環境" })
    .getByText("実行できます")
    .waitFor({ timeout: 180000 });
  await button(/世界ボス戦/).click();
  await button("構成を自分で試す").click();
  await page.locator("button[data-experiment-id=E4]").click();
  await button("アオイへの通知を保留").click({ timeout: 60000 });
  await page.locator("[data-notification-hold=aoi]").waitFor();
  await terminal("レン").getByRole("button", { name: "攻撃する" }).click();
  await page.waitForTimeout(1500);
  const whileHeld = { db: await confirmedHp(), terminals: await displayedHps() };
  await capture(page, "e4-1-held");
  await page.locator("[data-notification-hold=aoi]").getByRole("button").click();
  await page.waitForTimeout(1500);
  const afterRelease = { db: await confirmedHp(), terminals: await displayedHps() };
  await capture(page, "e4-2-released");
  console.log(JSON.stringify({ whileHeld, afterRelease }));
}

// ブラウザ内で E6 の確認（ローカルの pnpm emulator:verify-world-boss-outage と同じ中身）を流す
async function browserOutage(page: Page) {
  await page.goto("http://127.0.0.1:5173/verify/browser-outage/");
  await page.waitForSelector("body[data-result],body[data-error]", { timeout: 300000 });
  await capture(page, "outage-checks");
  console.log(await page.locator("#result").innerText());
  const result = await page.locator("body").getAttribute("data-result");
  if (result === null || JSON.parse(result).unexpected) throw Error("想定と違う結果がある");
}

// ブラウザ内の製品画面で E6：E4 の途中で AWS を止めて攻撃し、再試行で起こし、読直しの構成へ流し直して比べる
async function browserE6(page: Page) {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const terminal = (name: string) =>
    page.getByRole("article", { name: `${name}の端末の操作と表示` });
  const historyText = async () =>
    (await page.getByRole("region", { name: /履歴（観測番号の順）/ }).innerText()).replace(
      /\s+/g,
      " ",
    );
  const environment = page.locator(".environment-notice");

  await page.goto("http://127.0.0.1:5173/?mode=browser");
  await page
    .getByRole("region", { name: "実行環境" })
    .getByText("実行できます")
    .waitFor({ timeout: 180000 });
  await button(/世界ボス戦/).click();
  await button("構成を自分で試す").click();
  await page.locator("button[data-experiment-id=E4]").click();
  await button("アオイへの通知を保留").click({ timeout: 60000 });
  await terminal("レン").getByRole("button", { name: "攻撃する" }).click();
  await page.waitForTimeout(1500);
  const before = await historyText();

  await stopMoto(page);
  await environment.getByRole("button", { name: "再試行" }).waitFor();
  await terminal("アオイ").getByRole("button", { name: "攻撃する" }).click();
  await page.locator(".trouble").first().waitFor();
  const trouble = await page.locator(".trouble").first().innerText();
  const aoiAttacks = await terminal("アオイ").innerText();
  const during = await historyText();
  await capture(page, "e6-1-stopped");

  await environment.getByRole("button", { name: "再試行" }).click();
  await environment.waitFor({ state: "detached", timeout: 180000 });
  await page.locator("select[data-rerun-target]").selectOption("referenceSync");
  await page.locator("button[data-rerun-source]").first().click();
  await page.getByRole("region", { name: "二つの実行の比較" }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  const comparison = (
    await page.getByRole("region", { name: "二つの実行の比較" }).innerText()
  ).replace(/\s+/g, " ");
  await capture(page, "e6-2-rerun-compared");
  console.log(JSON.stringify({ before, trouble, aoiAttacks, during, comparison }));
}

const scenarios: Record<string, (page: Page) => Promise<void>> = {
  "browser-e6": browserE6,
  "browser-outage": browserOutage,
  "browser-e4": browserE4,
  "browser-e3": browserE3,
  "browser-rig": browserRig,
  "browser-e1": browserE1,
  "browser-orders": browserOrders,
  revoke,
  "mode-entry": modeEntry,
  "distribution-cache": distributionCache,
  "aws-worker": awsWorker,
  docker: order,
  moto,
  "browser-mode": browserMode,
  "browser-runner": browserRunner,
  "docker-down": dockerDown,
};

const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  try {
    await scenarios[mode]?.(page);
  } catch (error) {
    await capture(page, "failure");
    throw error;
  }
} finally {
  await browser.close();
}
