import { CHALLENGE_PORTS } from "./challenge.ts";
import type { ReachabilityQuery, ReachabilityVerdict } from "./reachability.ts";
import type { Assessment } from "../assessment.ts";
import type { PrivateDatabaseConfiguration } from "./configuration.ts";
import type { PrivateDatabaseReadBack, ServerReadBack } from "./readBack.ts";
import { databaseRoleProblem, type DatabaseRoles } from "./roles.ts";

// 接続の有無にかかわらず、課題で確認する3組を同じ読み戻しで判定する。
export function databaseQueries({ webId, databaseId }: DatabaseRoles): ReachabilityQuery[] {
  if (!webId || !databaseId || webId === databaseId) return [];
  return [
    { from: { kind: "internet" }, to: webId, port: CHALLENGE_PORTS.web },
    { from: { kind: "internet" }, to: databaseId, port: CHALLENGE_PORTS.database },
    { from: { kind: "ec2Instance", id: webId }, to: databaseId, port: CHALLENGE_PORTS.database },
  ];
}

export type DatabaseObservation =
  | { status: "observed"; result: PrivateDatabaseReadBack; verdicts: ReachabilityVerdict[] }
  | { status: "unobserved"; reason: string };

const serverOf = (
  result: PrivateDatabaseReadBack,
  id: string | null,
): ServerReadBack | undefined =>
  id !== null && Object.hasOwn(result.servers, id) ? result.servers[id] : undefined;

export const observationProblem = (
  configuration: PrivateDatabaseConfiguration,
  roles: DatabaseRoles,
  result: PrivateDatabaseReadBack,
): string | null => {
  if (result.applied.steps.some(({ outcome }) => outcome !== "done"))
    return "反映の手順が完了していません";
  for (const element of configuration.elements) {
    const applied = Object.hasOwn(result.applied.elements, element.id)
      ? result.applied.elements[element.id]
      : undefined;
    if (applied?.status !== "available")
      return "現在の構成の反映が失敗したか、結果が不足しています";
  }
  for (const id of [roles.webId, roles.databaseId]) {
    const server = serverOf(result, id);
    if (server === undefined) return "読み戻しに指定した EC2 がありません";
    if (server.status === "unread") return `読み戻せませんでした：${server.reason}`;
    const instance = configuration.elements.find((element) => element.id === id);
    if (instance?.kind !== "ec2Instance") return "指定した EC2 がありません";
    const subnet = configuration.elements.find((element) => element.id === instance.subnetId);
    if (
      subnet?.kind !== "subnet" ||
      !configuration.elements.some(
        (element) => element.kind === "vpc" && element.id === subnet.vpcId,
      )
    )
      return "指定した EC2 の所属先がありません";
    if (server.subnet.elementId !== instance.subnetId)
      return "読み戻した所属が現在の構成と一致しません";
    const applied = result.applied.elements[instance.id];
    if (applied?.status !== "available" || applied.resourceId !== server.instanceResourceId)
      return "読み戻した EC2 が反映結果と一致しません";
  }
  const web = serverOf(result, roles.webId);
  const database = serverOf(result, roles.databaseId);
  if (
    web?.status === "located" &&
    database?.status === "located" &&
    web.instanceResourceId === database.instanceResourceId
  )
    return "Web と DB が同じ EC2 リソースを指しています";
  return null;
};

