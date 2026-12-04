import type { WorldBossConfiguration } from "./configuration.ts";
import {
  INITIAL_CONFIGURATION,
  LOCAL_COMPONENT_ID,
  nextResourcePosition,
  NOTIFIER_POSITION_BELOW_RECEPTION,
} from "./configurationEditing.ts";
import type { ReferenceConfiguration } from "./experimentExpectation.ts";

export const REFERENCE_CONFIGURATION_LABEL: Record<ReferenceConfiguration, string> = {
  referenceSync: "参照の同期構成",
  referenceAsync: "参照の非同期構成",
  referenceNotified: "参照の通知構成",
};

const REFERENCE_TABLE_ID = "bosstable";

// 受付が確定結果を待って応答する構成。読み込んだあとは、参加者が自由に編集できる
export const REFERENCE_SYNC_CONFIGURATION: WorldBossConfiguration = {
  nodes: [
    ...INITIAL_CONFIGURATION.nodes,
    {
      id: REFERENCE_TABLE_ID,
      kind: "dynamoDbTable",
      label: "boss-state",
      position: nextResourcePosition(INITIAL_CONFIGURATION, "dynamoDbTable"),
    },
  ],
  connections: [
    {
      id: "syncaoisend",
      sourceNodeId: LOCAL_COMPONENT_ID.aoiTerminal,
      targetNodeId: LOCAL_COMPONENT_ID.reception,
      operation: "sendAttack",
    },
    {
      id: "syncrensend",
      sourceNodeId: LOCAL_COMPONENT_ID.renTerminal,
      targetNodeId: LOCAL_COMPONENT_ID.reception,
      operation: "sendAttack",
    },
    {
      id: "synchpupdate",
      sourceNodeId: LOCAL_COMPONENT_ID.reception,
      targetNodeId: REFERENCE_TABLE_ID,
      operation: "updateHpConditionally",
    },
  ],
};

const REFERENCE_QUEUE_ID = "attackqueue";

// 受付はキューへの登録で応答し、集計ワーカーがキューを読んで確定する構成
export const REFERENCE_ASYNC_CONFIGURATION: WorldBossConfiguration = {
  nodes: [
    ...REFERENCE_SYNC_CONFIGURATION.nodes,
    {
      id: REFERENCE_QUEUE_ID,
      kind: "sqsQueue",
      label: "attack-queue",
      position: nextResourcePosition(REFERENCE_SYNC_CONFIGURATION, "sqsQueue"),
    },
  ],
  connections: [
    {
      id: "asyncaoisend",
      sourceNodeId: LOCAL_COMPONENT_ID.aoiTerminal,
      targetNodeId: LOCAL_COMPONENT_ID.reception,
      operation: "sendAttack",
    },
    {
      id: "asyncrensend",
      sourceNodeId: LOCAL_COMPONENT_ID.renTerminal,
      targetNodeId: LOCAL_COMPONENT_ID.reception,
      operation: "sendAttack",
    },
    {
      id: "asyncstore",
      sourceNodeId: LOCAL_COMPONENT_ID.reception,
      targetNodeId: REFERENCE_QUEUE_ID,
      operation: "storeAcceptedAttack",
    },
    {
      id: "asyncreceive",
      sourceNodeId: REFERENCE_QUEUE_ID,
      targetNodeId: LOCAL_COMPONENT_ID.tallyWorker,
      operation: "receiveStoredAttack",
    },
    {
      id: "asynchpupdate",
      sourceNodeId: LOCAL_COMPONENT_ID.tallyWorker,
      targetNodeId: REFERENCE_TABLE_ID,
      operation: "updateHpConditionally",
    },
  ],
};

// 同期の構成に、受付 → 通知配送 → 各端末の通知の線を足した構成。端末の表示は、届いた通知だけで進む
export const REFERENCE_NOTIFIED_CONFIGURATION: WorldBossConfiguration = {
  nodes: REFERENCE_SYNC_CONFIGURATION.nodes.map((node) =>
    node.kind === "notifier" ? { ...node, position: NOTIFIER_POSITION_BELOW_RECEPTION } : node,
  ),
  connections: [
    {
      id: "notifyaoisend",
      sourceNodeId: LOCAL_COMPONENT_ID.aoiTerminal,
      targetNodeId: LOCAL_COMPONENT_ID.reception,
      operation: "sendAttack",
    },
    {
      id: "notifyrensend",
      sourceNodeId: LOCAL_COMPONENT_ID.renTerminal,
      targetNodeId: LOCAL_COMPONENT_ID.reception,
      operation: "sendAttack",
    },
    {
      id: "notifyhpupdate",
      sourceNodeId: LOCAL_COMPONENT_ID.reception,
      targetNodeId: REFERENCE_TABLE_ID,
      operation: "updateHpConditionally",
    },
    {
      id: "notifyhandover",
      sourceNodeId: LOCAL_COMPONENT_ID.reception,
      targetNodeId: LOCAL_COMPONENT_ID.notifier,
      operation: "handOverConfirmedState",
    },
    {
      id: "notifyaoinotify",
      sourceNodeId: LOCAL_COMPONENT_ID.notifier,
      targetNodeId: LOCAL_COMPONENT_ID.aoiTerminal,
      operation: "notifyConfirmedState",
    },
    {
      id: "notifyrennotify",
      sourceNodeId: LOCAL_COMPONENT_ID.notifier,
      targetNodeId: LOCAL_COMPONENT_ID.renTerminal,
      operation: "notifyConfirmedState",
    },
  ],
};

export const REFERENCE_CONFIGURATIONS: Record<ReferenceConfiguration, WorldBossConfiguration> = {
  referenceSync: REFERENCE_SYNC_CONFIGURATION,
  referenceAsync: REFERENCE_ASYNC_CONFIGURATION,
  referenceNotified: REFERENCE_NOTIFIED_CONFIGURATION,
};
