import { RunError } from "../Execution.tsx";
import { TROUBLE_CATEGORY_LABEL, type RunTrouble } from "./runTrouble.ts";

const TroubleDetail = ({ trouble }: { trouble: RunTrouble }) => {
  if (trouble.category === "misconfigured") {
    return (
      <ul className="problem-list">
        {trouble.problems.map((problem) => (
          <li key={problem.message}>{problem.message}</li>
        ))}
      </ul>
    );
  }
  return (
    <p>
      {trouble.message}
      {trouble.category === "disconnected" && <code>{trouble.command}</code>}
    </p>
  );
};

export const TroubleNotice = ({ trouble }: { trouble: RunTrouble }) => (
  <RunError className="trouble" category={trouble.category}>
    <p className="trouble-category">{TROUBLE_CATEGORY_LABEL[trouble.category]}</p>
    <TroubleDetail trouble={trouble} />
  </RunError>
);
