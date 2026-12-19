import assert from "node:assert/strict";

import { test } from "node:test";

import type { ReachabilityVerdict } from "../src/domain/privateDatabase/reachability.ts";
import { assessPrivateDatabase } from "../src/domain/privateDatabase/assessment.ts";

import {
  databaseRoleProblem,
  databaseRolesOf,
  retainDatabaseRoles,
} from "../src/domain/privateDatabase/roles.ts";

import type {
  PrivateDatabaseReadBack,
  ServerReadBack,
} from "../src/domain/privateDatabase/readBack.ts";

import type { PrivateDatabaseConfiguration } from "../src/domain/privateDatabase/configuration.ts";

import { databaseObservationOf } from "../src/web/privateDatabase/assessmentObservation.ts";

import type { ReadBackHistory } from "../src/web/privateDatabase/useReadBackHistory.ts";

import type { AppliedConfiguration } from "../src/web/privateDatabase/applyStatus.ts";

import {
  PRIVATE_DATABASE_CONFIGURATION as configuration,
  WEB_SERVER,
  DATABASE_SERVER,
  PUBLIC_SUBNET,
  PRIVATE_SUBNET,
} from "./private_database_fixtures.ts";

const roles = databaseRolesOf(configuration);

const located = (
  id: string,
  subnetId: string,
  state: "active" | "blackhole" | "absent",
): ServerReadBack => ({
  status: "located",
  instanceResourceId: `r-${id}`,
  publicIp: false,
  securityGroup: null,
  subnet: { elementId: subnetId, resourceId: `r-${subnetId}`, vpcResourceId: "vpc-1" },
  routeTable: { resourceId: "rtb-1", association: "subnet" },
  internetRoute: state === "absent" ? { state } : { state, internetGatewayResourceId: "igw-1" },
});

const resultOf = (
  web: "active" | "blackhole" | "absent" = "active",
  db: "active" | "blackhole" | "absent" = "absent",
): PrivateDatabaseReadBack => ({
  applied: {
    elements: Object.fromEntries(
      configuration.elements.map(({ id }) => [
        id,
        { status: "available", resourceId: `r-${id}`, replacedResourceIds: [] },
      ]),
    ),
    steps: [{ description: "反映", outcome: "done" }],
  },
  servers: {
    [WEB_SERVER.id]: located(WEB_SERVER.id, PUBLIC_SUBNET.id, web),
    [DATABASE_SERVER.id]: located(DATABASE_SERVER.id, PRIVATE_SUBNET.id, db),
  },
});

const assess = (result = resultOf(), current = configuration) =>
  assessPrivateDatabase(current, roles, { status: "observed", result, verdicts: [] });

const routeStatuses = (result = resultOf()) =>
  assess(result)
    .slice(0, 2)
    .map(({ status }) => status);

const applied: AppliedConfiguration = {
  configuration,
  outcome: { applied: true, result: resultOf().applied },
};

const history = (
  result = resultOf(),
): Pick<ReadBackHistory, "records" | "assessmentStart" | "pending" | "requestError"> => ({
  records: [{ order: 1, version: 1, configuration, result, verdicts: [] }],
  assessmentStart: 0,
  pending: null,
  requestError: null,
});

test("#198 defaults to EC2 placement order, identifies duplicate labels by ID, and permits reassignment", () => {
  assert.deepEqual(roles, { webId: WEB_SERVER.id, databaseId: DATABASE_SERVER.id });
  const renamed = {
    ...configuration,
    elements: configuration.elements.map((element) => ({ ...element, label: "same name" })),
  };
  assert.deepEqual(databaseRolesOf(renamed), roles);
  const swapped = { webId: DATABASE_SERVER.id, databaseId: WEB_SERVER.id };
  assert.deepEqual(databaseRolesOf(renamed, swapped), swapped);
  assert.equal(databaseRoleProblem(renamed, swapped), null);
  assert.equal(databaseRoleProblem(configuration, roles), null);
});

