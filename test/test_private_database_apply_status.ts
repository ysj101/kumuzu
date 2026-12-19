import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrivateDatabaseApplyResult } from "../src/domain/privateDatabase/applyResult.ts";
import {
  WITHOUT_CONNECTIONS,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import {
  applyProgressOf,
  elementStatusOf,
  resourceKeyOf,
  type AppliedConfiguration,
} from "../src/web/privateDatabase/applyStatus.ts";
import {
  connectionOf,
  DATABASE_SERVER,
  FROM_INTERNET,
  MAIN_VPC,
  PRIVATE_DATABASE_CONFIGURATION,
  PRIVATE_SUBNET,
  PUBLIC_SUBNET,
  WEB_SERVER,
} from "./private_database_fixtures.ts";

const WEB_PORT = 80;

const AVAILABLE_RESULT: PrivateDatabaseApplyResult = {
  elements: {
    [MAIN_VPC.id]: { status: "available", resourceId: "vpc-1", replacedResourceIds: [] },
    [PUBLIC_SUBNET.id]: { status: "available", resourceId: "subnet-1", replacedResourceIds: [] },
    [PRIVATE_SUBNET.id]: { status: "available", resourceId: "subnet-2", replacedResourceIds: [] },
    [WEB_SERVER.id]: { status: "available", resourceId: "i-2", replacedResourceIds: ["i-1"] },
    [DATABASE_SERVER.id]: { status: "failed", reason: "起動できませんでした" },
  },
  steps: [{ description: "EC2 を起動する", outcome: "done" }],
};

const appliedWith = (
  outcome: AppliedConfiguration["outcome"],
  configuration = PRIVATE_DATABASE_CONFIGURATION,
): AppliedConfiguration => ({ configuration, outcome });

const editing = (
  update: (
    element: PrivateDatabaseConfiguration["elements"][number],
  ) => PrivateDatabaseConfiguration["elements"][number],
): PrivateDatabaseConfiguration => ({
  ...WITHOUT_CONNECTIONS,
  elements: PRIVATE_DATABASE_CONFIGURATION.elements.map(update),
});

const movedWeb = editing((element) =>
  element.id === WEB_SERVER.id ? { ...WEB_SERVER, subnetId: PRIVATE_SUBNET.id } : element,
);

test("反映の結果が今の構成のものなら、要素ごとの結果を示す", () => {
  const applied = appliedWith({ applied: true, result: AVAILABLE_RESULT });

  assert.deepEqual(elementStatusOf(applied, PRIVATE_DATABASE_CONFIGURATION, WEB_SERVER), {
    state: "available",
    resourceId: "i-2",
    replacedResourceIds: ["i-1"],
  });
  assert.deepEqual(elementStatusOf(applied, PRIVATE_DATABASE_CONFIGURATION, DATABASE_SERVER), {
    state: "failed",
    reason: "起動できませんでした",
  });
});

test("名前や座標だけを変えた構成でも、前の結果をそのまま示す", () => {
  const applied = appliedWith({ applied: true, result: AVAILABLE_RESULT });
  const renamed = editing((element) =>
    element.kind === "ec2Instance"
      ? { ...element, label: "新しい名前", position: { x: 300, y: 200 } }
      : { ...element, label: "新しい名前", bounds: { x: 5, y: 5, width: 700, height: 500 } },
  );

  assert.equal(resourceKeyOf(renamed), resourceKeyOf(PRIVATE_DATABASE_CONFIGURATION));
  assert.equal(elementStatusOf(applied, renamed, MAIN_VPC).state, "available");
});

test("所属・範囲・インターネットへの切り替えが変わると、反映し直すまで作成中にする", () => {
  const applied = appliedWith({ applied: true, result: AVAILABLE_RESULT });
  const changes = [
    movedWeb,
    editing((element) =>
      element.id === PUBLIC_SUBNET.id ? { ...PUBLIC_SUBNET, routesToInternet: false } : element,
    ),
    editing((element) =>
      element.id === PRIVATE_SUBNET.id ? { ...PRIVATE_SUBNET, cidrBlock: "10.0.7.0/24" } : element,
    ),
  ];

  changes.forEach((changed) => {
    assert.notEqual(resourceKeyOf(changed), resourceKeyOf(PRIVATE_DATABASE_CONFIGURATION));
    assert.equal(elementStatusOf(applied, changed, MAIN_VPC).state, "pending");
  });
});

test("パブリック IP の切り替えと接続の変更も、反映し直すまで作成中にする", () => {
  const applied = appliedWith({ applied: true, result: AVAILABLE_RESULT });
  const changes = [
    editing((element) =>
      element.id === WEB_SERVER.id ? { ...WEB_SERVER, publicIp: true } : element,
    ),
    {
      ...PRIVATE_DATABASE_CONFIGURATION,
      connections: [connectionOf("conn0001", FROM_INTERNET, WEB_SERVER.id, WEB_PORT)],
    },
  ];

  changes.forEach((changed) => {
    assert.notEqual(resourceKeyOf(changed), resourceKeyOf(PRIVATE_DATABASE_CONFIGURATION));
    assert.equal(elementStatusOf(applied, changed, MAIN_VPC).state, "pending");
  });
});

test("インターネットの印を置いたり動かしたりしても、反映し直さない", () => {
  const placed = {
    ...PRIVATE_DATABASE_CONFIGURATION,
    internet: { position: { x: 12, y: 34 } },
  };

  assert.equal(resourceKeyOf(placed), resourceKeyOf(PRIVATE_DATABASE_CONFIGURATION));
});

test("所属を変えた EC2 は、反映が終わるまで入れ替え中と示す。ほかの要素は作成中", () => {
  const applied = appliedWith({ applied: true, result: AVAILABLE_RESULT });
  const movedElement = movedWeb.elements.find(({ id }) => id === WEB_SERVER.id);
  assert.ok(movedElement);

  assert.deepEqual(elementStatusOf(applied, movedWeb, movedElement), {
    state: "pending",
    replacing: true,
  });
  assert.deepEqual(elementStatusOf(applied, movedWeb, DATABASE_SERVER), {
    state: "pending",
    replacing: false,
  });
  assert.deepEqual(elementStatusOf(null, movedWeb, movedElement), {
    state: "pending",
    replacing: false,
  });
  assert.deepEqual(applyProgressOf(applied, movedWeb), {
    state: "applying",
    replacing: [WEB_SERVER.label],
  });
});

test("反映し直している間と、反映を依頼できなかったとき", () => {
  assert.deepEqual(elementStatusOf(appliedWith(null), PRIVATE_DATABASE_CONFIGURATION, MAIN_VPC), {
    state: "pending",
    replacing: false,
  });
  assert.deepEqual(
    elementStatusOf(
      appliedWith({ applied: false, reason: "接続できません" }),
      PRIVATE_DATABASE_CONFIGURATION,
      MAIN_VPC,
    ),
    { state: "failed", reason: "接続できません" },
  );
});

test("どこまで反映できたかは、済んだ手順の数と止まった手順で示す", () => {
  const stopped: PrivateDatabaseApplyResult = {
    elements: {},
    steps: [
      { description: "VPC を作る", outcome: "done" },
      { description: "サブネットを作る", outcome: "done" },
      { description: "EC2 を起動する", outcome: "failed", reason: "起動できませんでした" },
      { description: "EC2 を起動する", outcome: "skipped" },
    ],
  };

  assert.deepEqual(
    applyProgressOf(
      appliedWith({ applied: true, result: stopped }),
      PRIVATE_DATABASE_CONFIGURATION,
    ),
    {
      state: "stopped",
      steps: stopped.steps,
      doneCount: 2,
      failedAt: 2,
      reason: "起動できませんでした",
    },
  );
});

test("反映の進み具合の、それ以外の状態", () => {
  const configuration = PRIVATE_DATABASE_CONFIGURATION;
  const unread: PrivateDatabaseApplyResult = {
    elements: { [MAIN_VPC.id]: { status: "failed", reason: "読めませんでした" } },
    steps: [],
  };

  assert.deepEqual(applyProgressOf(null, { elements: [], ...WITHOUT_CONNECTIONS }), {
    state: "idle",
  });
  assert.deepEqual(applyProgressOf(null, configuration), { state: "applying", replacing: [] });
  assert.deepEqual(applyProgressOf(appliedWith(null), configuration), {
    state: "applying",
    replacing: [],
  });
  assert.deepEqual(
    applyProgressOf(appliedWith({ applied: false, reason: "届きません" }), configuration),
    { state: "unrequested", reason: "届きません" },
  );
  assert.deepEqual(applyProgressOf(appliedWith({ applied: true, result: unread }), configuration), {
    state: "unread",
    reason: "読めませんでした",
  });
  assert.deepEqual(
    applyProgressOf(
      appliedWith({ applied: true, result: { elements: {}, steps: [] } }),
      configuration,
    ),
    { state: "applied", steps: [] },
  );
});
