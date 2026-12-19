import {
  CreateNetworkInsightsPathCommand,
  DeleteNetworkInsightsAnalysisCommand,
  DeleteNetworkInsightsPathCommand,
  DescribeNetworkInsightsAnalysesCommand,
  StartNetworkInsightsAnalysisCommand,
  type EC2Client,
} from "@aws-sdk/client-ec2";
import { required } from "../../src/runner/requiredField.ts";

const ANALYSIS_POLL_MS = 300;
const ANALYSIS_POLL_COUNT = 100;
const TCP_PROTOCOL = "tcp";

export type PathAnalysis = { found: boolean; explanationCodes: string[] };

const pauseFor = (durationMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, durationMs));

const finishedAnalysis = async (client: EC2Client, analysisId: string) => {
  for (const attempt of Array.from({ length: ANALYSIS_POLL_COUNT }, (_, count) => count)) {
    if (attempt > 0) await pauseFor(ANALYSIS_POLL_MS);
    const { NetworkInsightsAnalyses = [] } = await client.send(
      new DescribeNetworkInsightsAnalysesCommand({ NetworkInsightsAnalysisIds: [analysisId] }),
    );
    const [analysis] = NetworkInsightsAnalyses;
    if (analysis !== undefined && analysis.Status !== "running") return analysis;
  }
  throw new Error(`到達性の分析が終わりませんでした: ${analysisId}`);
};

// Reachability Analyzer は AWS Emulator にしかない（Moto は持たない）。分析のパスと分析は後始末で消す
export const analyzePath = async (
  client: EC2Client,
  source: string,
  destination: string,
  port: number,
): Promise<PathAnalysis> => {
  const { NetworkInsightsPath } = await client.send(
    new CreateNetworkInsightsPathCommand({
      Source: source,
      Destination: destination,
      Protocol: TCP_PROTOCOL,
      DestinationPort: port,
    }),
  );
  const pathId = required(NetworkInsightsPath?.NetworkInsightsPathId, "NetworkInsightsPathId");
  const started = await client.send(
    new StartNetworkInsightsAnalysisCommand({ NetworkInsightsPathId: pathId }),
  );
  const analysisId = required(
    started.NetworkInsightsAnalysis?.NetworkInsightsAnalysisId,
    "NetworkInsightsAnalysisId",
  );
  try {
    const analysis = await finishedAnalysis(client, analysisId);
    if (analysis.Status !== "succeeded") {
      throw new Error(`到達性の分析が失敗しました: ${analysis.Status} ${analysis.StatusMessage}`);
    }
    return {
      found: analysis.NetworkPathFound === true,
      explanationCodes: (analysis.Explanations ?? []).flatMap(({ ExplanationCode }) =>
        ExplanationCode === undefined ? [] : [ExplanationCode],
      ),
    };
  } finally {
    await client.send(
      new DeleteNetworkInsightsAnalysisCommand({ NetworkInsightsAnalysisId: analysisId }),
    );
    await client.send(new DeleteNetworkInsightsPathCommand({ NetworkInsightsPathId: pathId }));
  }
};
