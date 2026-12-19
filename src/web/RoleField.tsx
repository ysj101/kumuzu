import type { RoleChoice } from "../domain/roleChoice.ts";
import "./roles.css";

export function RoleField({
  label,
  choice,
  empty,
  onSelect,
}: {
  label: string;
  choice: RoleChoice;
  empty: string;
  onSelect: (id: string | null) => void;
}) {
  const { candidates, id } = choice;
  return (
    <div className="role-field">
      <strong>{label}</strong>
      {candidates.length > 1 ? (
        <select
          aria-label={label}
          value={id ?? ""}
          onChange={(e) => onSelect(e.target.value || null)}
        >
          <option value="">選んでください</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} ({c.id})
            </option>
          ))}
        </select>
      ) : (
        <span>{candidates[0]?.label ?? empty}</span>
      )}
    </div>
  );
}
