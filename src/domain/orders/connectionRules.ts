import { findNode, type Design, type DesignNode, type ServiceKind } from "./design.ts";

export type ConnectionJudgement =
  { allowed: true; meaning: string } | { allowed: false; reason: string };

const displayName = (node: DesignNode): string =>
  node.label.trim() === "" ? "名前なし" : node.label;

const REFUSAL_BY_KINDS: Record<ServiceKind, Partial<Record<ServiceKind, string>>> = {
  sqsQueue: {
    sqsQueue:
      "SQS キューは受信されるまでメッセージを保持するだけで、別のキューへ自分から送りません。複数のキューへ配るには、SNS トピックを置いて各キューで購読します",
    snsTopic:
      "SQS キューからトピックへ自動で転送する仕組みはありません。キューを読んで発行する処理が別に必要で、この版では対象外です",
  },
  snsTopic: {
    snsTopic: "SNS トピックは別のトピックを購読できません。購読先には SQS キューを選びます",
  },
};

const judgeKinds = (source: DesignNode, target: DesignNode): ConnectionJudgement => {
  const refusal = REFUSAL_BY_KINDS[source.kind][target.kind];
  if (refusal !== undefined) {
    return { allowed: false, reason: refusal };
  }
  return {
    allowed: true,
    meaning: `「${displayName(source)}」で発行されたメッセージを、「${displayName(target)}」で購読する`,
  };
};

export const judgeConnection = (
  design: Design,
  sourceNodeId: string,
  targetNodeId: string,
): ConnectionJudgement => {
  const source = findNode(design, sourceNodeId);
  const target = findNode(design, targetNodeId);
  if (source === undefined || target === undefined) {
    return { allowed: false, reason: "始点または終点が図にありません" };
  }
  if (source.id === target.id) {
    return { allowed: false, reason: "同じ要素どうしは接続できません" };
  }
  return judgeKinds(source, target);
};

export const isAlreadyConnected = (
  design: Design,
  sourceNodeId: string,
  targetNodeId: string,
): boolean =>
  design.connections.some(
    (connection) =>
      connection.sourceNodeId === sourceNodeId && connection.targetNodeId === targetNodeId,
  );
