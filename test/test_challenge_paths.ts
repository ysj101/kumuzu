import { BUILTIN_CHALLENGES } from "../src/domain/catalog.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { challengePaths, pathOf, screenAt } from "../src/web/challengePaths.ts";

test("収録お題と「最後の一撃は誰のもの？」の各画面を配信先の下で一意に開ける", () => {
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

test("領域の課題は直接開けるが、収録お題の一覧には含めない", () => {
  for (const base of ["/", "/kumuzu/"]) {
    assert.deepEqual(screenAt(base + "challenges/private-database/", base, null), {
      screen: "privateDatabase",
    });
  }
  assert.ok(challengePaths.includes(pathOf({ screen: "privateDatabase" })));
  assert.ok(BUILTIN_CHALLENGES.every((challenge) => challenge.slug !== "private-database"));
});
