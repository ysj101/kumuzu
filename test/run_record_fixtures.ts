import { snapshotDesign } from "../src/domain/orders/designSnapshot.ts";
import type { InputRecord, ReceiveRecord, RunRecord } from "../src/domain/orders/runRecord.ts";
import type { DesignNode } from "../src/domain/orders/design.ts";
import { resourceNameOf } from "../src/domain/orders/resourceName.ts";
import { FAN_OUT_DESIGN } from "./design_fixtures.ts";

const baseOf = (
  id: string,
  node: DesignNode,
): Pick<RunRecord, "id" | "at" | "target" | "configuration"> => ({
  id,
  at: "2026-12-04T00:00:00.000Z",
  target: {
    nodeId: node.id,
    kind: node.kind,
    label: node.label,
    resourceName: resourceNameOf(node),
  },
  configuration: snapshotDesign(FAN_OUT_DESIGN),
});

export const acceptedInput = (id: string, node: DesignNode): InputRecord => ({
  ...baseOf(id, node),
  kind: "input",
  operation: node.kind === "sqsQueue" ? "sendMessage" : "publish",
  payload: '{"orderId":"A"}',
  outcome: { status: "accepted", messageId: `message-${id}` },
});

export const failedInput = (id: string, node: DesignNode): InputRecord => ({
  ...acceptedInput(id, node),
  outcome: { status: "failed", reason: "接続できません" },
});

export const completedReceive = (
  id: string,
  node: DesignNode,
  payloads: string[],
): ReceiveRecord => ({
  ...baseOf(id, node),
  kind: "receive",
  outcome: {
    status: "received",
    effect: "removedFromQueue",
    messages: payloads.map((payload, index) => ({
      messageId: `received-${id}-${index}`,
      payload,
      deliveredBy: null,
    })),
  },
});

export const failedReceive = (id: string, node: DesignNode): ReceiveRecord => ({
  ...baseOf(id, node),
  kind: "receive",
  outcome: { status: "failed", reason: "接続できません" },
});
