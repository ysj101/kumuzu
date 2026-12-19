import { roleChoice } from "../roleChoice.ts";
import { CHALLENGE_PORTS } from "./challenge.ts";
import type { Ec2Instance, PrivateDatabaseConfiguration } from "./configuration.ts";

export type DatabaseRoles = { webId: string | null; databaseId: string | null };

export const databaseRoleCandidates = (
  configuration: PrivateDatabaseConfiguration,
): Ec2Instance[] =>
  configuration.elements.filter(
    (element): element is Ec2Instance => element.kind === "ec2Instance",
  );

export function databaseChoices(
  configuration: PrivateDatabaseConfiguration,
  selected: Partial<DatabaseRoles> = {},
) {
  const servers = databaseRoleCandidates(configuration);
  const routes = configuration.connections;
  const publicServers = servers.filter((server) =>
    routes.some(
      (c) => c.from.kind === "internet" && c.to === server.id && c.port === CHALLENGE_PORTS.web,
    ),
  );
  const dbLinks = routes.filter(
    (c) => c.from.kind === "ec2Instance" && c.port === CHALLENGE_PORTS.database,
  );
  // 管理画面も公開しているときは DB に接続する Web サーバーを優先する。
  const linked = publicServers.filter((s) =>
    dbLinks.some((c) => c.from.kind === "ec2Instance" && c.from.id === s.id),
  );
  const web = roleChoice(linked.length ? linked : publicServers, selected.webId);
  const database = roleChoice(
    servers.filter(
      (s) =>
        s.id !== web.id &&
        dbLinks.some((c) => c.from.kind === "ec2Instance" && c.from.id === web.id && c.to === s.id),
    ),
    selected.databaseId,
  );
  return { web, database };
}

export const databaseRoleProblem = (
  configuration: PrivateDatabaseConfiguration,
  roles: DatabaseRoles,
): string | null => {
  const candidates = databaseRoleCandidates(configuration);
  if (!candidates.some(({ id }) => id === roles.webId))
    return "Web の EC2 が決まっていません";
  if (!candidates.some(({ id }) => id === roles.databaseId))
    return "DB の EC2 が決まっていません";
  if (roles.webId === roles.databaseId)
    return "Web と DB には異なる EC2 の要素 ID を指定してください";
  return null;
};
