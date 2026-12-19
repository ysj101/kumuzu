import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultOrderRoles, retainOrderRoles } from "../src/domain/orders/roles.ts";
import {
  databaseRolesOf,
  databaseRoleProblem,
  retainDatabaseRoles,
} from "../src/domain/privateDatabase/roles.ts";
import { EMPTY_DESIGN } from "../src/domain/orders/design.ts";
import {
  PRIVATE_DATABASE_CONFIGURATION as configuration,
  WEB_SERVER,
  DATABASE_SERVER,
} from "./private_database_fixtures.ts";

test("キューは配置順を既定値にし、同名でもIDを保持する", () => {
  const nodes = ["one", "two"].map((id) => ({
    id,
    kind: "sqsQueue" as const,
    label: "同名",
    position: { x: 0, y: 0 },
  }));
  const design = { ...EMPTY_DESIGN, nodes };
  assert.deepEqual(defaultOrderRoles(design), { delivery: "one", audit: "two" });
  const selectedBeforePlacement = retainOrderRoles(EMPTY_DESIGN, {});
  assert.deepEqual(selectedBeforePlacement, {});
  assert.deepEqual(
    { ...defaultOrderRoles(design), ...selectedBeforePlacement },
    { delivery: "one", audit: "two" },
  );
  const oneQueue = { ...design, nodes: nodes.slice(0, 1) };
  const selectedBeforeAudit = retainOrderRoles(oneQueue, selectedBeforePlacement);
  assert.deepEqual(
    { ...defaultOrderRoles(design), ...selectedBeforeAudit },
    { delivery: "one", audit: "two" },
  );
  const selected = retainOrderRoles(design, selectedBeforeAudit);
  assert.deepEqual(retainOrderRoles({ ...design, nodes: nodes.slice(1) }, selected), selected);
  assert.equal(retainOrderRoles(design, { delivery: null }).delivery, null);
});

test("EC2は配置順とIDで選び、未配置・削除・兼任を拒否する", () => {
  const roles = databaseRolesOf(configuration);
  assert.deepEqual(roles, { webId: WEB_SERVER.id, databaseId: DATABASE_SERVER.id });
  assert.equal(databaseRoleProblem(configuration, roles), null);
  assert.equal(
    databaseRoleProblem(configuration, { webId: DATABASE_SERVER.id, databaseId: WEB_SERVER.id }),
    null,
  );
  for (const webId of [null, "deleted", DATABASE_SERVER.id])
    assert.notEqual(databaseRoleProblem(configuration, { ...roles, webId }), null);
  assert.deepEqual(retainDatabaseRoles({ ...configuration, elements: [] }, roles), roles);
});
