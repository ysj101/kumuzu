import { nameOf, nodeOf, operationNameOf, type Snapshot } from "./configurationLines.ts";

// 片方の構成にだけある線。線は「始点から終点への操作名」の文章で示す
export type LineDifferences = { onlyInLeft: string[]; onlyInRight: string[] };

const lineTextsOf = (snapshot: Snapshot): string[] =>
  snapshot.connections.map(
    ({ sourceNodeId, targetNodeId, operation }) =>
      `${nameOf(nodeOf(snapshot, sourceNodeId))}から${nameOf(nodeOf(snapshot, targetNodeId))}への${operationNameOf(operation)}`,
  );

// 図の線の差分。部品の名前と操作名で比べるので、座標や線を引いた順には左右されない
export const lineDifferencesOf = (left: Snapshot, right: Snapshot): LineDifferences => {
  const leftLines = lineTextsOf(left);
  const rightLines = lineTextsOf(right);
  return {
    onlyInLeft: leftLines.filter((line) => !rightLines.includes(line)),
    onlyInRight: rightLines.filter((line) => !leftLines.includes(line)),
  };
};
