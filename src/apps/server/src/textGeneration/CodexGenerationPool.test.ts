import * as NodeServices from "@effect/platform-node/NodeServices";
import { it, expect } from "@effect/vitest";
import { CodexSettings } from "@t3tools/contracts/settings";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { symlinksSupported } from "@t3tools/shared/testing/symlinks";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Spawner from "effect/process/ChildProcessSpawner";
import * as TestClock from "effect/testing/TestClock";
import * as ServerConfig from "../config.ts";
import { makeCodexTextGeneration } from "./CodexTextGeneration.ts";
import { generationContext } from "./CodexGenerationContext.ts";

const layer = ServerConfig.ServerConfig.layerTest(process.cwd(), {
  prefix: "t3-generation-pool-",
}).pipe(Layer.provide(NodeServices.layer));
const settings = Schema.decodeSync(CodexSettings)({
  binaryPath: "fake-codex.exe",
  launchArgs: "--enable hooks --enable plugins -c analytics.enabled=true",
});
const input = {
  cwd: "/project",
  projectId: ProjectId.make("test"),
  prompt: "example",
  modelSelection: {
    instanceId: ProviderInstanceId.make("codex"),
    model: "test-model",
    options: [
      { id: "reasoningEffort", value: "medium" },
      { id: "serviceTier", value: "default" },
    ],
  },
};

const setup = Effect.gen(function* () {
  const home = yield* FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "aux-test-" })),
    Effect.provide(NodeServices.layer),
  );
  const turns = yield* Queue.unbounded<{
    id: string;
    finish: (answer: unknown) => Effect.Effect<void>;
    crash: Effect.Effect<void>;
  }>();
  const closed: number[] = [];
  const args: ReadonlyArray<string>[] = [];
  const calls: string[] = [];
  const missingAck = yield* Deferred.make<void>();
  let dropNextAck = false;
  let requests = 0;
  let threads = 0;
  const spawner = Spawner.make((command) =>
    Effect.gen(function* () {
      if (command._tag !== "StandardCommand") return yield* Effect.die("Unexpected pipeline");
      const listing = command.args.includes("list");
      const pid = listing ? 1 : args.push(command.args.map(String)) + 1;
      const output = yield* Queue.unbounded<Uint8Array, Cause.Done>();
      const exited = yield* Deferred.make<Spawner.ExitCode>();
      const crash = Deferred.succeed(exited, Spawner.ExitCode(1)).pipe(
        Effect.andThen(Queue.end(output)),
        Effect.asVoid,
      );
      if (!listing)
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            closed.push(pid);
          }),
        );
      const send = (value: unknown) =>
        Queue.offer(output, new TextEncoder().encode(JSON.stringify(value) + "\n")).pipe(
          Effect.asVoid,
        );
      const exitCode = listing ? Effect.succeed(Spawner.ExitCode(0)) : Deferred.await(exited);
      return Spawner.makeHandle({
        pid: Spawner.ProcessId(pid),
        exitCode,
        exitStatus: Effect.map(exitCode, (code) => ({ _tag: "Exited", code })),
        isRunning: Effect.map(Deferred.isDone(exited), (done) => !done),
        kill: () => crash,
        unref: Effect.succeed(Effect.void),
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        stdout: listing
          ? Stream.make(new TextEncoder().encode('[{"name":"stub","enabled":true}]'))
          : Stream.fromQueue(output),
        stdin: Sink.forEach((chunk: Uint8Array | string) =>
          Effect.gen(function* () {
            const line = typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk);
            const { id, method, params } = JSON.parse(line) as {
              id?: number;
              method: string;
              params: Record<string, unknown>;
            };
            if (id === undefined) return;
            const reply = (result: unknown) => send({ id, result });
            if (method === "initialize")
              return yield* reply({
                codexHome: "/test",
                platformFamily: "unix",
                platformOs: "linux",
                userAgent: "codex/0.177.4",
              });
            if (method === "thread/start") {
              expect(params).not.toHaveProperty("input");
              expect(params).toMatchObject({
                ephemeral: true,
                approvalPolicy: "never",
                sandbox: "read-only",
                threadSource: "thread_title",
                baseInstructions: expect.stringContaining("JSON"),
                cwd: command.options.cwd,
              });
              const threadId = "thread-" + ++threads;
              if (dropNextAck) {
                dropNextAck = false;
                yield* Deferred.succeed(missingAck, undefined);
                return;
              }
              return yield* reply({
                model: params.model,
                modelProvider: "test",
                cwd: params.cwd,
                approvalPolicy: "never",
                approvalsReviewer: "user",
                sandbox: { type: "readOnly" },
                thread: {
                  id: threadId,
                  sessionId: threadId,
                  createdAt: 1,
                  updatedAt: 1,
                  cwd: params.cwd,
                  cliVersion: "0.177.4",
                  ephemeral: true,
                  modelProvider: "test",
                  preview: "",
                  projectId: null,
                  source: "appServer",
                  status: { type: "idle" },
                  turns: [],
                },
              });
            }
            const threadId = String(params.threadId);
            calls.push(method + " " + threadId);
            if (method === "turn/start") {
              requests++;
              expect(params).toMatchObject({
                effort: "medium",
                serviceTier: "default",
                model: "test-model",
                outputSchema: { type: "object" },
              });
              const turnId = "turn-" + threadId;
              const turn = { id: turnId, status: "inProgress", items: [] };
              yield* reply({ turn });
              yield* send({ method: "turn/started", params: { threadId, turn } });
              yield* Queue.offer(turns, {
                id: threadId,
                crash,
                finish: (answer) =>
                  send({
                    method: "item/completed",
                    params: {
                      threadId,
                      turnId,
                      completedAtMs: 1,
                      item: { id: "answer", type: "agentMessage", text: JSON.stringify(answer) },
                    },
                  }).pipe(
                    Effect.andThen(
                      send({
                        method: "turn/completed",
                        params: { threadId, turn: { ...turn, status: "completed" } },
                      }),
                    ),
                  ),
              });
              return;
            }
            yield* reply(method === "thread/unsubscribe" ? { status: "unsubscribed" } : {});
          }),
        ),
      });
    }),
  );
  const generator = yield* makeCodexTextGeneration(
    settings,
    { CODEX_HOME: home },
    Effect.succeed({ models: [], version: "0.177.4" }),
  ).pipe(
    Effect.provideService(Spawner.ChildProcessSpawner, spawner),
    Effect.provideService(HostProcess.Platform, "linux"),
    Effect.provide(NodeServices.layer),
  );
  return {
    generator,
    args,
    closed,
    calls,
    next: Queue.take(turns),
    count: () => requests,
    started: () => threads,
    loseNextStartReply: () => {
      dropNextAck = true;
      return Deferred.await(missingAck);
    },
    home,
  };
});

