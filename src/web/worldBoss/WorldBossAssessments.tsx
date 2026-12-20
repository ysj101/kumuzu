import { GameProgress } from "./GameProgress.tsx";
import type { MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";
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
  menu,
  pending = false,
  kind = "free",
  current = true,
}: {
  run: WorldBossRun;
  record: AssessmentRecord | null;
  pending?: boolean;
  menu?: MenuExperiment | null;
  current?: boolean;
  kind?: WorldBossAssessmentKind;
}) => {
  const experiment = (["E1", "E2", "E3", "E4"] as const).find((id) => id === menu?.id);
  const key = experiment ?? kind;
  const result = assessWorldBoss(run, record, key);
  const title =
    menu === undefined ? shortTitle[key] : (menu?.title ?? "自由に試す") + "・" + shortTitle[key];
  return (
    <>
      <Celebration
        assessments={[result]}
        stage={experiment ? "experiment" : kind === "race" ? "race" : "basic"}
        attempt={current ? run.runId : undefined}
      />
      {pending ? (
        <p className="run-section" role="status">
          攻撃の結果を確認しています…
        </p>
      ) : (
        <>
          <AssessmentPanel
            heading={
              menu === undefined
                ? "達成状況"
                : result.status === "achieved"
                  ? "実験成功"
                  : "実験の判定"
            }
            assessments={[
              {
                id: result.id,
                status: result.status,
                title,
                ...(menu === undefined && result.nextAction
                  ? { nextAction: result.nextAction }
                  : {}),
                reason: result.title + "。\n\n" + result.reason,
              },
            ]}
          />
          {menu !== undefined && (
            <GameProgress run={run} record={record} experiment={menu} result={result} />
          )}
        </>
      )}
    </>
  );
};