export const assessPrivateDatabase = (
  configuration: PrivateDatabaseConfiguration,
  roles: DatabaseRoles,
  observation: DatabaseObservation,
  followUp = false,
): Assessment[] => {
  const roleProblem = databaseRoleProblem(configuration, roles);
  const problem =
    roleProblem ??
    (observation.status === "unobserved"
      ? observation.reason
      : observationProblem(configuration, roles, observation.result));
  const routeRequirements = [
    {
      id: "database-web-route",
      title: "Web の有効な公開経路（経路のみ）",
      role: roles.webId,
      expected: true,
    },
    {
      id: "database-private-route",
      title: "DB に有効な公開経路がない（経路のみ）",
      role: roles.databaseId,
      expected: false,
    },
  ];
  const routes: Assessment[] = routeRequirements.map(({ id, title, role, expected }) => {
    if (problem !== null || observation.status !== "observed")
      return {
        id,
        title,
        status: "unobserved",
        reason: problem ?? "現在の構成は未確認です",
        nextAction:
          roleProblem === null
            ? "現在の構成で「調べる」を実行してください"
            : "Web と DB の接続と判定対象を確認してください",
      };
    const server = serverOf(observation.result, role);
    if (server?.status !== "located")
      return { id, title, status: "unobserved", reason: "所属と経路が未確認です" };
    const route = server.internetRoute;
    const active = route.state === "active";
    return {
      id,
      title,
      status: active === expected ? "achieved" : "unmet",
      reason:
        `EC2 ${role} / ${server.instanceResourceId}\nサブネット ${server.subnet.elementId}\n経路表 ${server.routeTable.resourceId}（${server.routeTable.association}）\n` +
        (route.state === "absent"
          ? "0.0.0.0/0 の経路なし"
          : `0.0.0.0/0 → ${route.internetGatewayResourceId} は ${route.state}`) +
        (active === expected
          ? "。\n経路の条件を満たしています。\n実通信は未検証です。"
          : expected
            ? "。\nWeb の有効な公開経路が不足しています。"
            : "。\nDB に有効な公開経路があります。"),
      ...(active === expected
        ? {}
        : {
            nextAction: expected
              ? "Web の所属と有効な既定経路を確認し、調べ直してください"
              : "DB の公開経路を取り除き、調べ直してください",
          }),
    };
  });
  const { web, database } = CHALLENGE_PORTS;
  const requirements = [
    {
      id: "database-internet-web",
      title: `インターネット → Web:${web} に届く`,
      internet: true,
      to: roles.webId,
      port: web,
      expected: true,
    },
    {
      id: "database-internet-db",
      title: `インターネット → DB:${database} に届かない`,
      internet: true,
      to: roles.databaseId,
      port: database,
      expected: false,
    },
    {
      id: "database-web-db",
      title: `Web → DB:${database} に届く`,
      internet: false,
      to: roles.databaseId,
      port: database,
      expected: true,
    },
  ];
  const traffic = requirements.map(({ id, title, internet, to, port, expected }): Assessment => {
    const result =
      observation.status === "observed" && problem === null
        ? observation.verdicts.findLast(
            ({ query }) =>
              query.to === to &&
              query.port === port &&
              (internet
                ? query.from.kind === "internet"
                : query.from.kind === "ec2Instance" && query.from.id === roles.webId),
          )?.reachability
        : undefined;
    if (!result || result.status === "unread")
      return {
        id,
        title,
        status: "unobserved",
        reason:
          (problem ?? result?.reason ?? "現在の構成では、この通信条件をまだ確認していません") +
          "。\n実通信は未検証です。",
        nextAction:
          roleProblem === null
            ? "自動確認が終わらない場合は「調べる」で再確認してください"
            : "Web と DB の接続と判定対象を確認してください",
      };
    const reachable = result.status === "reachable";
    const achieved = reachable === expected;
    const details = result.stages.map((stage) => stage.detail).join("\n");
    return {
      id,
      title,
      status: achieved ? "achieved" : "unmet",
      reason: `設定上は${reachable ? "届きます" : "届きません"}。\n${details ? details + "\n" : ""}実通信は未検証です。`,
      ...(achieved ? {} : { nextAction: "経路と受信許可を見直し、この組を確かめ直してください" }),
    };
  });
  if (followUp)
    traffic.push({
      id: "database-admin",
      title: `同じサブネットの管理画面を公開する（${web} 番）`,
      status: "out-of-scope",
      reason:
        "管理画面の役割は自動判定しません。\nDB と同じサブネットにあるか、インターネットから接続できるかを確認してください。",
    });
  return [...routes, ...traffic];
};