const preparation = {
  cwd: input.cwd,
  modelSelection: input.modelSelection,
  projectId: input.projectId,
};
const isolated = Effect.gen(function* () {
  const fixture = yield* setup;
  yield* Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.writeFileString(path.join(fixture.home, "auth.json"), "fixture");
  }).pipe(Effect.provide(NodeServices.layer));
  return fixture;
});

it.layer(layer)("常驻 Codex 辅助生成", (it) => {
  it.effect.skipIf(!symlinksSupported)(
    "空会话只准备一次，并发草稿只能取走一次，旧计时器不打断生成",
    () =>
      Effect.gen(function* () {
        const { generator, next, started, count, calls } = yield* isolated;
        yield* generator.prewarmDraft(preparation);
        yield* generator.prewarmDraft(preparation);
        expect(started()).toBe(1);
        expect(count()).toBe(0);
        const a = yield* generator.generateDraftClarification(input).pipe(Effect.forkScoped);
        const first = yield* next;
        const b = yield* generator.generateDraftClarification(input).pipe(Effect.forkScoped);
        const second = yield* next;
        expect(first.id).toBe("thread-1");
        expect(second.id).toBe("thread-2");
        yield* TestClock.adjust("16 seconds");
        expect(calls).not.toContain("thread/unsubscribe " + first.id);
        const clear = { rewrite: "", questions: [], suggestions: [] };
        yield* second.finish(clear);
        yield* first.finish({ ...clear, rewrite: "first" });
        expect((yield* Fiber.join(a)).rewrite).toBe("first");
        expect(yield* Fiber.join(b)).toEqual(clear);
        expect(started()).toBe(2);
        expect(count()).toBe(2);
      }),
  );

  it.effect.skipIf(!symlinksSupported)(
    "不同项目或推理配置不能取用，空会话超时退订，切换登录后重新创建",
    () =>
      Effect.gen(function* () {
        const { generator, next, started, count, calls, closed } = yield* isolated;
        yield* generator.prewarmDraft({ ...preparation, projectId: ProjectId.make("other") });
        const turn = yield* generator.generateDraftClarification(input).pipe(Effect.forkScoped);
        const draft = yield* next;
        expect(draft.id).toBe("thread-2");
        yield* draft.finish({ rewrite: "", questions: [], suggestions: [] });
        yield* Fiber.join(turn);
        yield* TestClock.adjust("15 seconds");
        expect(calls).toContain("thread/unsubscribe thread-1");
        yield* generator.prewarmDraft({
          ...preparation,
          modelSelection: { ...input.modelSelection, options: [] },
        });
        const other = yield* generator.generateDraftClarification(input).pipe(Effect.forkScoped);
        const current = yield* next;
        expect(current.id).toBe("thread-4");
        yield* Fiber.interrupt(other);
        expect(calls).toContain("turn/interrupt thread-4");
        yield* generator.invalidateGeneration;
        expect(closed).toEqual([2]);
        yield* generator.prewarmDraft(preparation);
        expect(started()).toBe(5);
        expect(count()).toBe(2);
        yield* TestClock.adjust("15 seconds");
        expect(calls.filter((call) => call === "thread/unsubscribe thread-5")).toHaveLength(1);
      }),
  );

  it.effect.skipIf(!symlinksSupported)(
    "预热未收到启动确认时合并重复请求，取消后只在其他任务结束时回收进程",
    () =>
      Effect.gen(function* () {
        const { generator, loseNextStartReply, started, next, count, closed } = yield* isolated;
        const other = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
        const topics = yield* next;
        const awaitingReply = loseNextStartReply();
        const warm = yield* generator.prewarmDraft(preparation).pipe(Effect.forkScoped);
        yield* awaitingReply;
        yield* generator.prewarmDraft(preparation);
        expect(started()).toBe(2);
        yield* Fiber.interrupt(warm);
        expect(closed).toEqual([]);
        yield* topics.finish({ assignments: [] });
        expect(yield* Fiber.join(other)).toEqual({ assignments: [] });
        expect(closed).toEqual([2]);
        expect(count()).toBe(1);
        yield* generator.prewarmDraft(preparation);
        expect(started()).toBe(3);
      }),
  );

  it.effect("不能隔离个人目录时不启动预热会话", () =>
    Effect.gen(function* () {
      const { generator, started, count } = yield* setup;
      yield* generator.prewarmDraft(preparation);
      expect(started()).toBe(0);
      expect(count()).toBe(0);
    }),
  );
  it.effect.skipIf(!symlinksSupported)(
    "隔离个人规则，保留登录锁与模型，进程释放时清理临时目录",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "aux-home-" });
        const environment = { CODEX_HOME: home };
        const original =
          '{"models":[{"slug":"sample","model_messages":{},"tool_mode":"code_mode_only","input_modalities":["image","text"]}]}';
        yield* fs.writeFileString(path.join(home, "models_cache.json"), original);
        yield* fs.writeFileString(path.join(home, "AGENTS.md"), "private");
        yield* fs.writeFileString(path.join(home, "auth.json"), "fake");
        yield* fs.writeFileString(
          path.join(home, "config.toml"),
          'cli_auth_credentials_store="file"',
        );
        const dir = yield* Effect.scoped(
          Effect.gen(function* () {
            const launch = yield* generationContext(environment, ["app-server"]);
            const dir = launch.environment.CODEX_HOME!;
            expect(dir).not.toBe(home);
            for (const name of ["config.toml", "auth.json", "auth.lock", "auth.json.lock"]) {
              expect(yield* fs.readLink(path.join(dir, name))).toBe(path.join(home, name));
            }
            expect(yield* fs.exists(path.join(dir, "AGENTS.md"))).toBe(false);
            const models = yield* fs.readFileString(path.join(dir, "models.json"));
            expect(JSON.parse(models).models[0]).toMatchObject({
              slug: "sample",
              tool_mode: "default",
              shell_type: "disabled",
              input_modalities: ["image", "text"],
            });
            return dir;
          }),
        );
        expect(yield* fs.exists(dir)).toBe(false);
        expect(yield* fs.readFileString(path.join(home, "models_cache.json"))).toBe(original);
        expect(yield* fs.readFileString(path.join(home, "auth.json"))).toBe("fake");
        yield* fs.writeFileString(
          path.join(home, "config.toml"),
          'cli_auth_credentials_store="keyring"',
        );
        expect((yield* generationContext(environment, [])).environment.CODEX_HOME).toBe(home);
      }).pipe(Effect.provide(NodeServices.layer)),
  );
  it.effect("三项操作共享进程，并发结果互不串用，最后一次完成后空闲 30 分钟释放", () =>
    Effect.gen(function* () {
      const { generator, args, closed, next, calls } = yield* setup;
      const first = yield* generator.generateDraftClarification(input).pipe(Effect.forkScoped);
      const draft = yield* next;
      const second = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
      const topics = yield* next;
      expect(draft.id).not.toBe(topics.id);
      yield* topics.finish({ assignments: [] });
      expect(yield* Fiber.join(second)).toEqual({ assignments: [] });
      const clear = { rewrite: "", questions: [], suggestions: [] };
      yield* draft.finish(clear);
      expect(yield* Fiber.join(first)).toEqual(clear);
      expect(calls).toContain("thread/unsubscribe " + draft.id);
      expect(args).toHaveLength(1);
      expect(args[0]).toEqual(
        expect.arrayContaining([
          "app-server",
          "features.hooks=false",
          "features.plugins=false",
          "project_doc_max_bytes=0",
          "skills.include_instructions=false",
          "agents.enabled=false",
          'web_search="disabled"',
          "analytics.enabled=false",
          "mcp_servers.stub.enabled=false",
        ]),
      );
      expect(args[0]).not.toContain("--enable");
      yield* TestClock.adjust("29 minutes");
      const third = yield* generator
        .generateThreadTitle({ ...input, message: "sample" })
        .pipe(Effect.forkScoped);
      const title = yield* next;
      yield* TestClock.adjust("61 seconds");
      expect(closed).toEqual([]);
      yield* title.finish({ title: "sample title", needsRefinement: false });
      expect((yield* Fiber.join(third)).title).toBe("sample title");
      yield* TestClock.adjust("1799 seconds");
      expect(closed).toEqual([]);
      yield* TestClock.adjust("1 second");
      expect(closed).toEqual([2]);
      expect(args).toHaveLength(1);
      const later = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
      yield* (yield* next).finish({ assignments: [] });
      yield* Fiber.join(later);
      expect(args).toHaveLength(2);
      yield* generator.invalidateGeneration;
      expect(closed).toEqual([2, 3]);
    }),
  );
  it.effect("取消只中断对应任务，保留另一请求，非法输出按原规则拒绝", () =>
    Effect.gen(function* () {
      const { generator, args, next, calls, closed } = yield* setup;
      const a = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
      const first = yield* next;
      const b = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
      const second = yield* next;
      yield* Fiber.interrupt(a);
      expect(calls).toContain("turn/interrupt " + first.id);
      expect(calls).toContain("thread/unsubscribe " + first.id);
      expect(calls).not.toContain("turn/interrupt " + second.id);
      yield* second.finish({ assignments: [] });
      expect(yield* Fiber.join(b)).toEqual({ assignments: [] });
      const c = yield* generator.generateThreadTopics(input).pipe(Effect.flip, Effect.forkScoped);
      yield* (yield* next).finish({ notAssignments: [] });
      expect((yield* Fiber.join(c)).detail).toContain("invalid structured output");
      expect(args).toHaveLength(1);
      expect(closed).toEqual([]);
    }),
  );
  it.effect("切换工作目录时隔离进程，旧请求完成后立即释放旧进程", () =>
    Effect.gen(function* () {
      const { generator, next, args, closed } = yield* setup;
      const first = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
      const old = yield* next;
      const second = yield* generator
        .generateThreadTopics({ ...input, cwd: "/other" })
        .pipe(Effect.forkScoped);
      const current = yield* next;
      expect(args).toHaveLength(2);
      expect(closed).toEqual([]);
      yield* old.finish({ assignments: [] });
      yield* Fiber.join(first);
      expect(closed).toEqual([2]);
      yield* current.finish({ assignments: [] });
      yield* Fiber.join(second);
      expect(closed).toEqual([2]);
    }),
  );
  it.effect("进程崩溃时结束全部在途任务，不重发，下次请求重新启动", () =>
    Effect.gen(function* () {
      const { generator, args, next, count } = yield* setup;
      const a = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
      const first = yield* next;
      const b = yield* generator.generateDraftClarification(input).pipe(Effect.forkScoped);
      yield* next;
      yield* first.crash;
      expect(Exit.isFailure(yield* Fiber.await(a))).toBe(true);
      expect(Exit.isFailure(yield* Fiber.await(b))).toBe(true);
      expect(count()).toBe(2);
      const c = yield* generator.generateThreadTopics(input).pipe(Effect.forkScoped);
      yield* (yield* next).finish({ assignments: [] });
      yield* Fiber.join(c);
      expect(args).toHaveLength(2);
    }),
  );
});
