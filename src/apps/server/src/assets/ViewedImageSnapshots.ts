// oxlint-disable effecttsgo/node-builtin-import -- lstat、目录项类型和独占临时文件用于隔离快照，避免跟随链接清理其他文件。
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import { viewedImagePreviewPath } from "@t3tools/shared/mediaPreview";
import { isNetworkPath } from "@t3tools/shared/path";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";

import { makeIsServerInternalPath } from "../auth/serverInternalPaths.ts";
import { ServerConfig } from "../config.ts";
import { SAFE_IMAGE_FILE_EXTENSIONS } from "../imageMime.ts";
import { ProjectStoreV2 } from "../orchestration-v2/ProjectStore.ts";
import { ProjectionStoreV2 } from "../orchestration-v2/ProjectionStore.ts";
import { toHostDrivePath } from "../workspace/hostDrivePath.ts";
import {
  mediaFileRevision,
  openMediaFile,
  readMediaFileHeader,
  realPathWithoutNativeResolver,
  statMediaFile,
} from "./MediaFile.ts";

const lifetime = 30 * 24 * 60 * 60 * 1000;
const maxBytes = 25 * 1024 * 1024;
const key = (value: string) =>
  NodeCrypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
const directoryKey = /^[a-f0-9]{32}$/;
const snapshotFile = /^[a-f0-9]{32}\.[a-z0-9]+$/;

class SnapshotError extends Schema.TaggedError<SnapshotError>()("SnapshotError", {
  cause: Schema.Defect(),
}) {}

const disk = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new SnapshotError({ cause }) });

// 只操作专用目录的直接子项。即使会话 ID、原文件名含路径分隔符，也不会用作磁盘路径。
const fileKey = (source: string) => {
  const resolved = NodePath.resolve(source);
  return key(resolved) + NodePath.extname(resolved).toLowerCase();
};

function missing(error: NodeJS.ErrnoException) {
  if (error.code !== "ENOENT") throw error;
  return null;
}

