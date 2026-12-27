import assert from "node:assert/strict";
import { test } from "node:test";
import { ESLint } from "eslint";

const eslint = new ESLint();
const lint = async (filePath: string, source: string) => {
  const [result] = await eslint.lintText(source, { filePath });
  assert.ok(result);
  assert.equal(result.fatalErrorCount, 0, source);
  return result.messages
    .filter((message) => message.ruleId === "kumuzu/challenge-boundaries")
    .map((message) => message.messageId);
};

test("課題の境界をまたぐ参照を両方向・全層で検出する", async () => {
  const examples = [
    ["src/domain/orders/design.ts", 'import type { Attack } from "../worldBoss/attack.ts";'],
    ["src/web/worldBoss/FirstBattle.tsx", 'export { Workbench } from "../orders/Workbench.tsx";'],
    ["src/runner/orders/routes.ts", 'export * from "../worldBoss/routes.ts";'],
    ["src/web/orders/design/NodeCard.tsx", 'void import("../../../domain/worldBoss/attack.ts");'],
    ["src/domain/worldBoss/run.ts", 'type T = import("../orders/design.ts").Design;'],
    ["src/web/orders/Workbench.tsx", 'import "/src/web/worldBoss/worldBoss.css";'],
    ["src/web/design/NameField.tsx", 'export * from "../orders/design/NodeCard.tsx";'],
    ["src/web/worldBoss/FirstBattle.tsx", 'export * from "../../domain/catalog.ts";'],
    ["src/web/orders/Workbench.tsx", 'import "../challengePaths";'],
    ["src/web/runtime/runtime.ts", 'export * from "../../runner/app.js";'],
    ["src/web/anotherTask/index.ts", 'import "../orders/../worldBoss/FirstBattle.tsx";'],
  ] as const;
  for (const [file, source] of examples)
    assert.deepEqual(await lint(file, source), ["boundary"], file + " " + source);
  assert.deepEqual(await lint("src/web/orders/Workbench.tsx", "void import(path);"), ["dynamic"]);
});

test("同じ課題の別層・共通部品・アプリの組み立ては許可する", async () => {
  assert.deepEqual(
    await lint(
      "src/web/orders/Workbench.tsx",
      'import "../../domain/orders/design.ts"; import "../design/geometry.ts"; import "react";',
    ),
    [],
  );
  assert.deepEqual(
    await lint(
      "src/web/App.tsx",
      'import "./worldBoss/FirstBattle.tsx"; import "./orders/Workbench.tsx";',
    ),
    [],
  );
});

test("新しい課題でも直接通信とターミナルへの書き込みを検出する", async () => {
  const file = "src/web/newTask/ui.ts";
  for (const source of [
    'fetch("/api");',
    'window.fetch("/api");',
    'import "../runtime/runnerRequest.ts";',
    'import "../runtime/activeRuntime.ts";',
    'import "../../browserAws/activityLog.ts";',
  ]) {
    assert.deepEqual(await lint(file, source), ["execution"]);
  }
  assert.deepEqual(await lint(file, 'import {challengeExecution} from "../runnerClient.ts";'), []);
});