test("#198 retains default IDs as servers are placed; deletion does not silently reassign a role", () => {
  const empty = { ...configuration, elements: [] };
  const initial = retainDatabaseRoles(empty, {});
  const one = {
    ...configuration,
    elements: configuration.elements.filter(({ id }) => id !== DATABASE_SERVER.id),
  };
  const first = retainDatabaseRoles(one, initial);
  assert.equal(first.webId, WEB_SERVER.id);
  assert.equal(first.databaseId, undefined);
  const both = retainDatabaseRoles(configuration, first);
  assert.deepEqual(both, roles);
  const deleted = {
    ...configuration,
    elements: configuration.elements.filter(({ id }) => id !== WEB_SERVER.id),
  };
  assert.deepEqual(retainDatabaseRoles(deleted, both), roles);
  assert.match(databaseRoleProblem(deleted, roles) ?? "", /削除済み/);
  assert.equal(retainDatabaseRoles(configuration, { webId: null }).webId, null);
});

test("#198 unplaced, deleted, non-EC2, and duplicate role IDs never achieve routes", () => {
  for (const invalid of [
    { webId: null, databaseId: null },
    { ...roles, webId: "deleted-id" },
    { ...roles, webId: PUBLIC_SUBNET.id },
    { webId: WEB_SERVER.id, databaseId: WEB_SERVER.id },
  ]) {
    assert.ok(databaseRoleProblem(configuration, invalid));
    assert.ok(
      assessPrivateDatabase(configuration, invalid, {
        status: "observed",
        verdicts: [],
        result: resultOf(),
      }).every(({ status }) => status !== "achieved"),
    );
  }
  assert.ok(databaseRoleProblem({ ...configuration, elements: [] }, roles));
});

test("#202 current successful readback achieves only route conditions with evidence, never real traffic", () => {
  assert.deepEqual(routeStatuses(), ["achieved", "achieved"]);
  for (const assessment of assess().slice(0, 2)) {
    assert.match(assessment.reason, /rtb-1/);
    assert.match(assessment.reason, /実通信は未検証/);
  }
  assert.deepEqual(routeStatuses(resultOf("active", "blackhole")), ["achieved", "achieved"]);
  const state = databaseObservationOf(configuration, history(), applied, true, roles);
  assert.equal(state.status, "observed");
});

test("#202 uses observed routes, not design intent; explains DB exposure and Web route shortage", () => {
  assert.deepEqual(routeStatuses(resultOf("absent", "active")), ["unmet", "unmet"]);
  assert.deepEqual(routeStatuses(resultOf("blackhole", "absent")), ["unmet", "achieved"]);
  assert.match(assess(resultOf("absent", "active"))[0]?.reason ?? "", /Web の有効な公開経路が不足/);
  assert.match(
    assess(resultOf("absent", "active"))[1]?.reason ?? "",
    /DB に有効な公開経路があります/,
  );
});

test("#202 missing, unread, failed, skipped, and inconsistent readbacks are unobserved", () => {
  const mutations: ((result: PrivateDatabaseReadBack) => void)[] = [
    (result) => {
      result.servers = Object.fromEntries(
        Object.entries(result.servers).filter(([id]) => id !== WEB_SERVER.id),
      );
    },
    (result) => {
      result.servers[DATABASE_SERVER.id] = { status: "unread", reason: "permission denied" };
    },
    (result) => {
      result.applied.steps = [{ description: "failed", outcome: "failed", reason: "stopped" }];
    },
    (result) => {
      result.applied.steps = [{ description: "skipped", outcome: "skipped" }];
    },
    (result) => {
      result.applied.elements = Object.fromEntries(
        Object.entries(result.applied.elements).filter(([id]) => id !== WEB_SERVER.id),
      );
    },
    (result) => {
      result.applied.elements[PUBLIC_SUBNET.id] = { status: "failed", reason: "failed" };
    },
    (result) => {
      result.servers[WEB_SERVER.id] = located(WEB_SERVER.id, PRIVATE_SUBNET.id, "active");
    },
    (result) => {
      result.servers[WEB_SERVER.id] = located("different-instance", PUBLIC_SUBNET.id, "active");
    },
  ];
  for (const mutate of mutations) {
    const result = resultOf();
    mutate(result);
    assert.deepEqual(routeStatuses(result), ["unobserved", "unobserved"]);
  }
  const missingParent: PrivateDatabaseConfiguration = {
    ...configuration,
    elements: configuration.elements.filter(({ id }) => id !== PUBLIC_SUBNET.id),
  };
  assert.ok(
    assess(resultOf(), missingParent)
      .slice(0, 2)
      .every(({ status }) => status === "unobserved"),
  );
});

