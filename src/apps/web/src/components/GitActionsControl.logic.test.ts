import { CheckpointScopeId, RunId } from "@t3tools/contracts/baseSchemas";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import { resolveAutoFeatureBranchName } from "@t3tools/shared/git";
import { assert, describe, it } from "vite-plus/test";
import {
  commitReminderDue,
  enoughPendingWork,
  observeDirtyPaths,
  pendingEditRuns,
} from "./commitReminder";
import {
  buildMenuItems,
  requiresDefaultBranchConfirmation,
  resolveChangesTotals,
  resolveLiveThreadBranchUpdate,
  resolveQuickAction,
  getMenuActionDisabledReason,
} from "./GitActionsControl.logic";

function status(overrides: Partial<VcsStatusResult> = {}): VcsStatusResult {
  return {
    isRepo: true,
    hasPrimaryRemote: true,
    isDefaultRef: false,
    refName: "feature/test",
    hasWorkingTreeChanges: false,
    workingTree: {
      files: [],
      insertions: 0,
      deletions: 0,
    },
    hasUpstream: true,
    aheadCount: 0,
    behindCount: 0,
    pr: null,
    ...overrides,
  };
}

function pushDisabledReason(gitStatus: VcsStatusResult): string | null {
  const item = buildMenuItems(gitStatus, false).find((menuItem) => menuItem.id === "push");
  assert.isDefined(item);
  return getMenuActionDisabledReason({ item, gitStatus, isBusy: false, hasPrimaryRemote: true });
}

describe("when: ref is clean, ahead, and has an open PR", () => {
  it("resolveQuickAction prefers push", () => {
    const quick = resolveQuickAction(
      status({
        aheadCount: 3,
        pr: {
          number: 13,
          title: "Open PR",
          url: "https://example.com/pr/13",
          baseRef: "main",
          headRef: "feature/test",
          state: "open",
        },
      }),
      false,
    );
    assert.deepInclude(quick, { kind: "run_action", action: "push", label: "Push" });
  });
});

describe("when: ref is clean, up to date, and has no open PR", () => {
  it("enables create PR when synced with upstream but ahead of default, even with local changes", () => {
    const syncedFeature = status({
      aheadCount: 0,
      behindCount: 0,
      aheadOfDefaultCount: 1,
      pr: null,
    });

    const quick = resolveQuickAction(syncedFeature, false);
    assert.deepInclude(quick, {
      label: "Create PR",
      disabled: false,
      kind: "run_action",
      action: "create_pr",
    });

    const items = buildMenuItems(syncedFeature, false);
    assert.equal(items.find((item) => item.id === "pr")?.disabled, false);

    const dirtyFeature = { ...syncedFeature, hasWorkingTreeChanges: true };
    assert.equal(
      buildMenuItems(dirtyFeature, false).find((item) => item.id === "pr")?.disabled,
      false,
    );
    assert.equal(pushDisabledReason(dirtyFeature), "No local commits to push.");
  });
});

describe("when: on default ref without open PR", () => {
  it("resolveQuickAction returns commit and push when local changes exist", () => {
    const quick = resolveQuickAction(
      status({ refName: "main", hasWorkingTreeChanges: true }),
      false,
      true,
    );
    assert.deepInclude(quick, {
      kind: "run_action",
      action: "commit_push",
      label: "Commit & push",
      disabled: false,
    });
  });
});

describe("when: local changes are behind upstream", () => {
  it("keeps the commit action available without pushing, with or without an open PR", () => {
    const behind = status({ hasWorkingTreeChanges: true, behindCount: 2 });
    const commit = {
      label: "Commit",
      disabled: false,
      kind: "run_action",
      action: "commit",
    } as const;
    assert.deepEqual(resolveQuickAction(behind, false), commit);
    assert.equal(
      pushDisabledReason({ ...behind, aheadCount: 1 }),
      "Branch is behind upstream. Pull/rebase before pushing.",
    );
    assert.deepEqual(
      resolveQuickAction(
        {
          ...behind,
          pr: {
            number: 13,
            title: "Open PR",
            url: "https://example.com/pr/13",
            baseRef: "main",
            headRef: "feature/test",
            state: "open",
          },
        },
        false,
      ),
      commit,
    );
  });
});