async function directory(parent: string, name: string, create = false) {
  const folder = NodePath.join(parent, name);
  if (create) {
    await NodeFSP.mkdir(folder, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
  }
  return (await NodeFSP.lstat(folder).catch(missing))?.isDirectory() ? folder : null;
}

export class ViewedImageSnapshots extends Context.Reference<{
  readonly capture: (threadId: ThreadId, source: string) => Effect.Effect<void>;
  readonly find: (
    threadId: ThreadId,
    source: string,
  ) => Effect.Effect<{ filePath: string; device: string; inode: string; expiresAt: number } | null>;
  readonly purge: (threadId: ThreadId) => Effect.Effect<void, SnapshotError>;
  readonly sweep: Effect.Effect<void>;
}>("t3/ViewedImageSnapshots", {
  defaultValue: () => ({
    capture: () => Effect.void,
    find: () => Effect.succeed(null),
    purge: () => Effect.void,
    sweep: Effect.void,
  }),
}) {}

export const make = Effect.fn("ViewedImageSnapshots.make")(function* (
  workspace: (id: ThreadId) => Effect.Effect<string | null, SnapshotError>,
) {
  const { stateDir } = yield* ServerConfig;
  const internal = yield* makeIsServerInternalPath;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const locks = yield* KeyedLock.make<string>();
  const folderFor = async (id: string, create = false) => {
    const root = await directory(stateDir, "viewed-images", create);
    return root && directory(root, id, create);
  };
  const capture = Effect.fn("ViewedImageSnapshots.copy")(function* (
    threadId: ThreadId,
    source: string,
  ) {
    const raw = viewedImagePreviewPath(source);
    if (!raw || isNetworkPath(raw)) return;
    const root = yield* workspace(threadId);
    if (!root) return;
    const local = /^file:/i.test(raw)
      ? yield* disk(async () => {
          const url = new URL(raw);
          return url.host ? null : NodeURL.fileURLToPath(url);
        })
      : yield* toHostDrivePath(raw).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        );
    if (!local || isNetworkPath(local)) return;
    const requested = NodePath.resolve(root, local);
    if (
      isNetworkPath(requested) ||
      !SAFE_IMAGE_FILE_EXTENSIONS.has(NodePath.extname(requested).toLowerCase())
    )
      return;
    const path = yield* realPathWithoutNativeResolver(requested);
    if (
      !path ||
      isNetworkPath(path) ||
      (yield* internal(path)) ||
      !SAFE_IMAGE_FILE_EXTENSIONS.has(NodePath.extname(path).toLowerCase())
    )
      return;
    const file = yield* openMediaFile(path);
    if (!file || file.info.size <= 0n || file.info.size > BigInt(maxBytes)) return;
    const bytes = yield* readMediaFileHeader(path, file, Number(file.info.size));
    if (
      bytes.length !== Number(file.info.size) ||
      mediaFileRevision(yield* statMediaFile(path, file)) !== mediaFileRevision(file.info)
    )
      return;
    const now = (yield* Clock.currentTimeMillis) / 1000;
    yield* disk(async () => {
      const folder = await folderFor(key(threadId), true);
      if (!folder) return;
      const temp = NodePath.join(folder, key(NodeCrypto.randomUUID()) + ".part");
      try {
        await NodeFSP.writeFile(temp, bytes, { flag: "wx", mode: 0o600 });
        await NodeFSP.utimes(temp, now, now);
        await NodeFSP.rename(temp, NodePath.join(folder, fileKey(requested)));
      } finally {
        await NodeFSP.rm(temp, { force: true });
      }
    });
  }, Effect.scoped);

  const find = Effect.fn("ViewedImageSnapshots.find")(function* (
    threadId: ThreadId,
    source: string,
  ) {
    if (
      !SAFE_IMAGE_FILE_EXTENSIONS.has(NodePath.extname(source).toLowerCase()) ||
      isNetworkPath(source)
    )
      return null;
    const now = yield* Clock.currentTimeMillis;
    return yield* disk(async () => {
      const folder = await folderFor(key(threadId));
      if (!folder) return null;
      const path = NodePath.join(folder, fileKey(source));
      const info = await NodeFSP.lstat(path, { bigint: true }).catch(missing);
      if (!info?.isFile() || Number(info.mtimeMs) + lifetime <= now) return null;
      return {
        filePath: path,
        device: String(info.dev),
        inode: String(info.ino),
        expiresAt: Number(info.mtimeMs) + lifetime,
      };
    }).pipe(Effect.orElseSucceed(() => null));
  });

  const clean = (id: string, now?: number) =>
    locks.withLock(
      id,
      disk(async () => {
        const folder = await folderFor(id);
        if (!folder) return;
        let empty = true;
        for (const entry of await NodeFSP.readdir(folder, { withFileTypes: true })) {
          if (!entry.isFile() || !snapshotFile.test(entry.name)) {
            empty = false;
            continue;
          }
          const path = NodePath.join(folder, entry.name);
          if (
            now !== undefined &&
            !entry.name.endsWith(".part") &&
            (await NodeFSP.lstat(path)).mtimeMs + lifetime > now
          ) {
            empty = false;
            continue;
          }
          await NodeFSP.unlink(path);
        }
        if (empty) await NodeFSP.rmdir(folder);
      }),
    );
  const sweep = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const ids = yield* disk(async () => {
      const root = await directory(stateDir, "viewed-images");
      return root ? (await NodeFSP.readdir(root)).filter((name) => directoryKey.test(name)) : [];
    });
    yield* Effect.forEach(
      ids,
      (id) => clean(id, now).pipe(Effect.catch(() => Effect.logWarning("清理会话图片快照失败"))),
      { discard: true },
    );
  }).pipe(Effect.catch(() => Effect.logWarning("读取会话图片快照目录失败")));
  return ViewedImageSnapshots.of({
    capture: Effect.fn("ViewedImageSnapshots.capture")((threadId, source) =>
      locks
        .withLock(key(threadId), capture(threadId, source))
        .pipe(Effect.catch(() => Effect.logWarning("保存会话图片快照失败"))),
    ),
    find,
    purge: Effect.fn("ViewedImageSnapshots.purge")((threadId) => clean(key(threadId))),
    sweep,
  });
});

export const layer = Layer.effect(
  ViewedImageSnapshots,
  Effect.gen(function* () {
    const threads = yield* ProjectionStoreV2;
    const projects = yield* ProjectStoreV2;
    return yield* make(
      Effect.fn("ViewedImageSnapshots.workspace")(
        function* (id: ThreadId) {
          const thread = yield* threads.findThread(id);
          if (!thread || thread.deletedAt !== null) return null;
          return (
            thread.worktreePath ??
            Option.getOrNull(yield* projects.get(thread.projectId))?.workspaceRoot ??
            null
          );
        },
        Effect.mapError((cause) => new SnapshotError({ cause })),
      ),
    );
  }),
);
