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
  experimentId,
}: {
  run: WorldBossRun;
  record: AssessmentRecord | null;
  experimentId?: string;
}) => {
  const kind = (["E1", "E2", "E3", "E4"] as const).find((id) => id === experimentId);
  const kinds = kind ? [kind] : DEFAULT_KINDS;
  return <AssessmentPanel assessments={kinds.map((item) => assessWorldBoss(run, record, item))} />;
};
