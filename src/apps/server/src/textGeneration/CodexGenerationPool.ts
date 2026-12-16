import { type ProjectId, TextGenerationError } from "@t3tools/contracts";
import { normalizeCliError } from "@t3tools/provider-core/server/textGenerationUtils";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";
import type * as CodexSchema from "effect-codex-app-server/schema";
import { makeCodexAppServerPool, withCodexAppServerClient } from "../provider/CodexProvider.ts";
import { generationContext, generationInstructions } from "./CodexGenerationContext.ts";

interface Launch {
  readonly binaryPath: string;
  readonly appServerArgs: ReadonlyArray<string>;
  readonly environment: NodeJS.ProcessEnv;
  readonly cwd: string;
}
interface Setup {
  readonly operation: string;
  readonly projectId: ProjectId | undefined;
  readonly model: string;
  readonly effort: string;
  readonly serviceTier: string | undefined;
}
interface Request extends Setup {
  readonly prompt: string;
  readonly imagePaths: ReadonlyArray<string>;
  readonly outputSchema: Schema.Json;
}
const PREWARM_TTL_MS = 15_000;
interface Prepared extends Setup {
  readonly threadId: string;
  readonly expiresAt: number;
}
interface Pending {
  readonly done: Deferred.Deferred<CodexSchema.V2TurnCompletedNotification__Turn>;
  turnId?: string;
  answer?: string;
  finished: boolean;
}

// 客户端的通知处理器只能追加。每个进程只注册一次，按临时会话分发并在结束后清除。
const openGenerator = Effect.fn("CodexGeneration.open")(function* (launch: Launch) {
  const context = yield* generationContext(launch.environment, launch.appServerArgs);
  const { client } = yield* withCodexAppServerClient({ ...launch, ...context });
  const pending = new Map<string, Pending>();
  yield* client.handleServerNotification("turn/started", ({ threadId, turn }) =>
    Effect.sync(() => {
      const job = pending.get(threadId);
      if (job) job.turnId ??= turn.id;
    }),
  );
  yield* client.handleServerNotification("item/completed", ({ threadId, turnId, item }) =>
    Effect.sync(() => {
      const job = pending.get(threadId);
      if (!job || item.type !== "agentMessage") return;
      job.turnId ??= turnId;
      if (job.turnId === turnId) job.answer = item.text;
    }),
  );
  yield* client.handleServerNotification("turn/completed", ({ threadId, turn }) =>
    Effect.gen(function* () {
      const job = pending.get(threadId);
      if (!job || (job.turnId && job.turnId !== turn.id)) return;
      job.turnId = turn.id;
      job.finished = true;
      yield* Deferred.succeed(job.done, turn);
    }),
  );
  const server = {
    client,
    pending,
    isolated: context.environment.CODEX_HOME !== launch.environment.CODEX_HOME,
    stopped: false,
    preparing: false,
    prepared: undefined as Prepared | undefined,
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      server.prepared = undefined;
    }),
  );
  yield* client.awaitTermination.pipe(
    Effect.catch(() =>
      Effect.sync(() => {
        server.stopped = true;
      }),
    ),
    Effect.forkScoped,
  );
  return server;
});

