import {
  SERVICE_KIND_LABEL,
  type Design,
  type DesignNode,
  type DesignConnection,
} from "./design.ts";
import { addNode, connectNodes } from "./designEditing.ts";
import { firstFreeLabel } from "../defaultLabel.ts";

// EC2 と RDS は入門の画面内で動かし、エミュレーターには SNS と SQS の部分だけを渡す。
export const labels = { ec2: "EC2", rds: "RDS", ...SERVICE_KIND_LABEL };
export type DiagramKind = keyof typeof labels;
export type DiagramNode = Omit<DesignNode, "kind"> & { kind: DiagramKind };
export type Diagram = { nodes: DiagramNode[]; connections: DesignConnection[] };
export type Lesson = 0 | 1 | 2 | 3;

export function messaging(diagram: Diagram): Design {
  const nodes = diagram.nodes.filter(
    (n): n is DesignNode => n.kind === "snsTopic" || n.kind === "sqsQueue",
  );
  const ids = new Set(nodes.map((n) => n.id));
  return {
    nodes,
    connections: diagram.connections.filter(
      (c) => ids.has(c.sourceNodeId) && ids.has(c.targetNodeId),
    ),
  };
}

export function placeService(
  diagram: Diagram,
  id: string,
  kind: DiagramKind,
  point: DesignNode["position"] | undefined,
  lesson: Lesson,
): Diagram {
  if (!lesson && (kind === "sqsQueue" || kind === "snsTopic"))
    return addNode(messaging(diagram), id, kind, point);
  const x = { ec2: 24, rds: 380, snsTopic: 24, sqsQueue: 480 }[kind];
  let y = kind === "ec2" || kind === "rds" ? 32 : 340;
  while (
    diagram.nodes.some((n) => Math.abs(n.position.x - x) < 244 && Math.abs(n.position.y - y) < 205)
  )
    y += 230;
  const stem = { ec2: "web", rds: "db", snsTopic: "topic", sqsQueue: "queue" }[kind];
  const label = firstFreeLabel(
    stem,
    diagram.nodes.map((n) => n.label),
  );
  return {
    ...diagram,
    nodes: [...diagram.nodes, { id, kind, label, position: point ?? { x, y } }],
  };
}

export function connectServices(
  diagram: Diagram,
  id: string,
  sourceNodeId: string,
  targetNodeId: string,
): { connected: true; design: Diagram } | { connected: false; reason: string } {
  const source = diagram.nodes.find((n) => n.id === sourceNodeId);
  const target = diagram.nodes.find((n) => n.id === targetNodeId);
  if (!source || !target)
    return { connected: false, reason: "接続するカードを選び直してください。" };
  if (source.kind === "rds")
    return {
      connected: false,
      reason: "注文DBは注文を保存します。Webサーバーから保存先へつないでください。",
    };
  if (target.kind === "ec2")
    return { connected: false, reason: "Webサーバーには「注文する」からつないでください。" };
  if (source.kind !== "ec2") {
    if (target.kind === "rds")
      return { connected: false, reason: "注文DBにはWebサーバーからつないでください。" };
    const result = connectNodes(messaging(diagram), id, sourceNodeId, targetNodeId);
    if (!result.connected) return result;
  } else {
    const storage = target.kind === "rds";
    if (
      diagram.connections.some(
        (c) =>
          c.sourceNodeId === sourceNodeId &&
          (diagram.nodes.find((n) => n.id === c.targetNodeId)?.kind === "rds") === storage,
      )
    ) {
      return {
        connected: false,
        reason: storage
          ? "保存先を変えるには、今の注文DBへの接続を外してください。"
          : "配送依頼の送信先を変えるには、今の送信先への接続を外してください。",
      };
    }
  }
  return {
    connected: true,
    design: {
      ...diagram,
      connections: [...diagram.connections, { id, sourceNodeId, targetNodeId }],
    },
  };
}

export function orderRoute(diagram: Diagram, requestId: string | null) {
  const server = diagram.nodes.find((n) => n.id === requestId && n.kind === "ec2");
  const outgoing = diagram.connections.filter((c) => c.sourceNodeId === server?.id);
  const destinations = diagram.nodes.filter((n) => outgoing.some((c) => c.targetNodeId === n.id));
  const database = destinations.find((n) => n.kind === "rds");
  const recipient = destinations.find((n) => n.kind === "sqsQueue" || n.kind === "snsTopic");
  return { server, database, recipient };
}
