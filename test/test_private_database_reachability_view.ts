import assert from "node:assert/strict";
import { test } from "node:test";
import { CHALLENGE_PORTS } from "../src/domain/privateDatabase/challenge.ts";
import {
  WITHOUT_CONNECTIONS,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import type {
  Reachability,
  ReachabilityStage,
  ReachabilityVerdict,
} from "../src/domain/privateDatabase/reachability.ts";
import { INTERNET_MARK_ID } from "../src/web/privateDatabase/placement.ts";
import { COMMON_PORTS } from "../src/web/privateDatabase/port.ts";
import {
  destinationChoicesOf,
  INITIAL_CHOICE,
  portChoicesOf,
  reachabilityQueryOf,
  resolvedChoiceOf,
  sourceChoicesOf,
} from "../src/web/privateDatabase/reachabilityQuery.ts";
import { shownVerdictOf } from "../src/web/privateDatabase/reachabilityView.ts";
import {
  connectionOf,
  DATABASE_SERVER,
  fromInstance,
  FROM_INTERNET,
  INTERNET,
  MAIN_VPC,
  PRIVATE_DATABASE_CONFIGURATION,
  PUBLIC_SUBNET,
  WEB_SERVER,
} from "./private_database_fixtures.ts";

const DRAWN_PORT = 8080;
const MISSING_PORT = 9999;
const MISSING_SERVER = "missing1";

const EMPTY: PrivateDatabaseConfiguration = { elements: [], ...WITHOUT_CONNECTIONS };

const WITH_ARROWS: PrivateDatabaseConfiguration = {
  ...PRIVATE_DATABASE_CONFIGURATION,
  internet: INTERNET,
  connections: [
    connectionOf("arrow001", FROM_INTERNET, WEB_SERVER.id, DRAWN_PORT),
    connectionOf("arrow002", fromInstance(WEB_SERVER.id), DATABASE_SERVER.id, DRAWN_PORT),
    connectionOf("arrow003", FROM_INTERNET, WEB_SERVER.id, CHALLENGE_PORTS.web),
  ],
};

const stage = (check: ReachabilityStage["check"], met: boolean): ReachabilityStage => ({
  check,
  met,
  detail: `${check} の根拠`,
});

const verdictOf = (reachability: Reachability, to = WEB_SERVER.id): ReachabilityVerdict => ({
  query: { from: FROM_INTERNET, to, port: CHALLENGE_PORTS.web },
  reachability,
});

test("届く判断は、組と「届く」と段ごとの見出し・根拠を示す", () => {
  const shown = shownVerdictOf(
    PRIVATE_DATABASE_CONFIGURATION,
    verdictOf({
      status: "reachable",
      stages: [stage("internetRoute", true), stage("publicIp", true), stage("ingress", true)],
    }),
  );

  assert.equal(shown.route, `インターネット → ${WEB_SERVER.label}:${CHALLENGE_PORTS.web}`);
  assert.equal(shown.status, "reachable");
  assert.equal(shown.statusLabel, "届く");
  assert.equal(shown.reason, null);
  assert.deepEqual(
    shown.stages.map(({ label, met, detail }) => [label, met, detail]),
    [
      ["インターネットへの経路", true, "internetRoute の根拠"],
      ["パブリック IP", true, "publicIp の根拠"],
      ["許可", true, "ingress の根拠"],
    ],
  );
});

test("届かない判断は、満たさなかった段も根拠と一緒に残す", () => {
  const shown = shownVerdictOf(
    PRIVATE_DATABASE_CONFIGURATION,
    verdictOf(
      { status: "unreachable", stages: [stage("sameVpc", true), stage("ingress", false)] },
      DATABASE_SERVER.id,
    ),
  );

  assert.equal(shown.statusLabel, "届かない");
  assert.deepEqual(
    shown.stages.map(({ label, met }) => [label, met]),
    [
      ["同じ VPC", true],
      ["許可", false],
    ],
  );
});

test("読めなかった判断は、段を持たずに理由だけを示す", () => {
  const shown = shownVerdictOf(
    PRIVATE_DATABASE_CONFIGURATION,
    verdictOf({ status: "unread", reason: "セキュリティグループを読めませんでした" }),
  );

  assert.equal(shown.statusLabel, "読めなかった");
  assert.equal(shown.reason, "セキュリティグループを読めませんでした");
  assert.deepEqual(shown.stages, []);
});

test("確かめたあとに構成から消えた送り元・送り先は、要素 ID のまま示す", () => {
  const shown = shownVerdictOf(EMPTY, {
    query: {
      from: fromInstance(WEB_SERVER.id),
      to: MISSING_SERVER,
      port: CHALLENGE_PORTS.database,
    },
    reachability: { status: "unreachable", stages: [] },
  });

  assert.equal(shown.route, `${WEB_SERVER.id} → ${MISSING_SERVER}:${CHALLENGE_PORTS.database}`);
  assert.deepEqual(shown.stages, []);
});

test("送り先の候補は構成の EC2 だけで、送り元にはインターネットが先に並ぶ", () => {
  assert.deepEqual(destinationChoicesOf(PRIVATE_DATABASE_CONFIGURATION), [
    { nodeId: WEB_SERVER.id, label: WEB_SERVER.label },
    { nodeId: DATABASE_SERVER.id, label: DATABASE_SERVER.label },
  ]);
  assert.deepEqual(
    sourceChoicesOf(PRIVATE_DATABASE_CONFIGURATION).map(({ nodeId }) => nodeId),
    [INTERNET_MARK_ID, WEB_SERVER.id, DATABASE_SERVER.id],
  );
  assert.deepEqual(destinationChoicesOf(EMPTY), []);
  assert.deepEqual(sourceChoicesOf(EMPTY), [{ nodeId: INTERNET_MARK_ID, label: "インターネット" }]);
});

test("ポートの候補は、よく使うポートに図の矢印のポートを重複なく足す", () => {
  assert.deepEqual(portChoicesOf(PRIVATE_DATABASE_CONFIGURATION), COMMON_PORTS);
  assert.deepEqual(portChoicesOf(WITH_ARROWS), [
    ...COMMON_PORTS,
    { port: DRAWN_PORT, label: `TCP ${DRAWN_PORT}` },
  ]);
});

test("選んだ組は、構成から消えた EC2 とポートの代わりに今ある候補へ落ちる", () => {
  const chosen = {
    fromNodeId: WEB_SERVER.id,
    to: DATABASE_SERVER.id,
    port: CHALLENGE_PORTS.database,
  };

  assert.deepEqual(resolvedChoiceOf(PRIVATE_DATABASE_CONFIGURATION, chosen), chosen);
  assert.deepEqual(
    resolvedChoiceOf(
      { elements: [MAIN_VPC, PUBLIC_SUBNET, WEB_SERVER], ...WITHOUT_CONNECTIONS },
      { fromNodeId: DATABASE_SERVER.id, to: DATABASE_SERVER.id, port: MISSING_PORT },
    ),
    { fromNodeId: INTERNET_MARK_ID, to: WEB_SERVER.id, port: INITIAL_CHOICE.port },
  );
});

test("送り先になる EC2 が無い構成では、確かめられる組が無い", () => {
  assert.equal(resolvedChoiceOf(EMPTY, INITIAL_CHOICE), null);
  assert.equal(
    resolvedChoiceOf(
      { elements: [MAIN_VPC, PUBLIC_SUBNET], ...WITHOUT_CONNECTIONS },
      INITIAL_CHOICE,
    ),
    null,
  );
});

test("組は、インターネットの印と EC2 を送り元の種類に分けて問い合わせる", () => {
  assert.deepEqual(
    reachabilityQueryOf({
      fromNodeId: INTERNET_MARK_ID,
      to: WEB_SERVER.id,
      port: CHALLENGE_PORTS.web,
    }),
    { from: { kind: "internet" }, to: WEB_SERVER.id, port: CHALLENGE_PORTS.web },
  );
  assert.deepEqual(
    reachabilityQueryOf({
      fromNodeId: WEB_SERVER.id,
      to: DATABASE_SERVER.id,
      port: CHALLENGE_PORTS.database,
    }),
    {
      from: { kind: "ec2Instance", id: WEB_SERVER.id },
      to: DATABASE_SERVER.id,
      port: CHALLENGE_PORTS.database,
    },
  );
});