test("#202 ignores stale history and earlier success after failures or missing observations", () => {
  const moved = {
    ...configuration,
    elements: configuration.elements.map((element) =>
      element.id === DATABASE_SERVER.id
        ? { ...DATABASE_SERVER, subnetId: PUBLIC_SUBNET.id }
        : element,
    ),
  };
  const movedApplied: AppliedConfiguration = {
    configuration: moved,
    outcome: { applied: true, result: resultOf().applied },
  };
  assert.equal(
    databaseObservationOf(moved, history(), movedApplied, true, roles).status,
    "unobserved",
  );
  const cases = [
    { ...history(), records: [] },
    { ...history(), pending: "readBack" as const },
    { ...history(), requestError: "request failed" },
    {
      ...history(),
      records: [
        ...history().records,
        { order: 2, version: 2, configuration: moved, result: resultOf(), verdicts: [] },
      ],
    },
  ];
  for (const current of cases) {
    const observation = databaseObservationOf(configuration, current, applied, true, roles);
    assert.equal(observation.status, "unobserved");
    assert.ok(
      assessPrivateDatabase(configuration, roles, observation)
        .slice(0, 2)
        .every(({ status }) => status === "unobserved"),
    );
  }
  for (const application of [
    null,
    { configuration, outcome: null },
    { configuration, outcome: { applied: false as const, reason: "apply failed" } },
  ]) {
    assert.equal(
      databaseObservationOf(configuration, history(), application, true, roles).status,
      "unobserved",
    );
  }
  assert.equal(
    databaseObservationOf(configuration, history(), applied, false, roles).status,
    "unobserved",
  );
});

test("#202 renames and drawing-only movement preserve current observation and explicit IDs", () => {
  const renamed = {
    ...configuration,
    elements: configuration.elements.map((element) =>
      element.kind === "ec2Instance"
        ? { ...element, label: "same", position: { x: 100, y: 100 } }
        : element,
    ),
  };
  const observation = databaseObservationOf(renamed, history(), applied, true, roles);
  assert.equal(observation.status, "observed");
  assert.deepEqual(
    assessPrivateDatabase(renamed, roles, observation)
      .slice(0, 2)
      .map(({ status }) => status),
    ["achieved", "achieved"],
  );
});

const webCheck: ReachabilityVerdict = {
  query: { from: { kind: "internet" }, to: WEB_SERVER.id, port: 443 },
  reachability: {
    status: "reachable",
    stages: [{ check: "ingress", met: true, detail: "allow 443" }],
  },
};
const record = (verdicts: ReachabilityVerdict[] = [], result = resultOf()) => ({
  order: 1,
  version: 1,
  configuration,
  result,
  verdicts,
});

