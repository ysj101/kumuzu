import { Brand } from "./Workshop.tsx";
import { ModeBadge } from "./ModeBadge.tsx";

export const WorkbenchHeader = ({ onLeave }: { onLeave: () => void }) => (
  <header className="topbar">
    <Brand onHome={onLeave} />
    <ModeBadge />
    <button type="button" className="quiet" onClick={onLeave}>
      <span aria-hidden="true">← </span>お題を選び直す
    </button>
  </header>
);
