export type AssessmentStatus = "achieved" | "unmet" | "unobserved" | "out-of-scope";

export type Assessment = {
  id: string;
  title: string;
  status: AssessmentStatus;
  reason: string;
  nextAction?: string;
};

export const ASSESSMENT_LABEL: Record<AssessmentStatus, string> = {
  achieved: "達成",
  unmet: "未達成",
  unobserved: "未確認",
  "out-of-scope": "評価対象外",
};
