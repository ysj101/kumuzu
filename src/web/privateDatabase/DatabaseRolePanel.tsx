import { RoleField } from "../RoleField.tsx";
import type { databaseChoices, DatabaseRoles } from "../../domain/privateDatabase/roles.ts";
type Props = {
  choices: ReturnType<typeof databaseChoices>;
  onChange: (roles: Partial<DatabaseRoles>) => void;
};
export const DatabaseRolePanel = ({ choices, onChange }: Props) => (
  <section className="run-section" aria-label="Web と DB の役割">
    <h2>Web と DB の役割</h2>
    <RoleField
      label="Web の EC2"
      choice={choices.web}
      empty="インターネットから443番につないでください。"
      onSelect={(webId) => onChange({ webId })}
    />
    <RoleField
      label="DB の EC2"
      choice={choices.database}
      empty="Web から別の EC2 の5432番につないでください。"
      onSelect={(databaseId) => onChange({ webId: choices.web.manual, databaseId })}
    />
  </section>
);
