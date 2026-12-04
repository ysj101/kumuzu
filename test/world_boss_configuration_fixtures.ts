import assert from "node:assert/strict";
import type { AwsResourceKind } from "../src/domain/worldBoss/component.ts";
import type {
  ConfigurationConnection,
  WorldBossConfiguration,
} from "../src/domain/worldBoss/configuration.ts";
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
