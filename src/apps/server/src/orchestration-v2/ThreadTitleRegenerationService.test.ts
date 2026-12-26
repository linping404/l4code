import { assert, describe, it, vi } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  CommandId,
  EventId,
  MessageId,
  ProjectId,
  ProviderThreadId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import { TextGenerationError } from "@t3tools/contracts/git";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Option from "effect/Option";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { ServerConfig } from "../config.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ThreadTopics from "./ThreadTopics.ts";
import { titleReviewWindow } from "./threadTitleReview.ts";
import * as TestClock from "effect/testing/TestClock";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as EventSink from "./EventSink.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as ThreadTitleRegeneration from "./ThreadTitleRegenerationService.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import {
  makeMessage,
  makeProviderThread,
  makeRun,
  messageUpdatedEvent,
  providerThreadUpdatedEvent,
  runEvent,
} from "../../testkit/PersistenceFixtures.ts";
import { placeholderThreadTitle } from "./placeholderThreadTitle.ts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";

const projectId = ProjectId.make("project:title-regeneration");
const modelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5.1-codex",
} as const;

const adapter = {
  instanceId: modelSelection.instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("provider execution is disabled in title regeneration tests"),
} as ProviderAdapter.ProviderAdapter["Service"];

function makeHarness(
  options: {
    readonly generateTitle?: TextGeneration.TextGeneration["Service"]["generateThreadTitle"];
    readonly generateTopics?: TextGeneration.TextGeneration["Service"]["generateThreadTopics"];
  } = {},
) {
  const layerDatabase = SqlitePersistence.layerMemory;
  const generateThreadTitle = vi.fn(
    options.generateTitle ?? (() => Effect.succeed({ title: "Generated title" })),
  );
  const layerOrchestrator = ProviderReplayHarness.layerWithRegistry(
    { name: "thread-title-regeneration" },
    ProviderAdapterRegistry.layerFromAdapters([adapter]),
    {
      databaseLayer: layerDatabase,
      runEffectWorker: false,
      textGeneration: {
        generateThreadTitle,
        ...(options.generateTopics ? { generateThreadTopics: options.generateTopics } : {}),
      },
    },
  );
  const createdAt = "2026-06-20T00:00:00.000Z";
  const layerProject = Layer.effectDiscard(
    Effect.flatMap(ProjectStore.ProjectStoreV2, (projects) =>
      projects.apply({
        sequence: 0,
        eventId: EventId.make(`created:${projectId}`),
        aggregateKind: "project",
        aggregateId: projectId,
        occurredAt: createdAt,
        commandId: null,
        causationEventId: null,
        correlationId: null,
        metadata: {},
        type: "project.created",
        payload: {
          projectId,
          title: "Project",
          workspaceRoot: "/repo",
          defaultModelSelection: modelSelection,
          scripts: [],
          createdAt,
          updatedAt: createdAt,
        },
      }),
    ).pipe(Effect.orDie),
  ).pipe(Layer.provide(ProjectStore.layer.pipe(Layer.provide(layerDatabase))));
  return {
    layer: Layer.mergeAll(
      layerOrchestrator,
      layerProject,
      ProjectStore.layer.pipe(Layer.provide(layerDatabase)),
      EffectOutbox.layer.pipe(Layer.provide(layerDatabase)),
      layerDatabase,
    ),
    generateThreadTitle,
  };
}

function createThread(input: {
  readonly command: string;
  readonly thread: string;
  readonly worktreePath?: string;
}) {
  return Effect.gen(function* () {
    const threads = yield* ThreadManagement.ThreadManagementService;
    const threadId = ThreadId.make(input.thread);
    yield* threads.dispatch({
      type: "thread.create",
      commandId: CommandId.make(input.command),
      threadId,
      projectId,
      title: "Seed title",
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: input.worktreePath ?? null,
      createdBy: "user",
      creationSource: "web",
    });
    return threadId;
  });
}

function dispatchUserMessage(input: {
  readonly command: string;
  readonly threadId: ThreadId;
  readonly text: string;
  readonly attachments?: ReadonlyArray<ChatAttachment>;
}) {
  return Effect.gen(function* () {
    const threads = yield* ThreadManagement.ThreadManagementService;
    yield* threads.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make(input.command),
      threadId: input.threadId,
      messageId: MessageId.make(`${input.command}:message`),
      text: input.text,
      attachments: input.attachments ?? [],
      modelSelection,
      dispatchMode: { type: "defer_start" },
      createdBy: "user",
      creationSource: "web",
    });
  });
}