test("#203 only consecutive valid observations contribute, even when a version is reused", () => {
  const current = history();
  const inspect = () => databaseObservationOf(configuration, current, applied, true, roles);
  const checks = () => {
    const observation = inspect();
    assert.equal(observation.status, "observed");
    return observation.verdicts;
  };
  current.records = [record([webCheck]), record(), record([webCheck])];
  assert.deepEqual(checks(), [webCheck, webCheck]);
  current.pending = "reachability";
  assert.equal(inspect().status, "unobserved");
  current.pending = null;
  current.assessmentStart = current.records.length;
  assert.equal(inspect().status, "unobserved");
  current.records.push(record());
  assert.deepEqual(checks(), []);
  current.assessmentStart = 0;
  const broken = resultOf();
  broken.servers[WEB_SERVER.id] = { status: "unread", reason: "error" };
  const replaced = resultOf();
  replaced.servers[WEB_SERVER.id] = located("old", PUBLIC_SUBNET.id, "active");
  replaced.applied.elements[WEB_SERVER.id] = {
    status: "available",
    resourceId: "r-old",
    replacedResourceIds: [],
  };
  for (const gap of [
    record([], broken),
    record([], replaced),
    { ...record(), configuration: { ...configuration, elements: [] } },
  ]) {
    current.records = [record([webCheck]), gap, record()];
    assert.deepEqual(checks(), []);
  }
});

const dbCheck: ReachabilityVerdict = {
  query: { from: { kind: "internet" }, to: DATABASE_SERVER.id, port: 5432 },
  reachability: {
    status: "unreachable",
    stages: [{ check: "internetRoute", met: false, detail: "no public route" }],
  },
};
const internalCheck: ReachabilityVerdict = {
  query: { from: { kind: "ec2Instance", id: WEB_SERVER.id }, to: DATABASE_SERVER.id, port: 5432 },
  reachability: webCheck.reachability,
};
const allChecks = [webCheck, dbCheck, internalCheck];
const traffic = (verdicts: ReachabilityVerdict[], followUp = false, selected = roles) =>
  assessPrivateDatabase(
    configuration,
    selected,
    { status: "observed", result: resultOf(), verdicts },
    followUp,
  ).slice(2);

test("#203 each latest matching verdict independently confirms or contradicts its requirement", () => {
  assert.deepEqual(
    traffic([]).map((row) => row.status),
    ["unobserved", "unobserved", "unobserved"],
  );
  assert.deepEqual(
    traffic([dbCheck]).map((row) => row.status),
    ["unobserved", "achieved", "unobserved"],
  );
  const complete = traffic(allChecks, true);
  assert.deepEqual(
    complete.map((row) => row.status),
    ["achieved", "achieved", "achieved", "out-of-scope"],
  );
  assert.match(complete[1]?.reason ?? "", /no public route/);
  for (const [index, check] of allChecks.entries()) {
    const reverse = {
      ...check,
      reachability: check === dbCheck ? webCheck.reachability : dbCheck.reachability,
    };
    const failed = traffic([...allChecks, reverse]);
    assert.equal(failed[index]?.status, "unmet");
    assert.ok(failed[index]?.nextAction);
    assert.equal(traffic([reverse, ...allChecks])[index]?.status, "achieved");
    const unread = traffic([
      ...allChecks,
      { ...check, reachability: { status: "unread", reason: "denied" } },
    ])[index];
    assert.equal(unread?.status, "unobserved");
    assert.match(unread.reason, /denied/);
    assert.match(failed[index]?.reason ?? "", /実通信は未検証/);
  }
});

test("#203 ignores other ports, directions and source IDs, including after reassignment", () => {
  const unrelated: ReachabilityVerdict[] = [
    { ...webCheck, query: { ...webCheck.query, port: 80 } },
    ...[DATABASE_SERVER.id, "internet"].map((id) => ({
      ...internalCheck,
      query: { ...internalCheck.query, from: { kind: "ec2Instance" as const, id } },
    })),
    {
      ...internalCheck,
      query: {
        from: { kind: "ec2Instance", id: DATABASE_SERVER.id },
        to: WEB_SERVER.id,
        port: 5432,
      },
    },
  ];
  assert.ok(traffic(unrelated).every((row) => row.status === "unobserved"));
  assert.ok(
    traffic(allChecks, false, { webId: DATABASE_SERVER.id, databaseId: WEB_SERVER.id }).every(
      (row) => row.status === "unobserved",
    ),
  );
});
