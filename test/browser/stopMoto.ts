import type { Page } from "playwright";

// Vite の検証環境だけで障害を再現する。通常画面には停止操作を置かない。
export const stopMoto = async (page: Page) => {
  await page.evaluate(async () => {
    const url = "/src/web/runtime/activeRuntime.ts";
    const { activeRuntime }: typeof import("../../src/web/runtime/activeRuntime.ts") = await import(
      url
    );
    const { stopAws } = activeRuntime();
    if (!stopAws) throw new Error("ブラウザ実行環境ではありません");
    stopAws();
  });
};
