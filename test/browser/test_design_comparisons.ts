import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";
import { comparisons } from "./designComparisons.ts";

useBrowserSession();

for (const [caseId, comparison] of comparisons.entries()) {
  test(`${caseId} ${comparison.path} 同じ入力でAWS構成による観測の違いを確かめる`, async () => {
    for (const [index, variant] of comparison.variants.entries()) {
      await inBrowser(
        `design-${caseId}-${comparison.path.replaceAll("/", "-")}${index}`,
        async (scene) => {
          await openInBrowserMode(scene);
          await comparison.open(scene.page);
          assert.equal(new URL(scene.page.url()).pathname, "/" + comparison.path);
          await variant.configure(scene.page);
          assert.equal(
            await comparison.runAndObserve(scene.page),
            variant.expected,
            variant.design,
          );
        },
      );
    }
  });
}
