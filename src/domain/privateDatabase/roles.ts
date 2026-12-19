import type { Ec2Instance, PrivateDatabaseConfiguration } from "./configuration.ts";

export type DatabaseRoles = { webId: string | null; databaseId: string | null };

export const databaseRoleCandidates = (
  configuration: PrivateDatabaseConfiguration,
): Ec2Instance[] =>
  configuration.elements.filter(
    (element): element is Ec2Instance => element.kind === "ec2Instance",
  );

// undefined follows placement order; explicit selections (including deleted IDs) stay selected.
export const databaseRolesOf = (
  configuration: PrivateDatabaseConfiguration,
  selected: Partial<DatabaseRoles> = {},
): DatabaseRoles => {
  const candidates = databaseRoleCandidates(configuration);
  return {
    webId: selected.webId === undefined ? (candidates[0]?.id ?? null) : selected.webId,
    databaseId:
      selected.databaseId === undefined ? (candidates[1]?.id ?? null) : selected.databaseId,
  };
};

export const retainDatabaseRoles = (
  configuration: PrivateDatabaseConfiguration,
  selected: Partial<DatabaseRoles>,
): Partial<DatabaseRoles> => {
  const defaults = databaseRolesOf(configuration, selected);
  return {
    webId: selected.webId === undefined ? (defaults.webId ?? undefined) : selected.webId,
    databaseId:
      selected.databaseId === undefined ? (defaults.databaseId ?? undefined) : selected.databaseId,
  };
};

export const databaseRoleProblem = (
  configuration: PrivateDatabaseConfiguration,
  roles: DatabaseRoles,
): string | null => {
  const candidates = databaseRoleCandidates(configuration);
  if (!candidates.some(({ id }) => id === roles.webId))
    return "Web の EC2 を指定してください（未配置・削除済みの ID は使えません）";
  if (!candidates.some(({ id }) => id === roles.databaseId))
    return "DB の EC2 を指定してください（未配置・削除済みの ID は使えません）";
  if (roles.webId === roles.databaseId)
    return "Web と DB には異なる EC2 の要素 ID を指定してください";
  return null;
};
