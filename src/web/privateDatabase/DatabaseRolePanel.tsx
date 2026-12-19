import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import { databaseRoleCandidates, type DatabaseRoles } from "../../domain/privateDatabase/roles.ts";

type Props = {
  configuration: PrivateDatabaseConfiguration;
  roles: DatabaseRoles;
  onChange: (roles: DatabaseRoles) => void;
};

export const DatabaseRolePanel = ({ configuration, roles, onChange }: Props) => {
  const candidates = databaseRoleCandidates(configuration);
  return (
    <section className="run-section" aria-label="Web と DB の役割">
      <h2>Web と DB の役割</h2>
      <p className="hint">初期値は EC2 の配置順です。名前が同じでも要素 ID で区別します。</p>
      {(
        [
          ["webId", "Web", roles.databaseId],
          ["databaseId", "DB", roles.webId],
        ] as const
      ).map(([key, title, otherId]) => (
        <label key={key}>
          {title} の EC2
          <select
            aria-label={`${title} の EC2`}
            value={roles[key] ?? ""}
            onChange={(event) => onChange({ ...roles, [key]: event.target.value || null })}
          >
            <option value="">未指定</option>
            {roles[key] !== null && !candidates.some(({ id }) => id === roles[key]) && (
              <option value={roles[key]}>削除済み・無効な ID ({roles[key]})</option>
            )}
            {candidates.map(({ id, label }) => (
              <option key={id} value={id} disabled={id === otherId}>
                {label} ({id})
              </option>
            ))}
          </select>
        </label>
      ))}
    </section>
  );
};
