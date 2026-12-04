import type { Challenge } from "../domain/challenge.ts";
import { EnvironmentNotice } from "./EnvironmentNotice.tsx";
import { RequirementPanel } from "./RequirementPanel.tsx";
import { useExecutionEnvironment } from "./useExecutionEnvironment.ts";

type WorkbenchProps = { challenge: Challenge; onLeave: () => void };

export const Workbench = ({ challenge, onLeave }: WorkbenchProps) => {
  const environment = useExecutionEnvironment();

  return (
    <div className="workbench">
      <header className="topbar">
        <span className="wordmark">kumuzu</span>
        <button type="button" className="quiet" onClick={onLeave}>
          お題を選び直す
        </button>
      </header>
      <EnvironmentNotice environment={environment} />
      <div className="workbench-columns">
        <RequirementPanel challenge={challenge} />
        <section className="design-area" aria-label="構成" />
        <section className="run-area" aria-label="実行と観察" />
      </div>
    </div>
  );
};