describe("when: ref has no upstream configured", () => {
  it("resolveQuickAction runs push and create PR when no upstream and commits are ahead", () => {
    const quick = resolveQuickAction(
      status({
        hasUpstream: false,
        aheadCount: 2,
        pr: null,
      }),
      false,
    );
    assert.deepInclude(quick, {
      kind: "run_action",
      action: "create_pr",
      label: "Push & create PR",
      disabled: false,
    });
  });

  it("resolveQuickAction publishes when no origin remote exists", () => {
    const quick = resolveQuickAction(
      status({
        hasUpstream: false,
        aheadCount: 2,
        pr: null,
      }),
      false,
      false,
      false,
    );
    assert.deepEqual(quick, {
      kind: "open_publish",
      label: "Publish repository",
      disabled: false,
    });
  });

  it("avoids push and PR actions when tracking a local branch with no remote", () => {
    const localTracking = status({ hasPrimaryRemote: false, hasUpstream: true, aheadCount: 1 });
    assert.deepEqual(
      buildMenuItems(localTracking, false, false).map((item) => item.id),
      ["commit"],
    );
    assert.deepEqual(
      resolveQuickAction({ ...localTracking, hasWorkingTreeChanges: true }, false, false, false),
      { kind: "run_action", action: "commit", label: "Commit", disabled: false },
    );
    const publish = { kind: "open_publish", label: "Publish repository", disabled: false };
    assert.deepEqual(resolveQuickAction(localTracking, false, false, false), publish);
    assert.deepEqual(
      resolveQuickAction(
        { ...localTracking, aheadCount: 0, aheadOfDefaultCount: 1 },
        false,
        false,
        false,
      ),
      publish,
    );
  });
});

describe("requiresDefaultBranchConfirmation", () => {
  it("requires confirmation for push actions on default ref", () => {
    assert.isFalse(requiresDefaultBranchConfirmation("commit", true));
    assert.isTrue(requiresDefaultBranchConfirmation("push", true));
    assert.isTrue(requiresDefaultBranchConfirmation("create_pr", true));
    assert.isTrue(requiresDefaultBranchConfirmation("commit_push", true));
    assert.isTrue(requiresDefaultBranchConfirmation("commit_push_pr", true));
    assert.isFalse(requiresDefaultBranchConfirmation("commit_push", false));
    assert.isFalse(requiresDefaultBranchConfirmation("push", false));
  });
});

describe("resolveLiveThreadBranchUpdate", () => {
  it("returns a branch update when live git status differs from stored thread metadata", () => {
    const update = resolveLiveThreadBranchUpdate({
      threadBranch: "feature/old-ref",
      gitStatus: status({ refName: "effect-atom" }),
    });

    assert.deepEqual(update, {
      branch: "effect-atom",
    });
  });
});

describe("resolveAutoFeatureBranchName", () => {
  it("increments suffix when the preferred ref name already exists", () => {
    const ref = resolveAutoFeatureBranchName(
      ["main", "feature/fix-toast-copy", "feature/fix-toast-copy-2"],
      "fix toast copy",
    );
    assert.equal(ref, "feature/fix-toast-copy-3");
  });
});

