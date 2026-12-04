export type Verdict = "expected" | "unexpected" | "recorded";

export type Observation = { question: string; observed: string; verdict: Verdict };

export type ObservationSection = { title: string; observations: Observation[] };

const VERDICT_LABELS: Record<Verdict, string> = {
  expected: "想定どおり",
  unexpected: "想定と違う",
  recorded: "記録のみ",
};

export const judged = (question: string, observed: string, asExpected: boolean): Observation => ({
  question,
  observed,
  verdict: asExpected ? "expected" : "unexpected",
});

export const recorded = (question: string, observed: string): Observation => ({
  question,
  observed,
  verdict: "recorded",
});

const escapeCell = (cell: string): string => cell.replaceAll("|", "\\|").replaceAll("\n", " ");

const sectionLines = (section: ObservationSection): string[] => [
  `## ${section.title}`,
  "",
  "| 操作 | 観察した結果 | 判定 |",
  "|---|---|---|",
  ...section.observations.map(
    ({ question, observed, verdict }) =>
      `| ${escapeCell(question)} | ${escapeCell(observed)} | ${VERDICT_LABELS[verdict]} |`,
  ),
  "",
];

export const formatSections = (sections: ObservationSection[]): string =>
  sections.flatMap(sectionLines).join("\n");

export const hasUnexpected = (sections: ObservationSection[]): boolean =>
  sections.some((section) =>
    section.observations.some((observation) => observation.verdict === "unexpected"),
  );

export const tally = (labels: string[]): string => {
  const counts = labels.reduce(
    (countByLabel, label) => countByLabel.set(label, (countByLabel.get(label) ?? 0) + 1),
    new Map<string, number>(),
  );
  return [...counts.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([label, count]) => `${label} ×${count}`)
    .join("、");
};
