import type { z } from "zod";
import type { ExecutionActivity } from "../../browserAws/awsActivity.ts";
import { requestThrough } from "./runnerRequest.ts";
import type { RunnerTransport, Runtime } from "./runtime.ts";

type Failure = Extract<ExecutionActivity, { phase: "failed" }>["reason"];
export type RunnerRequest = <S extends z.ZodType>(
  path: string,
  schema: S,
  body: unknown,
) => Promise<z.infer<S>>;
type Description = string | { lines: string[]; summary?: string } | undefined;
type Result = ({ ok: true } | { ok: false; reason: Failure }) & { logDetail?: string };
const success = { ok: true } as const;
const failed = { ok: false, reason: "failed" } as const;

type Service = <T extends Result | Promise<Result>>(
  name: string,
  operation: string,
  work: () => T,
) => T;

// 同期処理は同期のまま返す。並行する操作の状態はそれぞれのクロージャーに閉じ込める。
const observe = <T extends Result | Promise<Result>>(
  work: () => T,
  finish: (result: Result) => void,
): T => {
  try {
    const result = work();
    if (result instanceof Promise) void result.then(finish, () => finish(failed));
    else finish(result);
    return result;
  } catch (error) {
    finish(failed);
    throw error;
  }
};

let nextId = 1;
export const createChallengeExecution = (
  runtime: Pick<Runtime, "mode" | "activity" | "transport">,
  challengeId: string,
  now = () => performance.now(),
) => {
  const run = <T extends Result | Promise<Result>>(
    origin: ExecutionActivity["origin"],
    operation: string,
    work: (service: Service, trace: (text: string) => void) => T,
  ): T => {
    const execution = { kind: "execution", executionId: nextId++, challengeId, origin } as const;
    const measure = (name: string, service?: string) => {
      const start = now();
      return (result: Result) =>
        runtime.activity.record({
          ...execution,
          operation: name,
          service,
          ...((service || origin !== "simulation") && result.logDetail
            ? { detail: result.logDetail }
            : {}),
          durationMs: Math.round(now() - start),
          ...(result.ok ? { phase: "completed" } : { phase: "failed", reason: result.reason }),
        });
    };
    runtime.activity.record({ ...execution, operation, phase: "started" });
    const service: Service = (name, action, invoke) => observe(invoke, measure(action, name));
    const trace = (text: string) =>
      runtime.activity.record({ kind: "trace", executionId: execution.executionId, text });
    return observe(() => work(service, trace), measure(operation));
  };

  const read = <S extends z.ZodType>(path: string, schema: S) =>
    requestThrough(runtime.transport, path, schema);
  // 監視用の read は除き、操作中に実行部へ渡した Request と応答のステータスを記録する。
  const traceTransport =
    (service: Service): RunnerTransport =>
    async (request) => {
      const path = new URL(request.url).pathname;
      const result = await service("HTTP", `${request.method} ${path}`, async () => {
        const response = await runtime.transport(request);
        return {
          ...(response.ok ? success : failed),
          logDetail: String(response.status),
          response,
        };
      });
      return result.response;
    };
  const execute = async <T>(
    operation: string,
    work: (request: RunnerRequest) => Promise<T>,
    isFailure: (value: T) => boolean,
    describe?: (value: T) => Description,
  ) => {
    const result = await run(runtime.mode, operation, async (service, trace) => {
      const transport = traceTransport(service);
      const value = await work((path, schema, body) =>
        requestThrough(transport, path, schema, body),
      );
      // 検証済みの応答だけを使い、操作の開始・完了と同じ番号で記録する。
      const description = describe?.(value);
      if (typeof description === "object") description.lines.forEach(trace);
      const logDetail = typeof description === "string" ? description : description?.summary;
      return { ...(isFailure(value) ? failed : success), value, logDetail };
    });
    return result.value;
  };
  return {
    mode: runtime.mode,
    read,
    execute,
    request: <S extends z.ZodType>(
      operation: string,
      path: string,
      schema: S,
      body: unknown,
      isFailure: (value: z.infer<S>) => boolean = () => false,
      describe?: (value: z.infer<S>) => Description,
    ) => execute(operation, (send) => send(path, schema, body), isFailure, describe),
    simulate: <T extends Result | Promise<Result>>(
      operation: string,
      work: (service: Service) => T,
    ) => run("simulation", operation, work),
  };
};
