import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { ChevronDownIcon, PinIcon, PlusIcon } from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { type DragEvent, memo, type ReactNode, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarProjectNote } from "./SidebarProjectNote";

const PROJECT_DRAG_TYPE = "application/x-t3-project-folder";

const FOLDER_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

const FOLDER_DOT_LABEL = {
  attention: msg({ context: "project folder status, read after its name" })`, needs you`,
  failed: msg({ context: "project folder status, read after its name" })`, failed`,
  unread: msg({ context: "project folder status, read after its name" })`, done`,
  working: msg({ context: "project folder status, read after its name" })`, working`,
} as const;

/** The folder's sidebar tree row; its thread rows name it as their parent. */
export function sidebarFolderRowId(projectKey: string) {
  return `folder:${projectKey}`;
}

/**
 * A project folder in the boring sidebar. It reads like a shelf header: a trailing
 * count and chevron, with the count only while closed and a status dot whenever hidden
 * threads need you.
 */
export const SidebarProjectFolderHeader = memo(function SidebarProjectFolderHeader(props: {
  group: SidebarProjectSnapshot;
  collapsed: boolean;
  hiddenThreads: readonly EnvironmentThreadShell[];
  onDragProject: ((key: string | null) => void) | undefined;
  draggedProject: SidebarProjectSnapshot | undefined;
  canChangePin: boolean;
  dropAfter: boolean;
  children: ReactNode;
  onDropProject: (group: SidebarProjectSnapshot) => Promise<void>;
  onToggle: (group: SidebarProjectSnapshot) => void;
  onNewThread: (group: SidebarProjectSnapshot) => void;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { group, collapsed, hiddenThreads } = props;
  const [edge, setEdge] = useState<"before" | "after" | null>(null);
  const row = useRef<HTMLLIElement>(null);
  const draggable = !!props.onDragProject && !group.isScratch;
  const changesPin = !group.archived && props.draggedProject?.pinned !== group.pinned;
  const canDrop =
    draggable &&
    props.draggedProject &&
    props.draggedProject.archived === group.archived &&
    (!changesPin || props.canChangePin);
  if (edge && !canDrop) setEdge(null);
  function previewDrop(event: DragEvent<HTMLLIElement>) {
    if (!canDrop || !event.dataTransfer.types.includes(PROJECT_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const header = props.draggedProject === group ? row.current?.getBoundingClientRect() : null;
    const after = header ? event.clientY >= header.top + header.height / 2 : props.dropAfter;
    setEdge(after ? "after" : "before");
  }
  const [cutOffName, setCutOffName] = useState<string | null>(null);
  const rowId = sidebarFolderRowId(group.projectKey);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const hasHiddenThreads = hiddenThreads.length > 0;
  const dot = hasHiddenThreads
    ? resolveSidebarFolderDot(
        hiddenThreads.map((thread) => ({
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(
            thread.lastVisitedAt,
            localLastVisitedAtById[
              scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
            ],
          ),
        })),
      )
    : null;
  const hasCount = collapsed && hiddenThreads.length > 0;
  const header = (
    <li
      ref={row}
      data-testid="sidebar-project-folder"
      className="group/project-folder relative list-none"
    >
      <button
        type="button"
        data-sidebar-row={rowId}
        data-project-folder={group.projectKey}
        aria-expanded={!collapsed}
        draggable={draggable}
        onDragStart={(event) => {
          event.dataTransfer.setData(PROJECT_DRAG_TYPE, "");
          event.dataTransfer.effectAllowed = "move";
          props.onDragProject?.(group.projectKey);
        }}
        onDragEnd={() => props.onDragProject?.(null)}
        onClick={() => props.onToggle(group)}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onContextMenu(
            group,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        className="flex h-7 w-full cursor-pointer [&[draggable=true]]:cursor-grab items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-thread-move-over:bg-sidebar-row-hover data-thread-move-over:ring-1 data-thread-move-over:ring-inset data-thread-move-over:ring-primary/70"
      >
        <ProjectFavicon
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="pointer-events-none size-4 shrink-0"
        />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <SharedTooltipTrigger
            render={
              <span
                ref={(name) => {
                  if (name === null) return;
                  return observeResize(name, () =>
                    setCutOffName(name.scrollWidth > name.clientWidth ? group.displayName : null),
                  );
                }}
                className="min-w-0 truncate text-sm font-medium text-sidebar-foreground/90"
                dir={textDirection(group.displayName)}
              />
            }
            label={group.displayName}
            align="start"
            disabled={cutOffName !== group.displayName}
          >
            {group.displayName}
          </SharedTooltipTrigger>
          {group.pinned ? (
            <SharedTooltipTrigger
              render={<span className="inline-flex shrink-0" />}
              label={gt`Pinned`}
            >
              <PinIcon
                role="img"
                aria-label={gt`Pinned`}
                className="size-3 fill-current text-sidebar-muted-foreground"
              />
            </SharedTooltipTrigger>
          ) : null}
        </span>
        {dot ? (
          <span className={cn("size-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[dot])}>
            <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>
          </span>
        ) : null}
        {/* 便签和新建按钮叠在行上，只在需要时给它们留出标题空间。 */}
        <span
          className={cn(
            "flex min-w-0 shrink-0 justify-end group-hover/project-folder:min-w-12 group-has-[[data-sidebar-action-for]:focus]/project-folder:min-w-12 group-has-[[data-note-visible]]/project-folder:min-w-12 pointer-coarse:min-w-14",
            !hasCount &&
              "-ml-2.5 group-hover/project-folder:ml-0 group-has-[[data-sidebar-action-for]:focus]/project-folder:ml-0 group-has-[[data-note-visible]]/project-folder:ml-0 pointer-coarse:ml-0",
          )}
        >
          {hasCount ? (
            <span className="text-xs tabular-nums text-sidebar-muted-foreground group-hover/project-folder:invisible group-has-[[data-sidebar-action-for]:focus]/project-folder:invisible pointer-coarse:invisible">
              {hiddenThreads.length}
            </span>
          ) : null}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
            collapsed && "-rotate-90",
          )}
        />
      </button>
      <SidebarProjectNote
        projectKey={group.projectKey}
        name={group.displayName}
        rowId={rowId}
        anchor={row}
      />
      {/* Sits over the count, which hides on hover or focus, and left of the chevron. */}
      <span className="absolute inset-y-0 right-6 flex items-center opacity-0 focus-within:opacity-100 group-hover/project-folder:opacity-100 pointer-coarse:opacity-100">
        <SharedTooltipTrigger
          render={
            <Button
              data-sidebar-action-for={rowId}
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`New thread in ${{ project: group.displayName }}`}
              onClick={() => props.onNewThread(group)}
            />
          }
          label={
            <>
              <T>
                New thread in <Var>{group.displayName}</Var>
              </T>
            </>
          }
        >
          <PlusIcon aria-hidden />
        </SharedTooltipTrigger>
      </span>
    </li>
  );
  const indicator =
    edge && canDrop ? (
      <li
        aria-hidden
        data-testid="sidebar-project-insertion"
        className="pointer-events-none relative z-10 mx-2 -mb-px h-0 list-none"
      >
        <span
          className={cn(
            "absolute inset-x-0 h-0.5 rounded-full bg-primary before:absolute before:top-1/2 before:size-1.5 before:-translate-y-1/2 before:rounded-full before:bg-primary",
            edge === "after" ? "top-px" : "-top-[3px]",
          )}
        >
          {changesPin ? (
            <span className="absolute right-0 top-1/2 -translate-y-1/2 rounded bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">
              {group.pinned ? gt`Pin project` : gt`Unpin project`}
            </span>
          ) : null}
        </span>
      </li>
    ) : null;
  return (
    <li
      className={cn(
        "relative mt-1 list-none first:mt-0",
        // 向插入侧延伸到组间空隙。命中区要在标题下层，否则 Chromium 会取消刚开始的拖动。
        canDrop && "before:absolute before:inset-y-0 before:-inset-x-1",
        canDrop && !props.dropAfter && "before:-top-[calc(var(--spacing)+1px)]",
        canDrop &&
          (props.dropAfter || props.draggedProject === group) &&
          "before:-bottom-[calc(var(--spacing)+1px)]",
      )}
      onDragEnter={previewDrop}
      onDragOver={previewDrop}
      onDragLeave={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setEdge(null);
      }}
      onDrop={(event) => {
        if (!canDrop || !event.dataTransfer.types.includes(PROJECT_DRAG_TYPE)) return;
        event.preventDefault();
        setEdge(null);
        void props.onDropProject(group);
      }}
    >
      <ul role="presentation" className="relative flex min-w-0 flex-col gap-px">
        {edge === "before" && indicator}
        {header}
        {props.children}
        {edge === "after" && indicator}
      </ul>
    </li>
  );
});
