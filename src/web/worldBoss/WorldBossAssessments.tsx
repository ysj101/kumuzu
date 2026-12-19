import {
  assessWorldBoss,
  type AssessmentRecord,
  type WorldBossAssessmentKind,
} from "../../domain/worldBoss/assessment.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { AssessmentPanel } from "../AssessmentPanel.tsx";

export const WorldBossAssessments = ({
  run,
  record,
  experimentId,
  kind = "free",
}: {
  run: WorldBossRun;
  record: AssessmentRecord | null;
  experimentId?: string;
  kind?: WorldBossAssessmentKind;
}) => {
  const experiment = (["E1", "E2", "E3", "E4"] as const).find((id) => id === experimentId);
  return <AssessmentPanel assessments={[assessWorldBoss(run, record, experiment ?? kind)]} />;
};
