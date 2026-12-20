import { Celebration } from "../Celebration.tsx";
import {
  assessWorldBoss,
  type AssessmentRecord,
  type WorldBossAssessmentKind,
} from "../../domain/worldBoss/assessment.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { AssessmentPanel } from "../AssessmentPanel.tsx";

const shortTitle: Record<WorldBossAssessmentKind, string> = {
  free: "勝者とHPの一致",
  queued: "集計再開後に確定",
  race: "同時攻撃の勝者",
  E1: "全員のHPが2",
  E2: "レンが先に討伐",
  E3: "再開後にHPが2",
  E4: "通知後に全員HP 0",
};

export const WorldBossAssessments = ({
  run,
  record,
  experimentId,
  kind = "free",
  current = true,
}: {
  run: WorldBossRun;
  record: AssessmentRecord | null;
  experimentId?: string;
  current?: boolean;
  kind?: WorldBossAssessmentKind;
}) => {
  const experiment = (["E1", "E2", "E3", "E4"] as const).find((id) => id === experimentId);
  const key = experiment ?? kind;
  const result = assessWorldBoss(run, record, key);
  return (
    <>
      <Celebration
        assessments={[result]}
        stage={experiment ? "experiment" : kind === "race" ? "race" : "basic"}
        attempt={current ? run.runId : undefined}
      />
      <AssessmentPanel
        assessments={[
          { ...result, title: shortTitle[key], reason: result.title + "。\n\n" + result.reason },
        ]}
      />
    </>
  );
};
