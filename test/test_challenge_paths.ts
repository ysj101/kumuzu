import { BUILTIN_CHALLENGES } from "../src/domain/catalog.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { challengePaths, pathOf, screenAt } from "../src/web/challengePaths.ts";

test("収録お題と世界ボス戦の各画面を配信先の下で一意に開ける", () => {
  assert.equal(new Set(challengePaths).size, challengePaths.length);
  for (const base of ["/", "/kumuzu/"]) {
    for (const path of challengePaths) {
      const view = screenAt(base + path, base, "自分のお題");
      assert.equal(pathOf(view), path);
      assert.deepEqual(screenAt(base + path.slice(0, -1), base, "自分のお題"), view);
    }
    for (const challenge of BUILTIN_CHALLENGES) {
      assert.deepEqual(screenAt(base + "challenges/" + challenge.slug + "/", base, null), {
        screen: "design",
        challenge,
        followUp: false,
      });
    }
  }
});

test("要件のないカスタムURLや対象外のパスではお題選択に戻る", () => {
  for (const path of [
    "/kumuzu/",
    "/kumuzu/challenges/custom/",
    "/kumuzu/challenges/custom/follow-up/",
    "/kumuzu/challenges/unknown/",
    "/challenges/orders/",
  ]) {
    assert.deepEqual(screenAt(path, "/kumuzu/", null), { screen: "picker" });
  }
});