export const makeCodexGenerationPool = Effect.fn("makeCodexGenerationPool")(function* () {
  const scope = yield* Effect.scope;
  const pool = yield* makeCodexAppServerPool(openGenerator, "30 minutes");
  const borrow = Effect.fn("CodexGeneration.borrow")(function* (launch: Launch) {
    const lease = yield* pool.borrow(launch);
    if (!lease.value.stopped) return lease;
    yield* lease.retire;
    return yield* pool.borrow(launch);
  });
  type Lease = Effect.Success<ReturnType<typeof borrow>>;
  const unsubscribe = ({ value, retire }: Lease, threadId: string) =>
    value.client.request("thread/unsubscribe", { threadId }).pipe(
      Effect.interruptible,
      Effect.timeout("1 second"),
      Effect.catch(() => retire),
      Effect.asVoid,
    );
  const start = Effect.fn("CodexGeneration.start")(function* (
    { value: server }: Lease,
    cwd: string,
    { operation, model, effort, serviceTier }: Setup,
  ) {
    const started = yield* server.client.request("thread/start", {
      cwd,
      model,
      ...(serviceTier ? { serviceTier } : {}),
      ephemeral: true,
      sandbox: "read-only",
      approvalPolicy: "never",
      threadSource: "thread_title",
      baseInstructions: generationInstructions,
      config: { model_reasoning_effort: effort },
    });
    if (
      !started.thread.ephemeral ||
      started.sandbox.type !== "readOnly" ||
      started.approvalPolicy !== "never" ||
      started.model !== model ||
      server.pending.has(started.thread.id) ||
      server.prepared?.threadId === started.thread.id
    ) {
      return yield* new TextGenerationError({
        operation,
        detail: "Codex refused the requested isolated generation settings.",
      });
    }
    return started.thread.id;
  });

  // 每个辅助进程最多留一个空会话。只做 thread/start，首轮输入仍须等正式请求。
  const prewarm = Effect.fn("CodexGeneration.prewarm")(
    function* (launch: Launch, input: Setup) {
      const lease = yield* borrow(launch);
      const server = lease.value;
      if (!server.isolated) return;
      // 启动确认丢失时无法可靠退订，最后一个借用者释放后关闭该进程。
      let published = false;
      const acquired = yield* Effect.acquireRelease(
        Effect.sync(() => {
          if (server.preparing || server.prepared) return false;
          server.preparing = true;
          return true;
        }),
        (owned) => {
          if (!owned) return Effect.void;
          server.preparing = false;
          return published ? Effect.void : lease.retire;
        },
      );
      if (!acquired) return;
      const threadId = yield* start(lease, launch.cwd, input);
      const prepared = {
        ...input,
        threadId,
        expiresAt: (yield* Clock.currentTimeMillis) + PREWARM_TTL_MS,
      };
      yield* Effect.sleep(PREWARM_TTL_MS).pipe(
        Effect.andThen(
          Effect.suspend(() => {
            if (server.prepared !== prepared) return Effect.void;
            server.prepared = undefined;
            return unsubscribe(lease, threadId);
          }),
        ),
        Effect.forkIn(scope),
      );
      server.prepared = prepared;
      published = true;
    },
    (effect, _launch, input) =>
      effect.pipe(
        Effect.scoped,
        Effect.mapError((error) =>
          normalizeCliError("codex", input.operation, error, "Codex draft prewarm failed."),
        ),
      ),
  );
  const generate = Effect.fn("CodexGeneration.generate")(
    function* (launch: Launch, input: Request) {
      const lease = yield* borrow(launch);
      const {
        value: { client, pending },
        retire,
      } = lease;
      const { operation, model, effort, serviceTier } = input;
      const tier = serviceTier ? { serviceTier } : {};
      const job: Pending = {
        done: yield* Deferred.make<CodexSchema.V2TurnCompletedNotification__Turn>(),
        finished: false,
      };
      let threadId: string | undefined;
      // 调用方可能在收到启动确认之前取消。无法确认清理时，等其他借用者结束就关闭进程。
      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          if (!threadId) return yield* retire;
          pending.delete(threadId);
          if (!job.finished) {
            if (job.turnId) {
              yield* client.request("turn/interrupt", { threadId, turnId: job.turnId }).pipe(
                Effect.interruptible,
                Effect.timeout("1 second"),
                Effect.catch(() => retire),
              );
            } else yield* retire;
          }
          yield* unsubscribe(lease, threadId);
        }),
      );
      const now = yield* Clock.currentTimeMillis;
      const prepared = lease.value.prepared;
      if (
        prepared &&
        now < prepared.expiresAt &&
        prepared.operation === operation &&
        prepared.projectId === input.projectId &&
        prepared.model === model &&
        prepared.effort === effort &&
        prepared.serviceTier === serviceTier
      ) {
        // 读取与取走之间不能挂起，否则并行请求可能进入同一个会话。
        lease.value.prepared = undefined;
        threadId = prepared.threadId;
      } else {
        threadId = yield* start(lease, launch.cwd, input);
      }
      pending.set(threadId, job);
      const ack = yield* client.request("turn/start", {
        threadId,
        model,
        effort,
        ...tier,
        outputSchema: input.outputSchema,
        input: [
          { type: "text", text: input.prompt },
          ...input.imagePaths.map((path) => ({ type: "localImage" as const, path })),
        ],
      });
      job.turnId ??= ack.turn.id;
      const turn = yield* Deferred.await(job.done).pipe(Effect.raceFirst(client.awaitTermination));
      if (turn.id !== ack.turn.id || turn.status !== "completed") {
        return yield* new TextGenerationError({
          operation,
          detail: turn.error?.message ?? "Codex did not complete the generation request.",
          ...(turn.error?.codexErrorInfo === "usageLimitExceeded"
            ? { reason: "usageLimit" as const }
            : {}),
        });
      }
      if (!job.answer)
        return yield* new TextGenerationError({
          operation,
          detail: "Codex returned invalid structured output.",
        });
      return job.answer;
    },
    (effect, _launch, input) =>
      effect.pipe(
        Effect.scoped,
        Effect.mapError((error) =>
          normalizeCliError("codex", input.operation, error, "Codex generation failed."),
        ),
      ),
  );
  return { generate, prewarm, invalidateAll: pool.invalidateAll };
});
