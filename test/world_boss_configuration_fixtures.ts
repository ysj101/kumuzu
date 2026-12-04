import assert from "node:assert/strict";
import type { AwsResourceKind } from "../src/domain/worldBoss/component.ts";
import type {
  ConfigurationConnection,
  WorldBossConfiguration,
} from "../src/domain/worldBoss/configuration.ts";
import { REFERENCE_ASYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import {
  addResource,
  connectComponents,
  disconnectComponents,
  LOCAL_COMPONENT_ID,
  type NewConnection,
} from "../src/domain/worldBoss/configurationEditing.ts";

export const AOI = LOCAL_COMPONENT_ID.aoiTerminal;
export const REN = LOCAL_COMPONENT_ID.renTerminal;
export const RECEPTION = LOCAL_COMPONENT_ID.reception;
export const WORKER = LOCAL_COMPONENT_ID.tallyWorker;
export const NOTIFIER = LOCAL_COMPONENT_ID.notifier;

export const withResource = (
  configuration: WorldBossConfiguration,
  id: string,
  kind: AwsResourceKind,
): WorldBossConfiguration => addResource(configuration, id, kind);

export const connected = (
  configuration: WorldBossConfiguration,
  id: string,
  added: NewConnection,
): WorldBossConfiguration => {
  const attempt = connectComponents(configuration, id, added);
  assert.ok(attempt.connected, attempt.connected ? "" : attempt.reason);
  return attempt.configuration;
};

export const connectionBetween = (
  configuration: WorldBossConfiguration,
  sourceNodeId: string,
  targetNodeId: string,
): ConfigurationConnection => {
  const connection = configuration.connections.find(
    (candidate) =>
      candidate.sourceNodeId === sourceNodeId && candidate.targetNodeId === targetNodeId,
  );
  assert.ok(connection, `${sourceNodeId} から ${targetNodeId} への接続がありません`);
  return connection;
};

export const withoutConnectionBetween = (
  configuration: WorldBossConfiguration,
  sourceNodeId: string,
  targetNodeId: string,
): WorldBossConfiguration =>
  disconnectComponents(
    configuration,
    connectionBetween(configuration, sourceNodeId, targetNodeId).id,
  );

const NOTIFICATION_LINES: [string, NewConnection][] = [
  ["line9001", { sourceNodeId: NOTIFIER, targetNodeId: AOI, operation: "notifyConfirmedState" }],
  ["line9002", { sourceNodeId: NOTIFIER, targetNodeId: REN, operation: "notifyConfirmedState" }],
];

// 通知配送から二人の端末への線と、publisherNodeId から通知配送への線を足す
export const withNotification = (
  configuration: WorldBossConfiguration,
  publisherNodeId: string,
): WorldBossConfiguration =>
  NOTIFICATION_LINES.reduce(
    (drawn, [id, line]) => connected(drawn, id, line),
    connected(configuration, "line9000", {
      sourceNodeId: publisherNodeId,
      targetNodeId: NOTIFIER,
      operation: "handOverConfirmedState",
    }),
  );

// 参照の非同期構成に、集計ワーカー → 通知配送 → 各端末の通知の線を足した構成
export const ASYNC_NOTIFIED_CONFIGURATION = withNotification(REFERENCE_ASYNC_CONFIGURATION, WORKER);
