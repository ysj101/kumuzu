import type { Design, DesignNode, ServiceKind } from "../src/domain/orders/design.ts";

export const nodeOf = (id: string, kind: ServiceKind, label: string): DesignNode => ({
  id,
  kind,
  label,
  position: { x: 0, y: 0 },
});

export const ORDERS_TOPIC = nodeOf("topic001", "snsTopic", "orders");
export const SHIPPING_QUEUE = nodeOf("queue001", "sqsQueue", "shipping");
export const AUDIT_QUEUE = nodeOf("queue002", "sqsQueue", "audit");

export const FAN_OUT_DESIGN: Design = {
  nodes: [ORDERS_TOPIC, SHIPPING_QUEUE, AUDIT_QUEUE],
  connections: [
    { id: "conn0001", sourceNodeId: ORDERS_TOPIC.id, targetNodeId: SHIPPING_QUEUE.id },
    { id: "conn0002", sourceNodeId: ORDERS_TOPIC.id, targetNodeId: AUDIT_QUEUE.id },
  ],
};
