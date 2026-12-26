import { RunId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { type TextGenerationFailureReason } from "@t3tools/contracts/git";
import { ThreadTopicDirectory } from "@t3tools/contracts/orchestrationV2";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveThreadTopicModelSelection } from "@t3tools/shared/serverSettings";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { ServerConfig } from "../config.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { forkParked } from "../serverActivation.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { TextGeneration, textGenerationFailureReason } from "../textGeneration/TextGeneration.ts";
import { ProjectStoreV2 } from "./ProjectStore.ts";
import { ThreadManagementService } from "./ThreadManagementService.ts";
import {
  type TopicInput,
  applyClassification,
  emptyDirectory,
  topicInputs,
  topicPrompt,
} from "./threadTopicClassification.ts";
import { makeTitleReview, titleReviewWindow } from "./threadTitleReview.ts";

const stored = Schema.fromJsonString(
  Schema.Struct({
    ...ThreadTopicDirectory.fields,
    titleReviewRunId: Schema.optional(RunId),
  }),
);
const decode = Schema.decodeEffect(stored);
const encode = Schema.encodeEffect(stored);
const AUTO_WINDOW = 10;
const REBUILD_BATCH = 24;

export const make = Effect.gen(function* () {
  const threads = yield* ThreadManagementService;
  const projects = yield* ProjectStoreV2;
  const settings = yield* ServerSettingsService;
  const providers = yield* ProviderRegistry;
  const generator = yield* TextGeneration;
  const reviewTitle = yield* makeTitleReview;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest;
  const config = yield* ServerConfig;
  const scope = yield* Effect.scope;
  const locks = yield* KeyedLock.make<ThreadId>();
  const changes = yield* PubSub.unbounded<{ id: ThreadId; busy: boolean }>();
  const busy = new Set<ThreadId>();
  const manual = new Set<ThreadId>();
  const failures = new Map<ThreadId, TextGenerationFailureReason>();
  const file = (id: ThreadId) =>
    digest
      .digest(Digest.sha256, new TextEncoder().encode(id))
      .pipe(
        Effect.map((hash) =>
          path.join(config.stateDir, "thread-topics", Hex.encode(hash) + ".json"),
        ),
      );
  const read = Effect.fn("ThreadTopics.read")(function* (id: ThreadId) {
    const filePath = yield* file(id);
    return yield* fs.readFileString(filePath).pipe(
      Effect.matchEffect({
        onFailure: (error) =>
          error.reason._tag === "NotFound" ? Effect.succeed(emptyDirectory) : Effect.fail(error),
        onSuccess: decode,
      }),
    );
  });
  const save = Effect.fn("ThreadTopics.save")(function* (
    id: ThreadId,
    directory: typeof stored.Type,
  ) {
    yield* writeFileStringAtomically({
      filePath: yield* file(id),
      contents: yield* encode(directory),
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
    );
  });
  const publish = (id: ThreadId) =>
    PubSub.publish(changes, { id, busy: busy.has(id) }).pipe(Effect.asVoid);
  const subscribe = (id: ThreadId) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(changes);
        const snapshot = (inProgress: boolean) =>
          read(id).pipe(
            Effect.match({
              onFailure: () => ({
                directory: emptyDirectory,
                busy: inProgress,
                failed: true,
                failureReason: "unknown" as const,
              }),
              onSuccess: (directory) => ({
                directory,
                busy: inProgress,
                failed: failures.has(id) || directory.failedRunId !== null,
                failureReason: failures.get(id) ?? directory.failureReason,
              }),
            }),
          );
        return Stream.concat(
          Stream.fromEffect(snapshot(busy.has(id))),
          Stream.fromSubscription(subscription).pipe(
            Stream.filter((changed) => changed.id === id),
            Stream.mapEffect((changed) => snapshot(changed.busy)),
          ),
        );
      }),
    );

  const organize = Effect.fn("ThreadTopics.organize")(function* (
    id: ThreadId,
    target: RunId | null,
  ) {
    const { thread, runs } = yield* threads.getThreadRecords(id, ["runs"]);
    if (thread.deletedAt || thread.lineage.relationshipToParent === "subagent") return;
    const readOptions = Effect.gen(function* () {
      const preferences = resolveProjectSettings(
        yield* settings.getSettings,
        thread.projectId,
      ).settings;
      if (!preferences.threadTopicsEnabled) return null;
      const modelSelection = resolveThreadTopicModelSelection(
        preferences,
        yield* providers.getProviders,
        thread.projectId,
      );
      return modelSelection
        ? { modelSelection, instructions: preferences.threadTopicInstructions }
        : null;
    });
    const options = yield* readOptions;
    if (!options) return;
    const { modelSelection, instructions } = options;
    const old: typeof stored.Type = target ? yield* read(id) : emptyDirectory;
    if (target && (old.failedRunId === target || old.topics.some((t) => t.runIds.includes(target))))
      return;
    const ended = runs
      .filter(
        (r) => r.status === "completed" || r.status === "interrupted" || r.status === "failed",
      )
      .toSorted((a, b) => a.ordinal - b.ordinal);
    const last = target ? ended.findIndex((r) => r.id === target) : ended.length - 1;
    if (last < 0) return;
    const valid = new Set(ended.map((r) => r.id));
    let directory: ThreadTopicDirectory = target
      ? {
          ...old,
          topics: old.topics
            .map((t) => ({ ...t, runIds: t.runIds.filter((r) => valid.has(r)) }))
            .filter((t) => t.runIds.length),
        }
      : emptyDirectory;
    const assigned = new Set(directory.topics.flatMap((t) => t.runIds));
    // 自动整理只需上一个已归类的轮次作上下文，保留原有的补漏范围。
    const window = target ? ended.slice(Math.max(0, last - AUTO_WINDOW), last + 1) : ended;
    const previous = target ? window.findLastIndex((r) => assigned.has(r.id)) : -1;
    const inputs: TopicInput[] = [];
    // 只跨批保留摘要。过滤掉命令等无正文的轮次后再组批，避免增加模型请求。
    for (let i = Math.max(0, previous); i < window.length; i += REBUILD_BATCH) {
      const batch = window.slice(i, i + REBUILD_BATCH);
      const { turnItems } = yield* threads.getThreadRecords(id, ["turnItems"], {
        turnItemRunIds: batch.map((r) => r.id),
        turnItemTypes: ["user_message", "assistant_message"],
        turnItemStatuses: ["completed"],
      });
      inputs.push(...topicInputs(batch, turnItems));
    }
    if (!inputs.length || (target && inputs.at(-1)?.id !== target)) return;

    const start = target
      ? Math.max(inputs.findLastIndex((t) => assigned.has(t.id)) + 1, inputs.length - AUTO_WINDOW)
      : 0;
    busy.add(id);
    yield* publish(id);
    const classify = Effect.gen(function* () {
      const project = yield* projects.get(thread.projectId);
      if (Option.isNone(project)) return "unknown" as const;
      for (let i = start; i < inputs.length; i += REBUILD_BATCH) {
        // 手动重整可能持续多轮请求。设置变更后停止发送，整份目录仍沿用上次成功的结果。
        if (!target && !Equal.equals(options, yield* readOptions)) return "cancelled" as const;
        const batch = inputs.slice(i, i + REBUILD_BATCH);
        const result = yield* generator
          .generateThreadTopics({
            cwd: project.value.workspaceRoot,
            projectId: thread.projectId,
            modelSelection,
            prompt: topicPrompt(directory, inputs[i - 1], batch, instructions),
          })
          .pipe(Effect.timeout("90 seconds"));
        const updated = applyClassification(directory, batch, result, modelSelection.model);
        if (!updated) return "invalidOutput" as const;
        directory = updated;
      }
      return null;
    });
    const failureReason = yield* classify.pipe(
      Effect.catch((error) => Effect.succeed(textGenerationFailureReason(error))),
    );
    if (failureReason === "cancelled") return;
    if (failureReason) {
      failures.set(id, failureReason);
      if (target) yield* save(id, { ...old, failedRunId: target, failureReason });
      yield* Effect.logWarning("thread topics classification failed", {
        threadId: id,
        model: modelSelection.model,
        failureReason,
      });
      return;
    }
    if (!target && !Equal.equals(options, yield* readOptions)) return;
    const baseline = old.titleReviewRunId;
    const latest = ended.findLast((r) => r.status === "completed");
    const canReview =
      target &&
      target === latest?.id &&
      last === ended.length - 1 &&
      !thread.titleRenamed &&
      !thread.titleRegeneration &&
      !thread.archivedAt &&
      !thread.settledAt &&
      resolveProjectSettings(yield* settings.getSettings, thread.projectId).settings
        .autoUpdateThreadTitle;
    const review = canReview ? titleReviewWindow(directory, ended, baseline) : null;
    // 重整只建立基准。先持久化判断位置，保留原标题、超时和重启都不会重复请求。
    const titleReviewRunId =
      !target || review === "reset"
        ? ended.findLast(
            (run) =>
              run.status === "completed" && directory.topics.some((t) => t.runIds.includes(run.id)),
          )?.id
        : review
          ? target
          : baseline;
    yield* save(id, { ...directory, titleReviewRunId });
    failures.delete(id);
    if (target && review && review !== "reset") {
      yield* reviewTitle(thread, directory, review, target).pipe(
        Effect.catchCause(() => Effect.logWarning("thread title review failed", { threadId: id })),
        Effect.forkIn(scope),
      );
    }
  });

  const enqueue = (id: ThreadId, target: RunId | null, remove = false) =>
    locks
      .withLock(
        id,
        Effect.gen(function* () {
          if (remove) {
            yield* fs.remove(yield* file(id), { force: true });
            failures.delete(id);
          } else {
            yield* organize(id, target);
          }
        }).pipe(
          Effect.catchCause(() => {
            failures.set(id, "unknown");
            return Effect.logWarning("thread topics unavailable", { threadId: id });
          }),
          Effect.ensuring(
            Effect.suspend(() => {
              busy.delete(id);
              if (!target && !remove) manual.delete(id);
              return publish(id);
            }),
          ),
        ),
      )
      .pipe(Effect.forkIn(scope, { startImmediately: true }), Effect.asVoid);

  const rebuild = Effect.fn("ThreadTopics.rebuild")(function* (id: ThreadId) {
    if (manual.has(id) || busy.has(id)) return false;
    manual.add(id);
    yield* enqueue(id, null);
    return true;
  });

  yield* forkParked(
    Stream.runForEach(threads.streamDomainEvents, (event) => {
      if (event.type === "thread.deleted") return enqueue(event.threadId, null, true);
      if (
        event.type !== "run.updated" ||
        event.payload.delegatedTaskId ||
        event.payload.delegatedCompletion
      )
        return Effect.void;
      const status = event.payload.status;
      return status === "completed" || status === "interrupted" || status === "failed"
        ? enqueue(event.threadId, event.payload.id)
        : Effect.void;
    }),
  );
  return { subscribe, rebuild };
});

export class ThreadTopics extends Context.Service<ThreadTopics, Effect.Success<typeof make>>()(
  "t3/orchestration-v2/ThreadTopics",
) {}
export const layer = Layer.effect(ThreadTopics, make);
