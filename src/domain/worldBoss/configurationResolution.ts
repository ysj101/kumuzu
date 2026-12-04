import { z } from "zod";
import { elementIdSchema } from "../design.ts";
import {
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  TERMINAL_KIND_OF_PLAYER,
  type ConnectionOperation,
  type LocalComponentKind,
} from "./component.ts";
import type { WorldBossConfigurationSnapshot } from "./configurationSnapshot.ts";
import { playerIdSchema } from "./player.ts";

// nodeId は、問題のある端点（線が出るはずの部品、または実行できない線の始点）
export const configurationProblemSchema = z.object({
  kind: z.enum(["missingConnection", "ambiguousConnection", "notExecutableYet"]),
  nodeId: elementIdSchema,
  message: z.string().min(1),
});
export type ConfigurationProblem = z.infer<typeof configurationProblemSchema>;

// 受付に届いた攻撃を、確定結果を待って応答する構成
type SyncExecution = { mode: "sync"; receptionNodeId: string; tableNodeId: string };
export type ResolvedExecution = SyncExecution;

export type ConfigurationResolution =
  | { status: "resolved"; execution: ResolvedExecution }
  | { status: "unresolved"; problems: ConfigurationProblem[] };

type SnapshotNode = WorldBossConfigurationSnapshot["nodes"][number];
type SnapshotConnection = WorldBossConfigurationSnapshot["connections"][number];

const ASYNC_ROUTE = "キューと集計ワーカーを通す非同期の構成";
const DISPLAY_CHOICE = "端末への通知と読直しの選択";
const TABLE_KIND_NAME = `「${COMPONENT_KIND_LABEL.dynamoDbTable}」`;

const UNSUPPORTED_FEATURE: Record<Exclude<ConnectionOperation, "sendAttack">, string> = {
  storeAcceptedAttack: ASYNC_ROUTE,
  receiveStoredAttack: ASYNC_ROUTE,
  updateHpConditionally: ASYNC_ROUTE,
  notifyConfirmedState: DISPLAY_CHOICE,
  readConfirmedState: DISPLAY_CHOICE,
};

const nameOf = (node: SnapshotNode | undefined): string =>
  node === undefined
    ? "図に無い部品"
    : `「${node.label.trim() === "" ? COMPONENT_KIND_LABEL[node.kind] : node.label}」`;

const operationNameOf = (operation: ConnectionOperation): string =>
  `「${CONNECTION_OPERATION_LABEL[operation]}」`;

// 検証済みの構成には、ローカル処理部品が種別ごとに必ず 1 個ある
const localNodeOf = (
  snapshot: WorldBossConfigurationSnapshot,
  kind: LocalComponentKind,
): SnapshotNode => {
  const node = snapshot.nodes.find((candidate) => candidate.kind === kind);
  if (node === undefined) {
    throw new Error(`構成にローカル処理部品「${COMPONENT_KIND_LABEL[kind]}」がありません`);
  }
  return node;
};

const linesFrom = (
  snapshot: WorldBossConfigurationSnapshot,
  sourceNodeId: string,
  operation: ConnectionOperation,
): SnapshotConnection[] =>
  snapshot.connections.filter(
    (connection) => connection.sourceNodeId === sourceNodeId && connection.operation === operation,
  );

const terminalProblemsOf = (
  snapshot: WorldBossConfigurationSnapshot,
  reception: SnapshotNode,
): ConfigurationProblem[] =>
  playerIdSchema.options.flatMap((playerId): ConfigurationProblem[] => {
    const terminal = localNodeOf(snapshot, TERMINAL_KIND_OF_PLAYER[playerId]);
    return linesFrom(snapshot, terminal.id, "sendAttack").length > 0
      ? []
      : [
          {
            kind: "missingConnection",
            nodeId: terminal.id,
            message: `${nameOf(terminal)}から${nameOf(reception)}への${operationNameOf("sendAttack")}がありません`,
          },
        ];
  });

const notExecutableYetProblemsOf = (
  snapshot: WorldBossConfigurationSnapshot,
  reception: SnapshotNode,
): ConfigurationProblem[] =>
  snapshot.connections.flatMap((connection): ConfigurationProblem[] => {
    const { operation, sourceNodeId, targetNodeId } = connection;
    if (operation === "sendAttack") {
      return [];
    }
    if (operation === "updateHpConditionally" && sourceNodeId === reception.id) {
      return [];
    }
    const source = snapshot.nodes.find((node) => node.id === sourceNodeId);
    const target = snapshot.nodes.find((node) => node.id === targetNodeId);
    return [
      {
        kind: "notExecutableYet",
        nodeId: sourceNodeId,
        message: `${nameOf(source)}から${nameOf(target)}への${operationNameOf(operation)}は、この版ではまだ実行できません（${UNSUPPORTED_FEATURE[operation]}は未対応）`,
      },
    ];
  });

type TableResolution = { tableNodeId: string } | { problems: ConfigurationProblem[] };

const missingTableMessageOf = (
  snapshot: WorldBossConfigurationSnapshot,
  reception: SnapshotNode,
): string => {
  const missing = `${nameOf(reception)}から${TABLE_KIND_NAME}への${operationNameOf("updateHpConditionally")}がありません`;
  return snapshot.nodes.some((node) => node.kind === "dynamoDbTable")
    ? missing
    : `${missing}。パレットから${TABLE_KIND_NAME}を置いてつなぎます`;
};

const resolveSyncTable = (
  snapshot: WorldBossConfigurationSnapshot,
  reception: SnapshotNode,
): TableResolution => {
  const [line, ...otherLines] = linesFrom(snapshot, reception.id, "updateHpConditionally");
  if (line === undefined) {
    const message = missingTableMessageOf(snapshot, reception);
    return { problems: [{ kind: "missingConnection", nodeId: reception.id, message }] };
  }
  if (otherLines.length > 0) {
    const message = `${nameOf(reception)}から複数の${TABLE_KIND_NAME}へ${operationNameOf("updateHpConditionally")}が引かれています。確定状態を持つテーブルは 1 個にします`;
    return { problems: [{ kind: "ambiguousConnection", nodeId: reception.id, message }] };
  }
  return { tableNodeId: line.targetNodeId };
};

// 構成から実行先を解決する。実行できないときは、どの端点に問題があるかを返す
export const resolveConfiguration = (
  snapshot: WorldBossConfigurationSnapshot,
): ConfigurationResolution => {
  const reception = localNodeOf(snapshot, "reception");
  const routesToQueue = linesFrom(snapshot, reception.id, "storeAcceptedAttack").length > 0;
  const table = resolveSyncTable(snapshot, reception);
  const problems = [
    ...terminalProblemsOf(snapshot, reception),
    // キューへ送る構成に、同期構成の線が無いことは指摘しない
    ...("problems" in table && !routesToQueue ? table.problems : []),
    ...notExecutableYetProblemsOf(snapshot, reception),
  ];
  return problems.length > 0 || "problems" in table
    ? { status: "unresolved", problems }
    : {
        status: "resolved",
        execution: { mode: "sync", receptionNodeId: reception.id, tableNodeId: table.tableNodeId },
      };
};