/** Records a settled source run with one exchange, as a provider turn would. */
function recordRun(input: {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly ordinal: number;
  readonly user: string;
  readonly assistant: string;
  readonly status?: "completed" | "rolled_back";
}) {
  return Effect.gen(function* () {
    const eventSink = yield* EventSink.EventSinkV2;
    const now = yield* DateTime.now;
    const providerThreadId = ProviderThreadId.make(`${input.threadId}:provider`);
    const message = (role: "user" | "assistant", text: string) =>
      messageUpdatedEvent(
        `${input.runId}:${role}`,
        makeMessage(input.threadId, MessageId.make(`${input.runId}:${role}`), now, {
          runId: input.runId,
          role,
          text,
          createdBy: "user",
          creationSource: "web",
        }),
      );
    yield* eventSink.write({
      events: [
        runEvent(
          `${input.runId}:created`,
          "run.created",
          makeRun(input.threadId, input.runId, now, {
            ordinal: input.ordinal,
            modelSelection,
            providerThreadId,
            userMessageId: MessageId.make(`${input.runId}:user`),
            status: input.status ?? "completed",
            completedAt: now,
          }),
        ),
        providerThreadUpdatedEvent(
          `${input.runId}:provider-thread`,
          makeProviderThread(input.threadId, providerThreadId, now, {
            driver: adapter.driver,
            nativeThreadRef: { driver: adapter.driver, nativeId: "native", strength: "strong" },
            lastRunOrdinal: input.ordinal,
          }),
        ),
        message("user", input.user),
        message("assistant", input.assistant),
      ],
    });
  });
}

function armRegeneration(input: { readonly command: string; readonly threadId: ThreadId }) {
  return Effect.gen(function* () {
    const threads = yield* ThreadManagement.ThreadManagementService;
    const requestId = CommandId.make(input.command);
    yield* threads.dispatch({
      type: "thread.metadata.update",
      commandId: requestId,
      threadId: input.threadId,
      regenerateTitle: true,
    });
    return requestId;
  });
}

/** Forks a source thread at its middle run, between a rolled-back run and later work. */
function forkSeededSource(prefix: string, sideChat = false, rollbackPriorRun = true) {
  return Effect.gen(function* () {
    const threads = yield* ThreadManagement.ThreadManagementService;
    const sourceThreadId = yield* createThread({
      command: `${prefix}:create`,
      thread: `${prefix}:source`,
    });
    yield* recordRun({
      threadId: sourceThreadId,
      runId: RunId.make(`${prefix}:run:0`),
      ordinal: 1,
      user: "Rolled back attempt",
      assistant: "Discarded.",
      status: rollbackPriorRun ? "rolled_back" : "completed",
    });
    yield* TestClock.adjust(1);
    const forkRunId = RunId.make(`${prefix}:run:1`);
    yield* recordRun({
      threadId: sourceThreadId,
      runId: forkRunId,
      ordinal: 2,
      user: "Move session storage from Redis to Postgres",
      assistant: "Sessions now persist in the Postgres sessions table.",
    });
    yield* recordRun({
      threadId: sourceThreadId,
      runId: RunId.make(`${prefix}:run:2`),
      ordinal: 3,
      user: "Later work the fork never saw",
      assistant: "Done.",
    });
    const forkThreadId = ThreadId.make(`${prefix}:target`);
    yield* threads.dispatch({
      type: "thread.fork",
      commandId: CommandId.make(`${prefix}:fork`),
      sourceThreadId,
      targetThreadId: forkThreadId,
      sourcePoint: { type: "run", runId: forkRunId },
      sideChat,
      createdBy: "user",
      creationSource: "web",
    });
    return { sourceThreadId, forkRunId, forkThreadId };
  });
}

