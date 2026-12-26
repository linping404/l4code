import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ThreadTopicDirectory } from "@t3tools/contracts/orchestrationV2";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { normalizeFileMetadataPath } from "@t3tools/shared/path";
import { classifyChangedFile } from "@t3tools/shared/changedFileKind";

type Worktree = VcsStatusResult["workingTree"];
type Checkpoint = Pick<
  ThreadStructure["checkpoints"][number],
  "runId" | "scopeId" | "appRunOrdinal" | "status" | "conversationOnly"
> & {
  readonly files: readonly { readonly path: string }[];
};
type Scope = Pick<ThreadStructure["checkpointScopes"][number], "id" | "cwd" | "repositoryPath">;
const FILE_LIMIT = 15;
const LINE_LIMIT = 800;

export function largeWorktree(tree: Worktree) {
  return (
    (tree.fileCount ?? tree.files.length) >= FILE_LIMIT ||
    tree.insertions + tree.deletions >= LINE_LIMIT
  );
}

export interface CommitWindow {
  readonly scope: string;
  readonly ordinal: number;
  readonly after: ReadonlyMap<string, number>;
}

// 文件从 Git 改动列表消失后，再次出现时不继承上一次的主题。部分提交不影响其他文件。
export function observeDirtyPaths(
  previous: CommitWindow | null,
  scope: string,
  ordinal: number,
  status: VcsStatusResult,
): CommitWindow | null {
  const tree = status.workingTree;
  if (status.hasWorkingTreeChanges && tree.filesOmitted) return previous;
  const files = status.hasWorkingTreeChanges ? tree.files : [];
  const sameScope = previous?.scope === scope;
  if (
    sameScope &&
    previous.ordinal === ordinal &&
    previous.after.size === files.length &&
    files.every(({ path }) => previous.after.has(path))
  )
    return previous;
  const after = new Map<string, number>();
  for (const { path } of files) {
    after.set(
      path,
      sameScope ? (previous.after.get(path) ?? previous.ordinal) : previous ? ordinal : 0,
    );
  }
  return { scope, ordinal, after };
}

// 快照和 Git 状态中的路径都相对仓库根目录。只匹配同一工作目录的主仓库。
export function pendingEditRuns(
  after: ReadonlyMap<string, number>,
  cwd: string,
  scopes: readonly Scope[],
  checkpoints: readonly Checkpoint[],
) {
  const folder = normalizeFileMetadataPath(cwd);
  const roots = new Set(
    scopes
      .filter((scope) => !scope.repositoryPath && normalizeFileMetadataPath(scope.cwd) === folder)
      .map((scope) => scope.id),
  );
  const owners = new Map<string, { ordinal: number; runId: RunId }>();
  for (const checkpoint of checkpoints) {
    const { runId, appRunOrdinal: ordinal } = checkpoint;
    if (
      !runId ||
      ordinal === null ||
      checkpoint.status !== "ready" ||
      checkpoint.conversationOnly ||
      !roots.has(checkpoint.scopeId)
    )
      continue;
    for (const { path } of checkpoint.files) {
      const floor = after.get(path);
      if (floor === undefined || (owners.get(path)?.ordinal ?? floor) >= ordinal) continue;
      // 尚未归类的新轮次也占用该路径，避免把同一个文件算回旧主题。
      owners.set(path, { ordinal, runId });
    }
  }
  return new Set(Array.from(owners.values(), (owner) => owner.runId));
}

export function enoughPendingWork(
  runs: ReadonlySet<RunId>,
  topics: ThreadTopicDirectory["topics"],
  history: readonly Pick<ThreadStructure["runs"][number], "id" | "status">[],
) {
  const completed = new Set<RunId>();
  for (const run of history) {
    if (run.status !== "completed" || !runs.has(run.id)) continue;
    completed.add(run.id);
    if (completed.size >= 6) return true;
  }
  let count = 0;
  for (const topic of topics) {
    if (topic.runIds.some((id) => completed.has(id)) && ++count >= 3) return true;
  }
  return false;
}

export function commitReminderDue(
  tree: Worktree,
  cwd: string,
  projection: ThreadStructure | null,
  topics: ThreadTopicDirectory["topics"],
  window: CommitWindow | null,
) {
  if (tree.filesOmitted) return false;
  const after = new Map<string, number>();
  let lines = 0;
  for (const file of tree.files) {
    if (classifyChangedFile(file.path) === "generated") continue;
    lines += file.insertions + file.deletions;
    after.set(file.path, window?.after.get(file.path) ?? 0);
    if (after.size >= FILE_LIMIT || lines >= LINE_LIMIT) return true;
  }
  if (!projection || !after.size) return false;
  const runs = pendingEditRuns(after, cwd, projection.checkpointScopes, projection.checkpoints);
  return runs.size >= 3 && enoughPendingWork(runs, topics, projection.runs);
}
