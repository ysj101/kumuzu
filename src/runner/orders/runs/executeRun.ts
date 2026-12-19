import type { Design, DesignNode } from "../../../domain/orders/design.ts";
import { snapshotDesign } from "../../../domain/orders/designSnapshot.ts";
import { inputOperationOf } from "../../../domain/orders/nodeOperations.ts";
import { resourceNameOf } from "../../../domain/orders/resourceName.ts";
import type { InputRecord, ReceiveRecord, RunRecord } from "../../../domain/orders/runRecord.ts";
import { describeError } from "../../describeError.ts";
import type { MessagingGateway } from "../../messagingGateway.ts";
import { applyDesign } from "../provisioning/applyDesign.ts";
import { observeMessage } from "./observeMessage.ts";
import type { RunHistory } from "./runHistory.ts";
import { unappliedReason } from "./unappliedReason.ts";

export type RunDependencies = { gateway: MessagingGateway; history: RunHistory };

type RecordBase = Pick<RunRecord, "id" | "at" | "target" | "configuration">;

const recordBase = (history: RunHistory, design: Design, node: DesignNode): RecordBase => ({
  ...history.nextRecordHeader(),
  target: {
    nodeId: node.id,
    kind: node.kind,
    label: node.label,
    resourceName: resourceNameOf(node),
  },
  configuration: snapshotDesign(design),
});

class UnappliedDesignError extends Error {}

// 実行の直前に必ず反映し、記録に付ける構成とエミュレーター上の配送経路を一致させる
const applyOrThrow = async (gateway: MessagingGateway, design: Design) => {
  const result = await applyDesign(gateway, design);
  const reason = unappliedReason(result);
  if (reason !== undefined) {
    throw new UnappliedDesignError(reason);
  }
  return result;
};

const sendInput = async (
  gateway: MessagingGateway,
  design: Design,
  node: DesignNode,
  payload: string,
): Promise<InputRecord["outcome"]> => {
  try {
    await applyOrThrow(gateway, design);
    const resourceName = resourceNameOf(node);
    const accepted =
      node.kind === "sqsQueue"
        ? await gateway.sendMessage((await gateway.ensureQueue(resourceName)).queueUrl, payload)
        : await gateway.publish((await gateway.ensureTopic(resourceName)).topicArn, payload);
    return { status: "accepted", messageId: accepted.messageId };
  } catch (error) {
    return { status: "failed", reason: describeError(error) };
  }
};

export const executeInput = async (
  { gateway, history }: RunDependencies,
  design: Design,
  node: DesignNode,
  payload: string,
): Promise<InputRecord> => {
  const record: InputRecord = {
    ...recordBase(history, design, node),
    kind: "input",
    operation: inputOperationOf(node.kind),
    payload,
    outcome: await sendInput(gateway, design, node, payload),
  };
  history.append(record);
  return record;
};

const receiveFrom = async (
  gateway: MessagingGateway,
  design: Design,
  node: DesignNode,
): Promise<ReceiveRecord["outcome"]> => {
  try {
    const { nodes } = await applyOrThrow(gateway, design);
    const subscriptions = new Map<string, string>();
    for (const line of design.connections) {
      if (line.targetNodeId !== node.id) continue;
      const source = nodes[line.sourceNodeId];
      if (source?.status === "available") subscriptions.set(source.resourceArn, line.id);
    }
    const { queueUrl } = await gateway.ensureQueue(resourceNameOf(node));
    const messages = (await gateway.receiveAndDelete(queueUrl)).map(observeMessage);
    for (const { deliveredBy } of messages) {
      if (deliveredBy) deliveredBy.connectionId = subscriptions.get(deliveredBy.topicArn);
    }
    return { status: "received", messages, effect: "removedFromQueue" };
  } catch (error) {
    return { status: "failed", reason: describeError(error) };
  }
};

export const executeReceive = async (
  { gateway, history }: RunDependencies,
  design: Design,
  node: DesignNode,
): Promise<ReceiveRecord> => {
  const record: ReceiveRecord = {
    ...recordBase(history, design, node),
    kind: "receive",
    outcome: await receiveFrom(gateway, design, node),
  };
  history.append(record);
  return record;
};
