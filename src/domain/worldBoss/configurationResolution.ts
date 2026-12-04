import { z } from "zod";
import { elementIdSchema } from "../design.ts";
import {
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  TERMINAL_KIND_OF_PLAYER,
  type AwsResourceKind,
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
// 受付はキューへの登録で応答し、集計ワーカーがキューを読んで確定する構成
type AsyncExecution = {
  mode: "async";
  receptionNodeId: string;
  queueNodeId: string;
  workerNodeId: string;
  tableNodeId: string;
};
export type ResolvedExecution = SyncExecution | AsyncExecution;

export const EXECUTION_MODE_SUMMARY: Record<ResolvedExecution["mode"], string> = {
  sync: "同期の構成として実行できます（受付が確定結果を待って応答します）",
  async: "非同期の構成として実行できます（受付はキューへの登録で応答し、集計ワーカーが確定します）",
};

export type ConfigurationResolution =
  | { status: "resolved"; execution: ResolvedExecution }
  | { status: "unresolved"; problems: ConfigurationProblem[] };

type Snapshot = WorldBossConfigurationSnapshot;
type SnapshotNode = Snapshot["nodes"][number];
type SnapshotConnection = Snapshot["connections"][number];
type RouteResolution = { execution: ResolvedExecution } | { problems: ConfigurationProblem[] };

const DISPLAY_CHOICE = "端末への通知と読直しの選択";
const TABLE_KIND_NAME = `「${COMPONENT_KIND_LABEL.dynamoDbTable}」`;
const QUEUE_KIND_NAME = `「${COMPONENT_KIND_LABEL.sqsQueue}」`;

const nameOf = (node: SnapshotNode | undefined): string =>
  node === undefined
    ? "図に無い部品"
    : `「${node.label.trim() === "" ? COMPONENT_KIND_LABEL[node.kind] : node.label}」`;

const operationNameOf = (operation: ConnectionOperation): string =>
  `「${CONNECTION_OPERATION_LABEL[operation]}」`;

// 検証済みの構成には、ローカル処理部品が種別ごとに必ず 1 個ある
const localNodeOf = (snapshot: Snapshot, kind: LocalComponentKind): SnapshotNode => {
  const node = snapshot.nodes.find((candidate) => candidate.kind === kind);
  if (node === undefined) {
    throw new Error(`構成にローカル処理部品「${COMPONENT_KIND_LABEL[kind]}」がありません`);
  }
  return node;
};

const nodeOf = (snapshot: Snapshot, nodeId: string): SnapshotNode | undefined =>
  snapshot.nodes.find((node) => node.id === nodeId);

const linesFrom = (
  snapshot: Snapshot,
  sourceNodeId: string,
  operation: ConnectionOperation,
): SnapshotConnection[] =>
  snapshot.connections.filter(
    (connection) => connection.sourceNodeId === sourceNodeId && connection.operation === operation,
  );

const problemAt = (
  kind: ConfigurationProblem["kind"],
  nodeId: string,
  message: string,
): ConfigurationProblem => ({ kind, nodeId, message });

const terminalProblemsOf = (snapshot: Snapshot, reception: SnapshotNode): ConfigurationProblem[] =>
  playerIdSchema.options.flatMap((playerId): ConfigurationProblem[] => {
    const terminal = localNodeOf(snapshot, TERMINAL_KIND_OF_PLAYER[playerId]);
    const message = `${nameOf(terminal)}から${nameOf(reception)}への${operationNameOf("sendAttack")}がありません`;
    return linesFrom(snapshot, terminal.id, "sendAttack").length > 0
      ? []
      : [problemAt("missingConnection", terminal.id, message)];
  });

const isDisplayLine = ({ operation }: SnapshotConnection): boolean =>
  operation === "notifyConfirmedState" || operation === "readConfirmedState";

const notExecutableYetProblemsOf = (snapshot: Snapshot): ConfigurationProblem[] =>
  snapshot.connections.filter(isDisplayLine).map(({ operation, sourceNodeId, targetNodeId }) => {
    const line = `${nameOf(nodeOf(snapshot, sourceNodeId))}から${nameOf(nodeOf(snapshot, targetNodeId))}への${operationNameOf(operation)}`;
    const message = `${line}は、この版ではまだ実行できません（${DISPLAY_CHOICE}は未対応）`;
    return problemAt("notExecutableYet", sourceNodeId, message);
  });

const placementHintOf = (snapshot: Snapshot, kind: AwsResourceKind): string =>
  snapshot.nodes.some((node) => node.kind === kind)
    ? ""
    : `。パレットから「${COMPONENT_KIND_LABEL[kind]}」を置いてつなぎます`;

// HP を更新する部品（同期では受付、非同期では集計ワーカー）からテーブルへの線は、ちょうど 1 本
const tableLineProblemsOf = (snapshot: Snapshot, updater: SnapshotNode): ConfigurationProblem[] => {
  const updating = operationNameOf("updateHpConditionally");
  const lineCount = linesFrom(snapshot, updater.id, "updateHpConditionally").length;
  if (lineCount === 0) {
    const message = `${nameOf(updater)}から${TABLE_KIND_NAME}への${updating}がありません${placementHintOf(snapshot, "dynamoDbTable")}`;
    return [problemAt("missingConnection", updater.id, message)];
  }
  if (lineCount > 1) {
    const message = `${nameOf(updater)}から複数の${TABLE_KIND_NAME}へ${updating}が引かれています。確定状態を持つテーブルは 1 個にします`;
    return [problemAt("ambiguousConnection", updater.id, message)];
  }
  return [];
};

const resolveSyncRoute = (snapshot: Snapshot, reception: SnapshotNode): RouteResolution => {
  const problems = tableLineProblemsOf(snapshot, reception);
  const [line] = linesFrom(snapshot, reception.id, "updateHpConditionally");
  return problems.length > 0 || line === undefined
    ? { problems }
    : {
        execution: { mode: "sync", receptionNodeId: reception.id, tableNodeId: line.targetNodeId },
      };
};

type AsyncLines = {
  store: SnapshotConnection[];
  receive: SnapshotConnection[];
  update: SnapshotConnection[];
};

const asyncLinesOf = (
  snapshot: Snapshot,
  reception: SnapshotNode,
  worker: SnapshotNode,
): AsyncLines => ({
  store: linesFrom(snapshot, reception.id, "storeAcceptedAttack"),
  receive: snapshot.connections.filter(({ operation }) => operation === "receiveStoredAttack"),
  update: linesFrom(snapshot, worker.id, "updateHpConditionally"),
});

const storeLineProblemsOf = (
  snapshot: Snapshot,
  reception: SnapshotNode,
  { store }: AsyncLines,
): ConfigurationProblem[] => {
  const storing = operationNameOf("storeAcceptedAttack");
  if (store.length === 0) {
    const message = `${nameOf(reception)}から${QUEUE_KIND_NAME}への${storing}がありません${placementHintOf(snapshot, "sqsQueue")}`;
    return [problemAt("missingConnection", reception.id, message)];
  }
  if (store.length > 1) {
    const message = `${nameOf(reception)}から複数の${QUEUE_KIND_NAME}へ${storing}が引かれています。受理した攻撃を格納するキューは 1 個にします`;
    return [problemAt("ambiguousConnection", reception.id, message)];
  }
  return [];
};

// 受付の格納先が 1 個に決まっているときだけ、そのキュー
const storeQueueOf = (snapshot: Snapshot, { store }: AsyncLines): SnapshotNode | undefined => {
  const [line, ...otherLines] = store;
  return line === undefined || otherLines.length > 0
    ? undefined
    : nodeOf(snapshot, line.targetNodeId);
};

const receiveLineProblemsOf = (
  snapshot: Snapshot,
  worker: SnapshotNode,
  lines: AsyncLines,
): ConfigurationProblem[] => {
  const receiving = operationNameOf("receiveStoredAttack");
  const storeQueue = storeQueueOf(snapshot, lines);
  const [line, ...otherLines] = lines.receive;
  if (line === undefined) {
    const message = `${storeQueue === undefined ? QUEUE_KIND_NAME : nameOf(storeQueue)}から${nameOf(worker)}への${receiving}がありません`;
    return [problemAt("missingConnection", storeQueue?.id ?? worker.id, message)];
  }
  if (otherLines.length > 0) {
    const message = `複数の${QUEUE_KIND_NAME}から${nameOf(worker)}へ${receiving}が引かれています。${nameOf(worker)}が読むキューは 1 個にします`;
    return [problemAt("ambiguousConnection", worker.id, message)];
  }
  if (storeQueue === undefined || storeQueue.id === line.sourceNodeId) {
    return [];
  }
  const readQueue = nameOf(nodeOf(snapshot, line.sourceNodeId));
  const message = `${nameOf(storeQueue)}から${nameOf(worker)}への${receiving}がありません（${nameOf(worker)}は${readQueue}から受信しています）。受付が格納するキューと、${nameOf(worker)}が読むキューを同じにします`;
  return [problemAt("missingConnection", storeQueue.id, message)];
};

const resolveAsyncRoute = (
  snapshot: Snapshot,
  reception: SnapshotNode,
  worker: SnapshotNode,
): RouteResolution => {
  const lines = asyncLinesOf(snapshot, reception, worker);
  const problems = [
    ...storeLineProblemsOf(snapshot, reception, lines),
    ...receiveLineProblemsOf(snapshot, worker, lines),
    ...tableLineProblemsOf(snapshot, worker),
  ];
  const [storeLine] = lines.store;
  const [updateLine] = lines.update;
  if (problems.length > 0 || storeLine === undefined || updateLine === undefined) {
    return { problems };
  }
  return {
    execution: {
      mode: "async",
      receptionNodeId: reception.id,
      queueNodeId: storeLine.targetNodeId,
      workerNodeId: worker.id,
      tableNodeId: updateLine.targetNodeId,
    },
  };
};

const mixedRouteProblemOf = (reception: SnapshotNode): ConfigurationProblem =>
  problemAt(
    "ambiguousConnection",
    reception.id,
    `${nameOf(reception)}が直接${TABLE_KIND_NAME}を更新する同期の線と、キューと集計ワーカーを通す非同期の線の両方があります。攻撃に何をもって応答するかが決まらないので、どちらかの線を外します`,
  );

// 非同期の線が 1 本でもあれば、非同期の構成を作ろうとしていると読む
const resolveRoute = (snapshot: Snapshot, reception: SnapshotNode): RouteResolution => {
  const worker = localNodeOf(snapshot, "tallyWorker");
  const { store, receive, update } = asyncLinesOf(snapshot, reception, worker);
  const hasAsyncLine = store.length + receive.length + update.length > 0;
  const hasSyncLine = linesFrom(snapshot, reception.id, "updateHpConditionally").length > 0;
  if (hasAsyncLine && hasSyncLine) {
    return { problems: [mixedRouteProblemOf(reception)] };
  }
  return hasAsyncLine
    ? resolveAsyncRoute(snapshot, reception, worker)
    : resolveSyncRoute(snapshot, reception);
};

// 構成から実行先を解決する。実行できないときは、どの端点に問題があるかを返す
export const resolveConfiguration = (snapshot: Snapshot): ConfigurationResolution => {
  const reception = localNodeOf(snapshot, "reception");
  const route = resolveRoute(snapshot, reception);
  const problems = [
    ...terminalProblemsOf(snapshot, reception),
    ...("problems" in route ? route.problems : []),
    ...notExecutableYetProblemsOf(snapshot),
  ];
  return "problems" in route || problems.length > 0
    ? { status: "unresolved", problems }
    : { status: "resolved", execution: route.execution };
};
