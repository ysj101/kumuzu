import type { z } from "zod";
import type { ExecutionActivity } from "../../browserAws/awsActivity.ts";
import { requestThrough } from "./runnerRequest.ts";
import type { Runtime } from "./runtime.ts";

type Failure = Extract<ExecutionActivity, { phase: "failed" }>["reason"];
export type RunnerRequest = <S extends z.ZodType>(
  path: string,
  schema: S,
  body: unknown,
) => Promise<z.infer<S>>;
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
    work: (service: Service) => T,
  ): T => {
    const execution = { kind: "execution", executionId: nextId++, challengeId, origin } as const;
    const measure = (name: string, service?: string) => {
      const start = now();
      return (result: Result) =>
        runtime.activity.record({
          ...execution,
          operation: name,
          service,
          // サービスの要約は親の完了行に重ねて出さない。
          ...(service && result.logDetail ? { detail: result.logDetail } : {}),
          durationMs: Math.round(now() - start),
          ...(result.ok ? { phase: "completed" } : { phase: "failed", reason: result.reason }),
        });
    };
    runtime.activity.record({ ...execution, operation, phase: "started" });
    const service: Service = (name, action, invoke) => observe(invoke, measure(action, name));
    return observe(() => work(service), measure(operation));
  };

  const read = <S extends z.ZodType>(path: string, schema: S) =>
    requestThrough(runtime.transport, path, schema);
  const post: RunnerRequest = (path, schema, body) =>
    requestThrough(runtime.transport, path, schema, body);
  // 課題固有の応答や例外は呼び出し元にだけ返す。記録に渡すのは成否だけ。
  const execute = async <T>(
    operation: string,
    work: (request: typeof post) => Promise<T>,
    isFailure: (value: T) => boolean,
  ) => {
    const result = await run(runtime.mode, operation, async () => {
      const value = await work(post);
      return { ...(isFailure(value) ? failed : success), value };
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
    ) => execute(operation, (send) => send(path, schema, body), isFailure),
    simulate: <T extends Result | Promise<Result>>(
      operation: string,
      work: (service: Service) => T,
    ) => run("simulation", operation, work),
  };
};