describe("commit reminder", () => {
  const cwd = "/repo/app";
  const scopeId = CheckpointScopeId.make("root");
  const scopes = [{ id: scopeId, cwd }];
  const paths = ["app/a.ts", "app/b.ts", "app/c.ts"];
  const ids = Array.from({ length: 6 }, (_, i) => RunId.make("r" + i));
  const completed = ids.map((id) => ({ id, status: "completed" as const }));
  const topics = ids.map((id) => ({ title: "same title", runIds: [id] }));
  const checkpoints = paths.map((path, index) => ({
    runId: ids[index]!,
    appRunOrdinal: index + 1,
    scopeId,
    status: "ready" as const,
    files: [{ path }],
  }));
  function edited(names: string[], lines = 1) {
    return status({
      hasWorkingTreeChanges: names.length > 0,
      workingTree: {
        files: names.map((path) => ({ path, insertions: lines - 1, deletions: 1 })),
        insertions: names.length * (lines - 1),
        deletions: names.length,
      },
      branchChanges: { baseRef: "main", insertions: 1500, deletions: 300 },
    });
  }

  it("uses current non-generated files and lines only", () => {
    const due = (tree: VcsStatusResult["workingTree"]) =>
      commitReminderDue(tree, cwd, null, [], null);
    assert.isFalse(due(edited(["file"], 799).workingTree));
    assert.isTrue(due(edited(["file"], 800).workingTree));
    assert.isFalse(due(edited(["pnpm-lock.yaml"], 1200).workingTree));
    assert.isTrue(due(edited(Array.from({ length: 15 }, (_, i) => "file" + i)).workingTree));
    assert.isFalse(due({ ...edited(["file"], 800).workingTree, filesOmitted: true }));
  });

  it("keeps only the latest edit per dirty path even if its topic is not assigned yet", () => {
    const dirty = observeDirtyPaths(null, "main", 3, edited(paths))!;
    const runs = pendingEditRuns(dirty.after, cwd, scopes, checkpoints);
    assert.isTrue(enoughPendingWork(runs, topics, completed));
    assert.isFalse(enoughPendingWork(runs, [{ title: "one", runIds: ids }], completed));
    const newer = { ...checkpoints[0]!, runId: ids[3]!, appRunOrdinal: 4 };
    const assigned = pendingEditRuns(dirty.after, cwd, scopes, [newer, ...checkpoints]);
    assert.notInclude(Array.from(assigned), ids[0]);
    assert.isFalse(enoughPendingWork(assigned, topics.slice(0, 3), completed));
    assert.isFalse(enoughPendingWork(assigned, topics, completed.slice(0, 3)));
  });

  it("drops committed paths without losing other edits, and never revives a cleaned path", () => {
    const initial = observeDirtyPaths(null, "main", 3, edited(paths))!;
    const partial = observeDirtyPaths(initial, "main", 3, edited(paths.slice(1)))!;
    const restored = observeDirtyPaths(partial, "main", 3, edited(paths))!;
    for (const window of [partial, restored]) {
      assert.deepEqual(
        [...pendingEditRuns(window.after, cwd, scopes, checkpoints)],
        ids.slice(1, 3),
      );
    }
    const clean = observeDirtyPaths(initial, "main", 3, status());
    const again = observeDirtyPaths(clean, "main", 3, edited(paths))!;
    const switched = observeDirtyPaths(initial, "other", 3, edited(paths))!;
    for (const window of [again, switched]) {
      assert.equal(pendingEditRuns(window.after, cwd, scopes, checkpoints).size, 0);
    }
  });

  it("excludes incomplete, stale, conversation and other repository snapshots", () => {
    const dirty = observeDirtyPaths(null, "main", 3, edited(paths))!;
    const runs = pendingEditRuns(dirty.after, cwd, scopes, [
      { ...checkpoints[0]!, status: "missing" },
      { ...checkpoints[1]!, status: "stale" },
      { ...checkpoints[2]!, conversationOnly: true },
      { ...checkpoints[0]!, scopeId: CheckpointScopeId.make("other") },
    ]);
    assert.equal(runs.size, 0);
    assert.equal(pendingEditRuns(dirty.after, "/another", scopes, checkpoints).size, 0);
    assert.equal(
      pendingEditRuns(
        dirty.after,
        cwd,
        [{ id: scopeId, cwd, repositoryPath: "/child" }],
        checkpoints,
      ).size,
      0,
    );
  });

  it("counts six completed edit runs without topics, regardless of elapsed time", () => {
    const history = completed.map((run) => ({
      ...run,
      requestedAt: { epochMilliseconds: 0 },
      completedAt: { epochMilliseconds: 7_200_000 },
    }));
    assert.isFalse(enoughPendingWork(new Set(ids.slice(1)), [], history));
    assert.isFalse(
      enoughPendingWork(
        new Set(ids),
        [],
        [...history.slice(1), { id: ids[0]!, status: "running" }],
      ),
    );
    assert.isTrue(enoughPendingWork(new Set(ids), [], history));
  });
});

describe("resolveChangesTotals", () => {
  it("omits the file breakdown when workingTree.files are omitted and no branch preview is cached", () => {
    assert.deepEqual(
      resolveChangesTotals(
        status({
          workingTree: {
            files: [],
            filesOmitted: true,
            fileCount: 3,
            insertions: 7,
            deletions: 2,
          },
        }),
      ),
      { insertions: 7, deletions: 2, baseRef: null, breakdown: null },
    );
  });
});
