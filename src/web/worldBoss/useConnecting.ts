import { useState } from "react";
import type { ConnectionOperation } from "../../domain/worldBoss/component.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import { judgeConfigurationConnection } from "../../domain/worldBoss/configurationConnectionRules.ts";
import { connectComponents } from "../../domain/worldBoss/configurationEditing.ts";
import { newElementId } from "../design/newElementId.ts";
import { useCancelOnEscape } from "../design/useCancelOnEscape.ts";

// 同じ端点の組に引ける操作が複数あるとき、どれを引くかを選んでもらう
export type OperationChoice = {
  sourceNodeId: string;
  targetNodeId: string;
  operations: ConnectionOperation[];
};

export type Connecting = {
  sourceNodeId: string | null;
  choice: OperationChoice | null;
  refusal: string | null;
  begin: (sourceNodeId: string) => void;
  connectTo: (targetNodeId: string, source?: string) => void;
  choose: (operation: ConnectionOperation) => void;
  cancel: () => void;
  dismissRefusal: () => void;
};

export const useConnecting = (
  configuration: WorldBossConfiguration,
  onChange: (configuration: WorldBossConfiguration) => void,
): Connecting => {
  const [sourceNodeId, setSourceNodeId] = useState<string | null>(null);
  const [choice, setChoice] = useState<OperationChoice | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const cancel = () => {
    setSourceNodeId(null);
    setChoice(null);
  };
  useCancelOnEscape(sourceNodeId !== null || choice !== null, cancel);

  const connect = (source: string, target: string, operation: ConnectionOperation) => {
    const attempt = connectComponents(configuration, newElementId(), {
      sourceNodeId: source,
      targetNodeId: target,
      operation,
    });
    setRefusal(attempt.connected ? null : attempt.reason);
    if (attempt.connected) {
      onChange(attempt.configuration);
    }
  };

  const connectTo = (targetNodeId: string, source = sourceNodeId) => {
    setChoice(null);
    setRefusal(null);
    if (source === null) {
      return;
    }
    const judgement = judgeConfigurationConnection(configuration.nodes, source, targetNodeId);
    setSourceNodeId(null);
    if (!judgement.allowed) {
      setRefusal(judgement.reason);
      return;
    }
    const [onlyOperation, ...otherOperations] = judgement.operations;
    if (onlyOperation !== undefined && otherOperations.length === 0) {
      connect(source, targetNodeId, onlyOperation);
      return;
    }
    setChoice({ sourceNodeId: source, targetNodeId, operations: judgement.operations });
  };

  return {
    sourceNodeId,
    choice,
    refusal,
    begin: (nodeId) => {
      setRefusal(null);
      setChoice(null);
      setSourceNodeId(nodeId);
    },
    connectTo,
    choose: (operation) => {
      if (choice !== null) {
        connect(choice.sourceNodeId, choice.targetNodeId, operation);
      }
      setChoice(null);
    },
    cancel,
    dismissRefusal: () => setRefusal(null),
  };
};
