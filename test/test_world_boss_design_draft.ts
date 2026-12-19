import assert from "node:assert/strict";
import { test } from "node:test";
import { worldBossConfigurationSchema } from "../src/domain/worldBoss/configuration.ts";
import { REFERENCE_ASYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import {
  EMPTY_BATTLE_DESIGN,
  forExecution,
  placePart,
  removePart,
} from "../src/web/worldBoss/designDraft.ts";

test("設計は端末だけで始まり、実行用に処理を補っても図や接続は変わらない", () => {
  const draft = EMPTY_BATTLE_DESIGN;
  assert.deepEqual(
    draft.nodes.map((node) => node.kind),
    ["aoiTerminal", "renTerminal"],
  );
  const config = forExecution(draft);
  worldBossConfigurationSchema.parse(config);
  assert.deepEqual(config.connections, []);
  assert.equal(draft.nodes.length, 2);
  for (const player of draft.nodes) assert.equal(removePart(draft, player.id), draft);
});

test("ゲーム側の処理は1個ずつ配置でき、外すとその処理の接続だけが消える", () => {
  for (const kind of ["reception", "tallyWorker", "notifier"] as const) {
    const position = { x: 340, y: 80 };
    const draft = placePart(EMPTY_BATTLE_DESIGN, kind, "unused", position);
    assert.deepEqual(draft.nodes.at(-1)?.position, position);
    assert.equal(placePart(draft, kind, "unused"), draft);
    worldBossConfigurationSchema.parse(forExecution(draft));
  }
  const before = REFERENCE_ASYNC_CONFIGURATION;
  const worker = before.nodes.find((node) => node.kind === "tallyWorker");
  assert.ok(worker);
  const after = removePart(before, worker.id);
  assert.equal(after.nodes.length, before.nodes.length - 1);
  assert.deepEqual(
    after.connections,
    before.connections.filter(
      (line) => line.sourceNodeId !== worker.id && line.targetNodeId !== worker.id,
    ),
  );
  worldBossConfigurationSchema.parse(forExecution(after));
});