describe("ThreadTitleRegenerationService", () => {
  it.effect("keeps a title set before the first message unless it is a placeholder", () =>
    Effect.gen(function* () {
      const seed = "work on this and pr to dev";
      const harness = makeHarness();
      yield* Effect.gen(function* () {
        const threads = yield* ThreadManagement.ThreadManagementService;
        const outbox = yield* EffectOutbox.EffectOutboxV2;
        // An MCP launch names the thread, or leaves a placeholder, and sends no message.
        for (const [key, title, titleRenamed, compactFirst, expectedTitle, generates] of [
          [
            "preset",
            "[API] #4821 - retry webhook deliveries after a timeout",
            false,
            false,
            undefined,
            false,
          ],
          ["placeholder", placeholderThreadTitle("Parent", 0), false, false, seed, true],
          ["named like a placeholder", "Release thread 2", true, false, undefined, false],
          ["named, then compacted", "Release notes", true, true, undefined, false],
          ["draft titled by its /compact", "/compact", false, true, seed, true],
          ["launch named /compact", "/compact", true, true, undefined, false],
        ] as const) {
          const threadId = ThreadId.make(`thread:title:${key}`);
          yield* threads.dispatch({
            type: "thread.create",
            commandId: CommandId.make(`command:title:${key}:create`),
            threadId,
            projectId,
            title,
            ...(titleRenamed ? { titleRenamed } : {}),
            modelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            createdBy: "agent",
            creationSource: "mcp",
          });
          if (compactFirst) {
            yield* threads.dispatch({
              type: "message.dispatch",
              commandId: CommandId.make(`command:title:${key}:compact`),
              threadId,
              messageId: MessageId.make(`command:title:${key}:compact:message`),
              text: "/compact",
              titleSeed: "/compact",
              attachments: [],
              modelSelection,
              dispatchMode: { type: "defer_start" },
              createdBy: "user",
              creationSource: "web",
            });
          }
          const requestId = CommandId.make(`command:title:${key}:message`);
          yield* threads.dispatch({
            type: "message.dispatch",
            commandId: requestId,
            threadId,
            messageId: MessageId.make(`command:title:${key}:message:message`),
            text: seed,
            titleSeed: seed,
            attachments: [],
            modelSelection,
            dispatchMode: { type: "defer_start" },
            createdBy: "user",
            creationSource: "web",
          });

          const settled = yield* threads.getThreadProjection(threadId);
          assert.equal(settled.thread.title, expectedTitle ?? title, key);
          assert.equal(
            (yield* outbox.listByCommandId(requestId)).some(
              (effect) => effect.request.type === "thread-title.generate",
            ),
            generates,
            key,
          );
        }
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect("arms and clears the regeneration marker through metadata commands", () =>
    Effect.gen(function* () {
      const harness = makeHarness();
      yield* Effect.gen(function* () {
        const threads = yield* ThreadManagement.ThreadManagementService;
        const outbox = yield* EffectOutbox.EffectOutboxV2;
        const threadId = yield* createThread({
          command: "command:title:arm:create",
          thread: "thread:title:arm",
        });

        const firstRequest = yield* armRegeneration({ command: "command:title:arm:1", threadId });
        const armed = yield* threads.getThreadProjection(threadId);
        assert.equal(armed.thread.titleRegeneration?.requestId, firstRequest);
        assert.deepEqual(
          (yield* outbox.listByCommandId(firstRequest)).map((effect) => effect.request),
          [{ type: "thread-title.generate", kind: { type: "regenerate" } }],
        );

        yield* threads.dispatch({
          type: "thread.metadata.update",
          commandId: CommandId.make("command:title:arm:abandon"),
          threadId,
          regenerateTitle: false,
        });
        const abandoned = yield* threads.getThreadProjection(threadId);
        assert.isNotOk(abandoned.thread.titleRegeneration);

        yield* armRegeneration({ command: "command:title:arm:2", threadId });
        yield* threads.dispatch({
          type: "thread.metadata.update",
          commandId: CommandId.make("command:title:arm:rename"),
          threadId,
          title: "Manual title",
        });
        const renamed = yield* threads.getThreadProjection(threadId);
        assert.equal(renamed.thread.title, "Manual title");
        assert.isNotOk(renamed.thread.titleRegeneration);
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  const topicLayer = (harness: ReturnType<typeof makeHarness>) =>
    Layer.mergeAll(
      harness.layer,
      ProviderRegistry.layerEmpty,
      ServerSettings.layerTest({
        textGenerators: {
          [ProviderInstanceId.make("fixture")]: {
            kind: "openaiCompatible",
            baseUrl: "https://example.invalid/v1",
            apiKey: "",
            enabled: true,
          },
        },
        threadTopicsEnabled: false,
        threadTopicModelSelection: {
          instanceId: ProviderInstanceId.make("fixture"),
          model: "topic-fixture",
        },
        threadTopicInstructions: "测试归类规则",
      }),
      ServerConfig.layerTest(process.cwd(), { prefix: "t3-topics-" }),
    ).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

  it("只统计基准后首次出现的主题，保留六轮间隔并排除回退", () => {
    const check = (sequence: string, baseline?: number) => {
      const runs = [...sequence].map((name, i) => ({
        id: RunId.make("run:" + i),
        ordinal: i + 1,
        status: name === "-" ? ("interrupted" as const) : ("completed" as const),
      }));
      const topics = [...new Set(sequence)].map((title) => ({
        title,
        runIds: runs.filter((_, i) => sequence[i] === title).map((r) => r.id),
      }));
      return titleReviewWindow(
        { topics, model: null, failedRunId: null },
        runs,
        baseline === undefined ? undefined : RunId.make("run:" + baseline),
      );
    };
    assert.isNull(check("ABBBB"));
    assert.isNull(check("ABABAB"));
    assert.isNull(check("AABBB-"));
    assert.lengthOf(check("AABBBB")!, 6);
    assert.lengthOf(check("AAABCD")!, 6);
    assert.isNull(check("AABBBBCCCCC", 5));
    assert.isNull(check("AABBBBBBBBBB", 5));
    assert.lengthOf(check("AABBBBCCCCCC", 5)!, 6);
    assert.equal(check("AABBBB", 9), "reset");
  });

  it.effect("只在新主线稳定后更新标题，保留手动命名并丢弃迟到的结果", () => {
    let topic = 1;
    let turn = 0;
    const harness = makeHarness({
      generateTopics: () =>
        Effect.succeed({
          assignments: [
            {
              turn,
              topic,
              title: topic === 1 ? "导出" : "图表配色",
            },
          ],
        }),
    });
    return Effect.gen(function* () {
      const service = yield* ThreadTopics.make;
      const threads = yield* ThreadManagement.ThreadManagementService;
      const sink = yield* EventSink.EventSinkV2;
      const settings = yield* ServerSettings.ServerSettingsService;
      yield* settings.updateSettings({
        threadTopicsEnabled: true,
        threadTitleInstructions: "只写中文主题",
      });
      const id = yield* createThread({ command: "review:create", thread: "thread:review" });
      const updates =
        yield* Queue.unbounded<Stream.Success<ReturnType<typeof service.subscribe>>>();
      yield* service.subscribe(id).pipe(
        Stream.runForEach((x) => Queue.offer(updates, x)),
        Effect.forkScoped,
      );
      yield* Queue.take(updates);
      const add = (nextTopic: number) =>
        Effect.gen(function* () {
          topic = nextTopic;
          turn++;
          yield* dispatchUserMessage({
            threadId: id,
            command: "review:message:" + turn,
            text: "测试正文" + turn,
          });
          const current = (yield* threads.getThreadRecords(id, ["runs"])).runs.at(-1)!;
          const now = yield* DateTime.now;
          yield* sink.write({
            events: [
              {
                id: EventId.make("review:finish:" + turn),
                type: "run.updated",
                threadId: id,
                runId: current.id,
                occurredAt: now,
                payload: { ...current, status: "completed", startedAt: now, completedAt: now },
              },
            ],
          });
          let next = yield* Queue.take(updates);
          while (next.busy) next = yield* Queue.take(updates);
          assert.isFalse(next.failed);
          return current.id;
        });
      for (const n of [1, 1, 2, 2, 2]) yield* add(n);
      assert.isEmpty(harness.generateThreadTitle.mock.calls);
      const changed = yield* threads.streamDomainEvents.pipe(
        Stream.filter(
          (e) => e.type === "thread.metadata-updated" && e.payload.title === "Generated title",
        ),
        Stream.runHead,
        Effect.forkScoped,
      );
      yield* add(2);
      yield* Fiber.join(changed);
      const call = harness.generateThreadTitle.mock.calls[0]?.[0];
      assert.isDefined(call);
      assert.include(call.message, '["图表配色",4]');
      assert.include(call.message, "测试正文6");
      assert.include(call.instructions, "只写中文主题");
      assert.equal(call.previousTitle, "Seed title");
      const latest = yield* add(2);
      yield* threads.dispatch({
        type: "thread.title.regeneration.complete",
        commandId: CommandId.make("review:older-run"),
        requestId: CommandId.make("review:old-request"),
        threadId: id,
        title: "上一轮的标题",
        topicReview: {
          runId: RunId.make("stale"),
          previousTitle: "Generated title",
          lastRequestId: null,
        },
      });
      const thread = (yield* threads.getThreadRecords(id, [])).thread;
      assert.equal(thread.title, "Generated title");
      assert.deepEqual(call.createdAt, thread.createdAt);
      assert.isNotOk(thread.titleRenamed);
      yield* settings.updateSettings({ autoUpdateThreadTitle: false });
      for (let i = 0; i < 6; i++) yield* add(3);
      assert.lengthOf(harness.generateThreadTitle.mock.calls, 1);
      yield* settings.updateSettings({ autoUpdateThreadTitle: true });
      yield* threads.dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make("review:rename"),
        threadId: id,
        title: "保留我的标题",
      });
      yield* threads.dispatch({
        type: "thread.title.regeneration.complete",
        commandId: CommandId.make("review:late"),
        requestId: CommandId.make("review:request"),
        threadId: id,
        title: "过期标题",
        topicReview: { runId: latest, previousTitle: thread.title, lastRequestId: null },
      });
      for (let i = 0; i < 6; i++) yield* add(4);
      assert.equal((yield* threads.getThreadRecords(id, [])).thread.title, "保留我的标题");
      assert.lengthOf(harness.generateThreadTitle.mock.calls, 1);
    }).pipe(Effect.provide(topicLayer(harness)));
  });

  it.effect(
    "classifies a run once, bounds history reads and preserves the directory on failed or cancelled rebuilds",
    () => {
      const prompts: string[] = [];
      const batches: number[][] = [];
      let afterRequest = Effect.void;
      let title = "文档导出";
      let invalid = false;
      const harness = makeHarness({
        generateTopics: ({ prompt, modelSelection: selection }) =>
          Effect.sync(() => {
            prompts.push(prompt);
            assert.equal(selection.model, "topic-fixture");
            return {
              assignments: (batches.shift() ?? [1]).map((turn) => ({
                turn,
                topic: invalid ? 99 : 1,
                title,
              })),
            };
          }).pipe(Effect.tap(() => afterRequest)),
      });
      return Effect.gen(function* () {
        const service = yield* ThreadTopics.make;
        const threads = yield* ThreadManagement.ThreadManagementService;
        const sink = yield* EventSink.EventSinkV2;
        const settings = yield* ServerSettings.ServerSettingsService;
        const id = yield* createThread({
          command: "topics:create",
          thread: "thread:topic-directory",
        });
        const updates =
          yield* Queue.unbounded<Stream.Success<ReturnType<typeof service.subscribe>>>();
        yield* service.subscribe(id).pipe(
          Stream.runForEach((x) => Queue.offer(updates, x)),
          Effect.forkScoped,
        );
        assert.isEmpty((yield* Queue.take(updates)).directory.topics);
        yield* dispatchUserMessage({
          threadId: id,
          command: "topics:message",
          text: "加快导出速度 <t3_context>private</t3_context>",
        });
        const run = (yield* threads.getThreadProjection(id)).runs[0]!;
        const finish = (key: string, current = run) =>
          Effect.gen(function* () {
            const now = yield* DateTime.now;
            yield* sink.write({
              events: [
                {
                  id: EventId.make(key),
                  type: "run.updated",
                  threadId: id,
                  runId: current.id,
                  occurredAt: now,
                  payload: { ...current, status: "completed", startedAt: now, completedAt: now },
                },
              ],
            });
          });
        const settled = Effect.gen(function* () {
          let next = yield* Queue.take(updates);
          while (next.busy) next = yield* Queue.take(updates);
          return next;
        });
        yield* finish("disabled");
        yield* settled;
        assert.isEmpty(prompts);
        yield* service.rebuild(id);
        assert.isFalse((yield* settled).failed);
        assert.isEmpty(prompts);
        yield* settings.updateSettings({
          threadTopicsEnabled: true,
          threadTopicModelSelection: { ...modelSelection, model: "topic-fixture" },
        });
        yield* finish("missing-provider");
        const skipped = yield* settled;
        assert.isFalse(skipped.failed);
        assert.isNull(skipped.directory.failedRunId);
        assert.isEmpty(prompts);
        yield* settings.updateSettings({
          threadTopicModelSelection: {
            instanceId: ProviderInstanceId.make("fixture"),
            model: "topic-fixture",
          },
        });
        yield* finish("enabled");
        const first = yield* settled;
        assert.isFalse(first.failed);
        assert.deepEqual(first.directory.topics, [{ title: "文档导出", runIds: [run.id] }]);
        assert.include(prompts[0], "测试归类规则");
        assert.include(prompts[0], "加快导出速度");
        assert.notInclude(prompts[0], "private");
        yield* finish("duplicate");
        yield* settled;
        const reopened = yield* Stream.runHead(service.subscribe(id));
        assert.deepEqual(Option.getOrThrow(reopened).directory, first.directory);
        assert.lengthOf(prompts, 1);
        invalid = true;
        assert.isTrue(yield* service.rebuild(id));
        const failed = yield* settled;
        assert.isTrue(failed.failed);
        assert.equal(failed.failureReason, "invalidOutput");
        assert.deepEqual(failed.directory, first.directory);
        invalid = false;
        yield* service.rebuild(id);
        assert.isFalse((yield* settled).failed);
        assert.lengthOf(prompts, 3);
        assert.equal((yield* threads.getThreadProjection(id)).thread.title, "Seed title");

        yield* settings.updateSettings({ threadTopicsEnabled: false });
        const addTurn = (ordinal: number) =>
          Effect.gen(function* () {
            yield* dispatchUserMessage({
              threadId: id,
              command: `topics:message:${ordinal}`,
              text: ordinal === 12 ? "/compact" : `导出第 ${ordinal} 页`,
            });
            const next = (yield* threads.getThreadRecords(id, ["runs"])).runs.at(-1)!;
            yield* finish(`topics:finish:${ordinal}`, next);
            return yield* settled;
          });
        for (let i = 2; i <= 26; i++) yield* addTurn(i);
        yield* settings.updateSettings({ threadTopicsEnabled: true });
        using reads = vi.spyOn(threads, "getThreadRecords");
        const readSizes = () =>
          reads.mock.calls.flatMap(([, , filter]) =>
            filter?.turnItemRunIds ? [filter.turnItemRunIds.length] : [],
          );
        const firstBatch = Array.from({ length: 25 }, (_, i) => i + 1).filter((n) => n !== 12);
        batches.push(firstBatch, [26]);
        yield* service.rebuild(id);
        const rebuilt = yield* settled;
        assert.isFalse(rebuilt.failed);
        assert.lengthOf(rebuilt.directory.topics[0]!.runIds, 25);
        assert.lengthOf(prompts, 5);
        assert.include(prompts.at(-1)!, '"previous":{"turn":25,');
        assert.deepEqual(readSizes(), [24, 2]);
        reads.mockClear();
        batches.push([27]);
        const appended = yield* addTurn(27);
        assert.lengthOf(appended.directory.topics[0]!.runIds, 26);
        assert.include(prompts.at(-1)!, '"previous":{"turn":26,');
        assert.deepEqual(readSizes(), [2]);
        invalid = true;
        batches.push([28], [28, 29]);
        assert.isTrue((yield* addTurn(28)).failed);
        invalid = false;
        const recovered = yield* addTurn(29);
        assert.isFalse(recovered.failed);
        assert.lengthOf(recovered.directory.topics[0]!.runIds, 28);
        assert.include(prompts.at(-1)!, '"previous":{"turn":27,');

        // 最后一批返回时修改规则，即使结果完整也不能覆盖原目录。
        title = "旧规则下的新标题";
        batches.push(firstBatch, [26, 27, 28, 29]);
        afterRequest = Effect.suspend(() =>
          batches.length
            ? Effect.void
            : settings
                .updateSettings({ threadTopicInstructions: "按文档类型分类" })
                .pipe(Effect.orDie, Effect.asVoid),
        );
        yield* service.rebuild(id);
        const changed = yield* settled;
        assert.isEmpty(batches);
        assert.isFalse(changed.failed);
        assert.deepEqual(changed.directory, recovered.directory);

        for (const change of [
          { threadTopicsEnabled: false },
          {
            threadTopicModelSelection: {
              instanceId: ProviderInstanceId.make("fixture"),
              model: "other",
            },
          },
        ]) {
          yield* settings.updateSettings({ threadTopicsEnabled: true });
          afterRequest = settings.updateSettings(change).pipe(Effect.orDie, Effect.asVoid);
          const before = prompts.length;
          batches.push(firstBatch);
          yield* service.rebuild(id);
          const stopped = yield* settled;
          assert.lengthOf(prompts, before + 1);
          assert.isFalse(stopped.failed);
          assert.deepEqual(stopped.directory, recovered.directory);
        }
      }).pipe(Effect.provide(topicLayer(harness)));
    },
  );

  it.effect("lands the regenerated title from the conversation digest", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-12-13T16:12:00Z"));
      const harness = makeHarness({
        generateTitle: () => Effect.succeed({ title: "Fresh title" }),
      });
      const fs = yield* FileSystem.FileSystem;
      const existingWorktree = yield* fs.makeTempDirectoryScoped({ prefix: "title-worktree-" });
      yield* Effect.gen(function* () {
        const threads = yield* ThreadManagement.ThreadManagementService;
        const titleRegeneration = yield* ThreadTitleRegeneration.ThreadTitleRegenerationService;
        const cases = [
          { name: "removed", worktreePath: "/repo-worktrees/removed-by-cleanup", cwd: "/repo" },
          { name: "existing", worktreePath: existingWorktree, cwd: existingWorktree },
        ];
        for (const [index, testCase] of cases.entries()) {
          const threadId = yield* createThread({
            command: `command:title:landing:${testCase.name}:create`,
            thread: `thread:title:landing:${testCase.name}`,
            worktreePath: testCase.worktreePath,
          });
          yield* dispatchUserMessage({
            command: `command:title:landing:${testCase.name}:message`,
            threadId,
            text: "Investigate the flaky login test",
          });
          const requestId = yield* armRegeneration({
            command: `command:title:landing:${testCase.name}:1`,
            threadId,
          });

          yield* titleRegeneration.execute({ threadId, requestId, kind: { type: "regenerate" } });

          const call = harness.generateThreadTitle.mock.calls[index]?.[0];
          assert.equal(call?.previousTitle, "Seed title");
          assert.equal(call?.cwd, testCase.cwd);
          assert.include(call?.message, "USER:\nInvestigate the flaky login test");
          const projection = yield* threads.getThreadProjection(threadId);
          assert.equal(projection.thread.title, "Fresh title");
          assert.include(call?.instructions, "MM/DD-HH");
          assert.deepEqual(call?.createdAt, projection.thread.createdAt);
          assert.isNotOk(projection.thread.titleRegeneration);
          assert.deepInclude(projection.thread.lastTitleRegeneration, {
            requestId,
            status: "renamed",
          });
        }
      }).pipe(Effect.provide(harness.layer));
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect.each([{ name: "its first message", followUp: true }])(
    "titles a fork with $name from the source history up to the fork point",
    ({ followUp }) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-12-13T05:12:00Z"));
        const harness = makeHarness();
        yield* Effect.gen(function* () {
          const threads = yield* ThreadManagement.ThreadManagementService;
          const titleRegeneration = yield* ThreadTitleRegeneration.ThreadTitleRegenerationService;
          const { forkThreadId } = yield* forkSeededSource("thread:title:fork");
          const requestId = CommandId.make("command:title:fork:request");
          const messageId = MessageId.make("command:title:fork:request:message");
          if (followUp) {
            yield* threads.dispatch({
              type: "message.dispatch",
              commandId: requestId,
              threadId: forkThreadId,
              messageId,
              text: "Try SQLite instead",
              titleSeed: "Try SQLite instead",
              attachments: [],
              modelSelection,
              dispatchMode: { type: "defer_start" },
              createdBy: "user",
              creationSource: "web",
            });
          } else {
            yield* armRegeneration({ command: requestId, threadId: forkThreadId });
          }

          yield* titleRegeneration.execute({
            threadId: forkThreadId,
            requestId,
            kind: followUp ? { type: "initial", messageId } : { type: "regenerate" },
          });

          const call = harness.generateThreadTitle.mock.calls[0]?.[0];
          assert.equal(call?.message, followUp ? "Try SQLite instead" : "");
          assert.equal(call?.forkSource?.title, "Seed title");
          assert.include(call?.forkSource?.history, "Move session storage from Redis to Postgres");
          assert.include(call?.forkSource?.history, "Sessions now persist in the Postgres");
          assert.notInclude(call?.forkSource?.history, "Later work the fork never saw");
          assert.notInclude(call?.forkSource?.history, "Rolled back attempt");
          const fork = yield* threads.getThreadRecords(forkThreadId, []);
          assert.equal(fork.thread.title, "Generated title");
          assert.deepEqual(call?.createdAt, fork.thread.createdAt);
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  it.effect("clears the marker and keeps the title when generation fails", () =>
    Effect.gen(function* () {
      const harness = makeHarness({
        generateTitle: () =>
          Effect.fail(
            new TextGenerationError({
              operation: "generateThreadTitle",
              detail:
                "Codex CLI command failed: OpenAI Codex\nuser\nConversation text\nmodel unavailable\n",
            }),
          ),
      });
      yield* Effect.gen(function* () {
        const threads = yield* ThreadManagement.ThreadManagementService;
        const titleRegeneration = yield* ThreadTitleRegeneration.ThreadTitleRegenerationService;
        const threadId = yield* createThread({
          command: "command:title:failure:create",
          thread: "thread:title:failure",
        });
        yield* dispatchUserMessage({
          command: "command:title:failure:message",
          threadId,
          text: "Some conversation",
        });
        const requestId = yield* armRegeneration({ command: "command:title:failure:1", threadId });

        yield* titleRegeneration.execute({ threadId, requestId, kind: { type: "regenerate" } });

        assert.equal(harness.generateThreadTitle.mock.calls.length, 1);
        const projection = yield* threads.getThreadProjection(threadId);
        assert.equal(projection.thread.title, "Seed title");
        assert.isNotOk(projection.thread.titleRegeneration);
        assert.deepInclude(projection.thread.lastTitleRegeneration, {
          requestId,
          status: "failed",
          message: "model unavailable",
        });
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect("keeps the title when the title model declines", () =>
    Effect.gen(function* () {
      const harness = makeHarness({
        generateTitle: () => Effect.succeed({ title: "Title withheld", declined: true }),
      });
      yield* Effect.gen(function* () {
        const threads = yield* ThreadManagement.ThreadManagementService;
        const titleRegeneration = yield* ThreadTitleRegeneration.ThreadTitleRegenerationService;
        const threadId = yield* createThread({
          command: "command:title:declined:create",
          thread: "thread:title:declined",
        });
        yield* dispatchUserMessage({
          command: "command:title:declined:message",
          threadId,
          text: "Some conversation",
        });
        const requestId = yield* armRegeneration({ command: "command:title:declined:1", threadId });

        yield* titleRegeneration.execute({ threadId, requestId, kind: { type: "regenerate" } });

        const { thread } = yield* threads.getThreadProjection(threadId);
        assert.deepEqual(
          { title: thread.title, status: thread.lastTitleRegeneration?.status },
          { title: "Seed title", status: "failed" },
        );
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect("retries an initial title after a transient failure", () =>
    Effect.gen(function* () {
      const harness = makeHarness({
        generateTitle: () =>
          Effect.fail(
            new TextGenerationError({
              operation: "generateThreadTitle",
              detail: "Codex CLI request timed out.",
            }),
          ),
      });
      yield* Effect.gen(function* () {
        const service = yield* ThreadTitleRegeneration.ThreadTitleRegenerationService;
        const threadId = yield* createThread({
          command: "command:title:timeout:create",
          thread: "thread:title:timeout",
        });
        yield* dispatchUserMessage({
          command: "command:title:timeout:message",
          threadId,
          text: "Fix the flaky login test",
        });
        const requestId = yield* armRegeneration({ command: "command:title:timeout", threadId });
        const messageId = MessageId.make("command:title:timeout:message:message");

        const fiber = yield* Effect.forkChild(
          service.execute({ threadId, requestId, kind: { type: "initial", messageId } }),
        );
        yield* TestClock.adjust("1 minute");
        yield* Fiber.join(fiber);

        assert.equal(harness.generateThreadTitle.mock.calls.length, 3);
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect("clears the initial title marker within a minute when the provider hangs", () =>
    Effect.gen(function* () {
      // Text generation runners give up on their own only after 180 seconds.
      const harness = makeHarness({
        generateTitle: () =>
          Effect.sleep("180 seconds").pipe(
            Effect.andThen(
              Effect.fail(
                new TextGenerationError({
                  operation: "generateThreadTitle",
                  detail: "Codex CLI request timed out.",
                }),
              ),
            ),
          ),
      });
      yield* Effect.gen(function* () {
        const threads = yield* ThreadManagement.ThreadManagementService;
        const service = yield* ThreadTitleRegeneration.ThreadTitleRegenerationService;
        const threadId = yield* createThread({
          command: "command:title:hang:create",
          thread: "thread:title:hang",
        });
        yield* dispatchUserMessage({
          command: "command:title:hang:message",
          threadId,
          text: "Fix the flaky login test",
        });
        const requestId = yield* armRegeneration({ command: "command:title:hang", threadId });
        const messageId = MessageId.make("command:title:hang:message:message");

        const fiber = yield* Effect.forkChild(
          service.execute({ threadId, requestId, kind: { type: "initial", messageId } }),
        );
        yield* TestClock.adjust("1 minute");
        const projection = yield* threads.getThreadProjection(threadId);
        yield* Fiber.interrupt(fiber);

        assert.isNotOk(projection.thread.titleRegeneration);
      }).pipe(Effect.provide(harness.layer));
    }),
  );
});
