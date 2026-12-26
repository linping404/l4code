import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  presentThreadShell,
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { type ArchivedSnapshotEntry } from "@t3tools/client-runtime/state/threads";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { isThreadStarred } from "@t3tools/contracts/threadTags";
import { type ContextMenuSource } from "@t3tools/contracts/ipc";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { ArchiveIcon, StarIcon } from "lucide-react";
import { memo } from "react";
import { T, useGT } from "gt-react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { cn } from "../../lib/utils";
import { useEnvironmentScope } from "../../state/session";
import { ProjectFavicon } from "../ProjectFavicon";
import { RelativeTime } from "../RelativeTime";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function ThreadStarControl(props: {
  starred: boolean;
  placement: "end" | "search" | "other";
  onToggle: () => void;
}) {
  const gt = useGT();
  const label = props.starred ? gt`Remove from starred` : gt`Star thread`;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          data-thread-star={props.starred ? "true" : undefined}
          aria-label={label}
          aria-pressed={props.starred}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            props.onToggle();
          }}
          className={cn(
            "group/star inline-flex shrink-0 cursor-pointer items-center justify-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            props.starred
              ? "text-warning-foreground/85 hover:text-warning-foreground"
              : "text-muted-foreground/65 hover:text-foreground",
            // 只向外侧借用留白，避免与左边「搞定」的点击区域重叠。
            props.placement === "end" ? "size-[24px] -me-[6px]" : "-m-1 rounded-sm p-1",
            // 移出布局以释放图标和间距，保留 Tab 聚焦入口。
            (!props.starred || props.placement === "other") &&
              "pointer-events-none absolute opacity-0",
            "group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:static group-any-hover/sidebar-row:opacity-100",
            "group-any-hover/search-result:pointer-events-auto group-any-hover/search-result:static group-any-hover/search-result:opacity-100",
            "focus-visible:pointer-events-auto focus-visible:static focus-visible:opacity-100",
            "[@media(any-hover:none)]:pointer-events-auto [@media(any-hover:none)]:static [@media(any-hover:none)]:opacity-100",
          )}
        />
      }
      label={label}
    >
      <StarIcon aria-hidden className={cn("size-3 shrink-0", props.starred && "fill-current")} />
    </SharedTooltipTrigger>
  );
}

function starredSortTimestampMs(thread: EnvironmentThreadShell): number {
  const raw =
    resolveThreadActivityTimestamp(thread) ??
    thread.archivedAt ??
    thread.updatedAt ??
    thread.createdAt;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function collectStarredThreads(input: {
  readonly liveThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly archivedSnapshots: ReadonlyArray<ArchivedSnapshotEntry>;
  readonly scopedProjectKeys: ReadonlySet<string> | null;
}): ReadonlyArray<EnvironmentThreadShell> {
  const byKey = new Map<string, EnvironmentThreadShell>();
  const matchesScope = (thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">) =>
    input.scopedProjectKeys === null ||
    input.scopedProjectKeys.has(`${thread.environmentId}:${thread.projectId}`);

  for (const thread of input.liveThreads) {
    if (
      thread.archivedAt !== null ||
      !isListedThreadLineage(thread.lineage) ||
      !isThreadStarred(thread.tags) ||
      !matchesScope(thread)
    ) {
      continue;
    }
    byKey.set(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)), thread);
  }

  for (const { environmentId, snapshot } of input.archivedSnapshots) {
    for (const rawThread of snapshot.threads) {
      if (!isListedThreadLineage(rawThread.lineage) || !isThreadStarred(rawThread.tags)) {
        continue;
      }
      if (
        input.scopedProjectKeys !== null &&
        !input.scopedProjectKeys.has(`${environmentId}:${rawThread.projectId}`)
      ) {
        continue;
      }
      const key = scopedThreadKey(scopeThreadRef(environmentId, rawThread.id));
      if (byKey.has(key)) continue;
      byKey.set(key, presentThreadShell(environmentId, rawThread));
    }
  }

  return [...byKey.values()].toSorted(
    (left, right) =>
      starredSortTimestampMs(right) - starredSortTimestampMs(left) ||
      right.id.localeCompare(left.id),
  );
}

export const SidebarArchivedStarredRow = memo(function SidebarArchivedStarredRow(props: {
  thread: EnvironmentThreadShell;
  isActive: boolean;
  project: EnvironmentProject | null;
  projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
  projectDisplayName: string | null;
  onOpenArchived: (threadRef: ScopedThreadRef) => void;
  onUnstar: (threadRef: ScopedThreadRef) => void;
  onContextMenu: (
    thread: EnvironmentThreadShell,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const { thread } = props;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const rowId = `:starred:${scopedThreadKey(threadRef)}`;
  const archivedLabel = gt({ context: "sidebar badge" })`Archived`;
  const openLabel = props.projectDisplayName
    ? `${thread.title}, ${archivedLabel}, ${props.projectDisplayName}`
    : `${thread.title}, ${archivedLabel}`;

  return (
    <li className="list-none" data-sidebar-section="starred">
      <div
        role="button"
        tabIndex={0}
        data-sidebar-row={rowId}
        data-sidebar-parent="shelf:starred"
        data-testid="sidebar-row-archived-starred"
        data-active={props.isActive ? "true" : undefined}
        aria-current={props.isActive ? "page" : undefined}
        aria-label={openLabel}
        onClick={() => props.onOpenArchived(threadRef)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          props.onOpenArchived(threadRef);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onContextMenu(
            thread,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        className={cn(
          "group/sidebar-row group/v2-row relative flex h-7 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          props.isActive
            ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
            : "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
        )}
      >
        <span
          className={cn(
            "flex shrink-0 items-center transition-opacity",
            props.isActive
              ? "opacity-100 grayscale-0"
              : "opacity-50 grayscale group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0",
          )}
        >
          {props.project ? (
            <ProjectFavicon
              project={props.project}
              {...(props.projectIconFallbacks
                ? { fallbackProjects: props.projectIconFallbacks }
                : {})}
              className="size-4"
            />
          ) : (
            <ArchiveIcon aria-hidden className="size-3.5 text-muted-foreground" />
          )}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            props.isActive
              ? "font-medium text-sidebar-foreground"
              : "font-normal text-secondary-label/80 group-hover/sidebar-row:text-foreground",
          )}
        >
          {thread.title}
        </span>
        <span className="shrink-0 rounded bg-muted/70 px-1 py-0.5 text-2xs leading-none text-muted-foreground">
          <T context="sidebar badge">Archived</T>
        </span>
        <span className="shrink-0 text-xs text-muted-foreground/55 tabular-nums">
          <RelativeTime timestamp={thread.archivedAt ?? thread.updatedAt ?? thread.createdAt} />
        </span>
        {canOperate ? (
          <ThreadStarControl starred placement="end" onToggle={() => props.onUnstar(threadRef)} />
        ) : null}
      </div>
    </li>
  );
});
