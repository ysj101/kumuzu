import assert from "node:assert/strict";
import { test } from "node:test";
import { selectExecutionMode } from "../src/web/runtime/executionMode.ts";

test("URL の指定を、ビルドの既定より優先する", () => {
  assert.equal(selectExecutionMode("?mode=browser", "local"), "browser");
  assert.equal(selectExecutionMode("?mode=local", "browser"), "local");
  assert.equal(selectExecutionMode("?challenge=1&mode=browser", undefined), "browser");
});

test("URL に指定が無ければビルドの既定を使い、それも無ければローカルにする", () => {
  assert.equal(selectExecutionMode("", "browser"), "browser");
  assert.equal(selectExecutionMode("", "local"), "local");
  assert.equal(selectExecutionMode("", undefined), "local");
  assert.equal(selectExecutionMode("?other=1", undefined), "local");
});

test("読めない値は無かったものとして扱う", () => {
  const unreadable = ["?mode=", "?mode=Browser", "?mode=docker", "?mode=browser%20", "?mode"];
  unreadable.forEach((search) => {
    assert.equal(selectExecutionMode(search, "browser"), "browser", search);
    assert.equal(selectExecutionMode(search, undefined), "local", search);
  });
  ["", "Browser", "aws", " local"].forEach((configured) => {
    assert.equal(selectExecutionMode("", configured), "local", configured);
  });
});

test("同じキーが複数あれば最初の値で決める", () => {
  assert.equal(selectExecutionMode("?mode=browser&mode=local", undefined), "browser");
  assert.equal(selectExecutionMode("?mode=nope&mode=browser", undefined), "local");
});
