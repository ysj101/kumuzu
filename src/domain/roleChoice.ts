export type Candidate = { id: string; label: string };

// 自動で決まったIDは保存しない。候補が増えたら改めて利用者に選んでもらう。
export function roleChoice(candidates: Candidate[], selection?: string | null) {
  const manual =
    candidates.length > 1 && candidates.some((c) => c.id === selection)
      ? (selection ?? null)
      : null;
  return { candidates, manual, id: candidates.length === 1 ? (candidates[0]?.id ?? null) : manual };
}
export type RoleChoice = ReturnType<typeof roleChoice>;
