import {
  assessWorldBoss,
  type AssessmentRecord,
  type WorldBossAssessmentKind,
} from "../../domain/worldBoss/assessment.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { AssessmentPanel } from "../AssessmentPanel.tsx";

const DEFAULT_KINDS: WorldBossAssessmentKind[] = ["free", "queued", "race"];

export const WorldBossAssessments = ({
  run,
  record,
}: {
  run: WorldBossRun;
  record: AssessmentRecord | null;
}) => {
  const kinds = DEFAULT_KINDS;
  return <AssessmentPanel assessments={kinds.map((item) => assessWorldBoss(run, record, item))} />;
};
