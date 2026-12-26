import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CircleAlertIcon, CircleCheckIcon, ListXIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { cn } from "~/lib/utils";
import {
  animateSidebarLayoutChanges,
  sidebarMarkerId,
  type SidebarListMarker,
} from "../Sidebar.logic";
import { SIDEBAR_SORTABLE_DRAG_DISABLED } from "./SidebarThreadRow";

function SortableSidebarMarker(props: {
  marker: SidebarListMarker;
  className?: string;
  children?: ReactNode;
  revealOverflow?: boolean;
  "data-testid"?: string;
}) {
  const { node, setNodeRef, transform, transition } = useSortable({
    id: sidebarMarkerId(props.marker),
    disabled: SIDEBAR_SORTABLE_DRAG_DISABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the projected drop box inside the scroll viewport as drag transforms move it
  useLayoutEffect(() => {
    if (props.revealOverflow && transform?.y !== undefined) {
      node.current?.firstElementChild?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [node, props.revealOverflow, transform?.y]);
  return (
    <li
      ref={setNodeRef}
      data-thread-selection-safe
      data-testid={props["data-testid"]}
      className={cn("list-none", props.className)}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: props.marker.endsWith("-placeholder") ? "none" : transition,
        visibility: transform?.scaleY === 0 ? "hidden" : undefined,
      }}
    >
      {props.children}
    </li>
  );
}

export function SidebarSectionPlaceholder(props: {
  marker: "active-placeholder" | "settled-placeholder";
  label: string;
  showHint: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className="relative mx-0.5 -mb-px h-0"
      // Revealing on every drag scrolls the list out from under the pointer.
      revealOverflow={
        props.marker === "settled-placeholder" && props.showHint && props.isDropTarget
      }
    >
      {props.showHint ? (
        <div
          className={cn(
            "absolute inset-x-0 top-0 flex h-9 items-center justify-center rounded-md border border-dashed border-sidebar-foreground/25 text-xs text-sidebar-foreground/80",
            props.isDropTarget && "border-primary/40 bg-primary/5 text-primary",
          )}
        >
          {props.label}
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarDragBoundary(props: {
  marker: "pinned-header" | "pinned-divider";
  label: string;
  visible: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn("pointer-events-none relative mx-0.5 -mb-px", props.visible ? "h-6" : "h-0")}
    >
      {props.visible ? (
        <div className="sidebar-drag-boundary-label absolute inset-x-2 top-1 flex h-4 items-center gap-2">
          <span
            className={cn(
              "shrink-0 text-xs font-medium",
              props.isDropTarget ? "text-primary" : "text-sidebar-foreground/80",
            )}
          >
            {props.label}
          </span>
          <span
            aria-hidden
            className={cn(
              "h-px flex-1",
              props.isDropTarget ? "bg-primary/50" : "bg-sidebar-foreground/25",
            )}
          />
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarClearPinsButton(props: {
  recent?: boolean;
  label: string;
  disabled: boolean;
  onClear: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  return (
    <SharedTooltipTrigger
      label={props.label}
      render={
        <button
          type="button"
          data-sidebar-action-for={props.recent ? "shelf:recent" : "shelf:pinned"}
          aria-label={props.label}
          disabled={pending || props.disabled}
          onClick={() => {
            setPending(true);
            void props.onClear().finally(() => setPending(false));
          }}
          className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70 disabled:pointer-events-none disabled:opacity-50"
        />
      }
    >
      <ListXIcon aria-hidden className="size-3" />
      <T context="clear a sidebar thread section">Clear</T>
    </SharedTooltipTrigger>
  );
}

type ShelfSummary = {
  threads: readonly EnvironmentThreadShell[];
  onOpen: (ref: ReturnType<typeof scopeThreadRef>) => void;
};

function ShelfStatusButtons({ threads, onOpen, shelf }: ShelfSummary & { shelf: string }) {
  const gt = useGT();
  const visits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const attention: EnvironmentThreadShell[] = [];
  const unread: EnvironmentThreadShell[] = [];
  for (const thread of threads) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const lastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, visits[key]);
    const status = resolveThreadListRowStatus({ ...thread, lastVisitedAt });
    if (status === "approval" || status === "input") attention.push(thread);
    else if (
      status === "ready" &&
      hasUnseenCompletion({ latestRun: thread.latestRun, lastVisitedAt })
    )
      unread.push(thread);
  }
  const button = (rows: EnvironmentThreadShell[], label: string, strong: boolean) => {
    const first = rows[0];
    if (!first) return null;
    const Icon = strong ? CircleAlertIcon : CircleCheckIcon;
    return (
      <SharedTooltipTrigger
        label={label}
        render={
          <button
            type="button"
            data-sidebar-action-for={`shelf:${shelf}`}
            data-testid={`sidebar-${shelf}-${strong ? "attention" : "unread"}`}
            aria-label={`${label} ${rows.length}`}
            className={cn(
              "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1 text-xs tabular-nums hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
              strong ? "text-warning-foreground" : "text-success-foreground",
            )}
            onClick={() => onOpen(scopeThreadRef(first.environmentId, first.id))}
          />
        }
      >
        <Icon aria-hidden className="size-3.5" />
        {rows.length}
      </SharedTooltipTrigger>
    );
  };
  return (
    <>
      {button(attention, gt`Waiting for approval or input`, true)}
      {button(unread, gt`Unread completions`, false)}
    </>
  );
}

export function SidebarSectionHeader(props: {
  summary?: ShelfSummary;
  marker:
    | "recent-header"
    | "pinned-header"
    | "working-header"
    | "snoozed-header"
    | "starred-header"
    | "settled-header";
  label: string;
  action?: ReactNode;
  /** A muted trailing count. */
  count: number;
  className?: string;
  dragging?: boolean;
  isDropTarget?: boolean;
  toggle: { expanded: boolean; onToggle: () => void };
}) {
  const shelf = props.marker.slice(0, -"-header".length);
  const className = cn("relative mx-0.5", props.action && "flex items-center", props.className);
  const content = (
    <>
      <CollapsibleSectionHeader
        size="sm"
        variant={shelf === "pinned" || shelf === "recent" ? "inline" : "default"}
        data-sidebar-row={props.count > 0 ? `shelf:${shelf}` : undefined}
        onClick={props.count > 0 ? props.toggle.onToggle : undefined}
        expanded={props.count > 0 ? props.toggle.expanded : undefined}
        tone={props.isDropTarget ? "accent" : props.dragging ? "emphasized" : "muted"}
        data-testid={props.count > 0 ? `sidebar-${shelf}-shelf-toggle` : undefined}
        accessory={
          props.summary ? true : <span className="font-normal tabular-nums">{props.count}</span>
        }
      >
        {props.label}
      </CollapsibleSectionHeader>
      {props.summary && (
        <>
          <ShelfStatusButtons {...props.summary} shelf={shelf} />
          <span className="px-2 text-xs text-sidebar-muted-foreground tabular-nums">
            {props.count}
          </span>
        </>
      )}
      {props.action}
    </>
  );
  return props.marker === "recent-header" || props.marker === "starred-header" ? (
    <li className={className} data-thread-selection-safe data-testid={`sidebar-${props.marker}`}>
      {content}
    </li>
  ) : (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={className}
    >
      {content}
    </SortableSidebarMarker>
  );
}
