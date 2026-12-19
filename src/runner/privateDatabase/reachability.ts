import { INTERNET_SOURCE, type Ingress } from "../../domain/privateDatabase/ingress.ts";
import type {
  Reachability,
  ReachabilityQuery,
  ReachabilityStage,
} from "../../domain/privateDatabase/reachability.ts";
import type {
  LocatedServer,
  SecurityGroupReading,
  ServerReadBack,
} from "../../domain/privateDatabase/readBack.ts";
import { hasIngress, INTERNET_CIDR_BLOCK } from "./ingress.ts";

const ASSOCIATION_LABEL: Record<LocatedServer["routeTable"]["association"], string> = {
  subnet: "サブネットに関連付け",
  main: "VPC のメイン",
};

const stage = (
  check: ReachabilityStage["check"],
  met: boolean,
  detail: string,
): ReachabilityStage => ({ check, met, detail });

const unread = (reason: string): Reachability => ({ status: "unread", reason });

// インターネットからは、送り先のサブネットが使う経路表にゲートウェイへの active な経路が要る
const internetRouteStage = ({ routeTable, internetRoute }: LocatedServer): ReachabilityStage => {
  const table = `経路表 ${routeTable.resourceId}（${ASSOCIATION_LABEL[routeTable.association]}）`;
  if (internetRoute.state === "absent") {
    return stage("internetRoute", false, `${table} に ${INTERNET_CIDR_BLOCK} の経路がありません`);
  }
  const route = `${INTERNET_CIDR_BLOCK} → ${internetRoute.internetGatewayResourceId}`;
  return internetRoute.state === "active"
    ? stage("internetRoute", true, `${table} に ${route} の active な経路があります`)
    : stage("internetRoute", false, `${table} の ${route} は blackhole です`);
};

// AWS では、パブリック IP の無いインスタンスはインターネットゲートウェイから受け取れない
const publicIpStage = ({ instanceResourceId, publicIp }: LocatedServer): ReachabilityStage =>
  stage(
    "publicIp",
    publicIp,
    `EC2 インスタンス ${instanceResourceId} にパブリック IP が${publicIp ? "あります" : "ありません"}`,
  );

// kumuzu は VPC 間の接続を作らないので、別の VPC へは届かない。同じ VPC の中は local の経路で届く
const sameVpcStage = (source: LocatedServer, destination: LocatedServer): ReachabilityStage => {
  const sourceVpc = source.subnet.vpcResourceId;
  const destinationVpc = destination.subnet.vpcResourceId;
  return sourceVpc === destinationVpc
    ? stage(
        "sameVpc",
        true,
        `送り元も送り先も VPC ${destinationVpc} にあり、local の経路で届きます`,
      )
    : stage(
        "sameVpc",
        false,
        `送り元は VPC ${sourceVpc}、送り先は VPC ${destinationVpc} にあります`,
      );
};

// 0.0.0.0/0 からの許可は送り元のアドレスも含むので、サーバーからの通信も受け入れる
const ingressStage = (
  group: SecurityGroupReading,
  port: number,
  sourceGroupResourceId: string | null,
): ReachabilityStage => {
  const fromGroup: Ingress | null =
    sourceGroupResourceId === null
      ? null
      : { source: { kind: "securityGroup", resourceId: sourceGroupResourceId }, port };
  const allowed = [
    ...(hasIngress(group.ingress, fromGroup) ? [`グループ ${sourceGroupResourceId}`] : []),
    ...(hasIngress(group.ingress, { source: INTERNET_SOURCE, port }) ? [INTERNET_CIDR_BLOCK] : []),
  ];
  const wanted =
    sourceGroupResourceId === null
      ? INTERNET_CIDR_BLOCK
      : `グループ ${sourceGroupResourceId} か ${INTERNET_CIDR_BLOCK}`;
  return stage(
    "ingress",
    allowed.length > 0,
    allowed.length > 0
      ? `グループ ${group.resourceId} が ${allowed.join(" と ")} から TCP ${port} を許可しています`
      : `グループ ${group.resourceId} に、${wanted} から TCP ${port} を許可する規則がありません`,
  );
};

const judged = (stages: ReachabilityStage[]): Reachability =>
  stages.every(({ met }) => met)
    ? { status: "reachable", stages }
    : { status: "unreachable", stages };

// 読み戻した設定だけで、送り元から送り先のポートへ届くかを判断する。ネットワーク ACL と送信の許可は、
// kumuzu が作らないので既定（すべて許可）とする。読めなかった設定があれば、推測で埋めずに unread を返す
export const reachabilityOf = (
  { from, to, port }: ReachabilityQuery,
  servers: Record<string, ServerReadBack>,
): Reachability => {
  const destination = servers[to];
  if (destination === undefined)
    return unread(`送り先 ${to} は構成の EC2 インスタンスにありません`);
  if (destination.status === "unread") {
    return unread(`送り先 ${to} を読めませんでした: ${destination.reason}`);
  }
  const group = destination.securityGroup;
  if (group === null) return unread(`送り先 ${to} のセキュリティグループを読めませんでした`);
  if (from.kind === "internet") {
    return judged([
      internetRouteStage(destination),
      publicIpStage(destination),
      ingressStage(group, port, null),
    ]);
  }
  const source = servers[from.id];
  if (source === undefined)
    return unread(`送り元 ${from.id} は構成の EC2 インスタンスにありません`);
  if (source.status === "unread") {
    return unread(`送り元 ${from.id} を読めませんでした: ${source.reason}`);
  }
  if (source.securityGroup === null) {
    return unread(`送り元 ${from.id} のセキュリティグループを読めませんでした`);
  }
  return judged([
    sameVpcStage(source, destination),
    ingressStage(group, port, source.securityGroup.resourceId),
  ]);
};
