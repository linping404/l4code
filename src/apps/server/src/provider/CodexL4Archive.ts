import type * as CodexClient from "effect-codex-app-server/client";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

function isUnder(path: Path.Path, parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(".." + path.sep) &&
    !path.isAbsolute(relative)
  );
}

export const archiveCodexIfUnchanged = Effect.fn("archiveCodexIfUnchanged")(function* (
  client: Pick<CodexClient.CodexAppServerClient["Service"], "request">,
  input: {
    readonly nativeId: string;
    readonly actualHome: string;
    readonly expectedHome: string;
    /** The direct home shared by an optional auth overlay. */
    readonly sharedHome: string;
    readonly lastTurnId: string;
    readonly archivedAt: string;
  },
  stillCurrent: Effect.Effect<boolean, Error>,
) {
  const path = yield* Path.Path;
  // Codex may return Windows paths with the extended-length prefix.
  const codexPath = (value: string) =>
    path.normalize(
      path.sep === "\\"
        ? value.replace(/^\\\\\?\\UNC\\/iu, "\\\\").replace(/^\\\\\?\\/u, "")
        : value,
    );
  const actualHome = codexPath(input.actualHome);
  const expectedHome = codexPath(input.expectedHome);
  const archivedAt = DateTime.make(input.archivedAt);
  if (
    !path.isAbsolute(actualHome) ||
    !path.isAbsolute(expectedHome) ||
    path.relative(actualHome, expectedHome) !== "" ||
    Option.isNone(archivedAt)
  ) {
    return;
  }
  const cutoff = DateTime.toEpochMillis(archivedAt.value);
  const threadId = input.nativeId;
  const { thread } = yield* client.request("thread/read", { threadId, includeTurns: false });
  if (
    thread.id !== threadId ||
    thread.ephemeral ||
    thread.status.type !== "notLoaded" ||
    thread.path == null ||
    !path.isAbsolute(thread.path) ||
    Math.max(thread.updatedAt, thread.recencyAt ?? thread.updatedAt) * 1000 > cutoff
  ) {
    return;
  }
  const rollout = codexPath(thread.path);
  // Archived rollouts are outside "sessions", so retries become a no-op.
  if (
    ![actualHome, codexPath(input.sharedHome)].some((root) =>
      isUnder(path, path.join(root, "sessions"), rollout),
    )
  ) {
    return;
  }
  const { data } = yield* client.request("thread/turns/list", {
    threadId,
    limit: 1,
    sortDirection: "desc",
    itemsView: "summary",
  });
  const lastTurn = data[0];
  if (lastTurn?.id !== input.lastTurnId || lastTurn.status === "inProgress") return;
  if (!(yield* stillCurrent)) return;
  // A separate app-server leaves Codex's cross-process writer lock in force.
  yield* client.request("thread/archive", { threadId });
});
