import {
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  type ComponentKind,
  type ConnectionOperation,
} from "./component.ts";

type OperationRule = {
  operation: ConnectionOperation;
  sourceKinds: ComponentKind[];
  targetKinds: ComponentKind[];
};

const TERMINAL_KINDS: ComponentKind[] = ["aoiTerminal", "renTerminal"];

// 線の向きは「操作を始める側 → 操作を受ける側」
const OPERATION_RULES: OperationRule[] = [
  { operation: "sendAttack", sourceKinds: TERMINAL_KINDS, targetKinds: ["reception"] },
  { operation: "storeAcceptedAttack", sourceKinds: ["reception"], targetKinds: ["sqsQueue"] },
  { operation: "receiveStoredAttack", sourceKinds: ["sqsQueue"], targetKinds: ["tallyWorker"] },
  {
    operation: "updateHpConditionally",
    sourceKinds: ["reception", "tallyWorker"],
    targetKinds: ["dynamoDbTable"],
  },
  // 確定を知るのは HP を更新した部品。通知配送は、その部品から渡された更新を端末へ届ける
  {
    operation: "handOverConfirmedState",
    sourceKinds: ["reception", "tallyWorker"],
    targetKinds: ["notifier"],
  },
  { operation: "notifyConfirmedState", sourceKinds: ["notifier"], targetKinds: TERMINAL_KINDS },
  { operation: "readConfirmedState", sourceKinds: TERMINAL_KINDS, targetKinds: ["dynamoDbTable"] },
];

export const operationsBetween = (
  sourceKind: ComponentKind,
  targetKind: ComponentKind,
): ConnectionOperation[] =>
  OPERATION_RULES.filter(
    (rule) => rule.sourceKinds.includes(sourceKind) && rule.targetKinds.includes(targetKind),
  ).map((rule) => rule.operation);

const quoted = (text: string): string => `「${text}」`;

const drawableFrom = (sourceKind: ComponentKind): string[] =>
  OPERATION_RULES.filter((rule) => rule.sourceKinds.includes(sourceKind)).flatMap((rule) =>
    rule.targetKinds.map(
      (targetKind) =>
        `${quoted(COMPONENT_KIND_LABEL[targetKind])}への${quoted(CONNECTION_OPERATION_LABEL[rule.operation])}`,
    ),
  );

// 引ける操作が無い種別の組に対して、引けない理由を返す
export const refusalBetween = (sourceKind: ComponentKind, targetKind: ComponentKind): string => {
  const source = quoted(COMPONENT_KIND_LABEL[sourceKind]);
  const target = quoted(COMPONENT_KIND_LABEL[targetKind]);
  const [reversed] = operationsBetween(targetKind, sourceKind);
  if (reversed !== undefined) {
    return `向きが逆です。${target}から${source}へ${quoted(CONNECTION_OPERATION_LABEL[reversed])}を引けます`;
  }
  const drawable = drawableFrom(sourceKind);
  return drawable.length === 0
    ? `${source}は操作を受ける側で、自分からは操作を始めません`
    : `${source}から${target}へ引ける操作はありません。${source}から引けるのは、${drawable.join("、")}です`;
};

export type ConnectionJudgement =
  { allowed: true; operations: ConnectionOperation[] } | { allowed: false; reason: string };

type KindedNode = { id: string; kind: ComponentKind };

export const judgeConfigurationConnection = (
  nodes: KindedNode[],
  sourceNodeId: string,
  targetNodeId: string,
): ConnectionJudgement => {
  const source = nodes.find((node) => node.id === sourceNodeId);
  const target = nodes.find((node) => node.id === targetNodeId);
  if (source === undefined || target === undefined) {
    return { allowed: false, reason: "始点または終点が図にありません" };
  }
  if (source.id === target.id) {
    return { allowed: false, reason: "同じ要素どうしは接続できません" };
  }
  const operations = operationsBetween(source.kind, target.kind);
  return operations.length === 0
    ? { allowed: false, reason: refusalBetween(source.kind, target.kind) }
    : { allowed: true, operations };
};
