import { mkdir } from "node:fs/promises";
import path from "node:path";
import { after, before } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";

const READY_TIMEOUT_MS = 180_000;
const VIEWPORT = { width: 1600, height: 1100 };
const LOCAL_RUNNER_PORT = "8787";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const evidenceDirectory = path.join(
  repositoryRoot,
  ".verify-evidence",
  `browser-tests-${Date.now()}`,
);

type Session = { server: ViteDevServer; browser: Browser; origin: string };
const session: { current: Session | null } = { current: null };

// 試験ファイルごとに、開発サーバー（Vite）と Chromium を一つずつ起こす。ローカル実行部は起こさない
export const useBrowserSession = (): void => {
  before(async () => {
    const server = await createServer({
      root: repositoryRoot,
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0 },
    });
    await server.listen();
    const origin = server.resolvedUrls?.local[0]?.replace(/\/$/, "");
    if (origin === undefined) {
      throw new Error("開発サーバーの URL が分かりません");
    }
    const browser = await chromium.launch({ executablePath: process.env.CHROME });
    session.current = { server, browser, origin };
  });
  after(async () => {
    await session.current?.browser.close();
    await session.current?.server.close();
  });
};

const currentSession = (): Session => {
  if (session.current === null) {
    throw new Error("useBrowserSession() を試験ファイルの先頭で呼んでください");
  }
  return session.current;
};

export type BrowserScene = { page: Page; origin: string; outside: string[] };

const isOutside = (url: URL, origin: URL): boolean =>
  url.pathname.startsWith("/api") || url.port === LOCAL_RUNNER_PORT || url.host !== origin.host;

// 新しいブラウザ文脈で場面を流す。ページの外（/api・ローカル実行部・ほかのホスト）への要求が一つでもあれば失敗にし、
// 失敗したら、その場面の画面を残して、場所を失敗の理由に添える
export const inBrowser = async (
  scene: string,
  body: (scene: BrowserScene) => Promise<void>,
): Promise<void> => {
  const { browser, origin } = currentSession();
  const context = await browser.newContext({ viewport: VIEWPORT });
  const outside: string[] = [];
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (isOutside(url, new URL(origin))) {
      outside.push(request.url());
    }
  });
  const page = await context.newPage();
  try {
    await body({ page, origin, outside });
    if (outside.length > 0) {
      throw new Error(`ページの外への要求がありました: ${outside.join(", ")}`);
    }
  } catch (error) {
    await mkdir(evidenceDirectory, { recursive: true });
    const screenshot = path.join(evidenceDirectory, `${scene}.png`);
    await page.screenshot({ path: screenshot, fullPage: true });
    throw new Error(`${scene} で失敗しました（画面: ${screenshot}）`, { cause: error });
  } finally {
    await context.close();
  }
};

export const openInBrowserMode = async (
  { page, origin }: BrowserScene,
  pathName = "/",
): Promise<void> => {
  await page.goto(`${origin}${pathName}?mode=browser`);
  await page
    .getByRole("region", { name: "実行環境" })
    .getByText("実行できます")
    .waitFor({ timeout: READY_TIMEOUT_MS });
};

export const VERIFY_PAGE_TIMEOUT_MS = 300_000;
