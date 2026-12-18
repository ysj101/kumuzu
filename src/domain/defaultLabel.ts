// 「名前-番号」のうち、まだ使われていない最小の番号の名前。外した要素の番号は次に使う
export const firstFreeLabel = (stem: string, takenLabels: readonly string[]): string => {
  const candidates = Array.from(
    { length: takenLabels.length + 1 },
    (_unused, index) => `${stem}-${index + 1}`,
  );
  return candidates.find((candidate) => !takenLabels.includes(candidate)) ?? stem;
};
