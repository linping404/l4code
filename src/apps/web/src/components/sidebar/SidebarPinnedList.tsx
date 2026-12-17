import * as Schema from "effect/Schema";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useResizeDrag } from "~/hooks/useResizeDrag";
import { useViewportSize } from "~/hooks/useViewportSize";
import { observeResize } from "~/lib/observeResize";

const DEFAULT_VISIBLE_ROWS = 4;
const Height = Schema.NullOr(Schema.Finite);
const MIN_HEIGHT = 48;

export function SidebarPinnedList(props: {
  label: string;
  sorting: boolean;
  recent?: boolean;
  visibleThreadCount?: number;
  children: readonly ReactNode[];
}) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const viewport = useViewportSize();
  const max = Math.max(MIN_HEIGHT, Math.floor(viewport.height * 0.6));
  const [savedHeight, saveHeight] = useLocalStorage(
    props.recent ? "t3code:sidebar:recent-max-height" : "t3code:sidebar:pinned-max-height",
    null,
    Height,
  );
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(MIN_HEIGHT);
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(MIN_HEIGHT, value)));
  const canResize =
    !props.sorting && (props.visibleThreadCount ?? props.children.length) > DEFAULT_VISIBLE_ROWS;
  const height = canResize ? (dragHeight ?? savedHeight) : null;
  const auto = height === null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 会话标题换行和侧栏宽度都会改变前四行的实际总高度。
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || props.sorting) return;
    const rows =
      auto && canResize
        ? props.children.slice(0, DEFAULT_VISIBLE_ROWS).map((_, i) => node.children[i]!)
        : [];
    const measure = () => {
      if (rows.length) {
        const total = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
        // gap-px 在相邻两行之间各占 1px。
        node.style.setProperty("--sidebar-preview-height", `${total + rows.length - 1}px`);
      } else {
        node.style.removeProperty("--sidebar-preview-height");
      }
      setMeasuredHeight(node.clientHeight);
    };
    measure();
    return observeResize([node, ...rows], measure);
  }, [auto, canResize, props.children, props.sorting]);
  const drag = useResizeDrag<HTMLDivElement>(() => ({
    edge: "bottom",
    width: measuredHeight,
    bounds: { min: MIN_HEIGHT, max },
    cancelOnInterrupt: true,
    resize(value) {
      setDragHeight(value);
      return value;
    },
    cleanup: () => setDragHeight(null),
    finish(value, moved) {
      if (moved) saveHeight(clamp(value));
    },
  }));

  // 跨分区拖动时放开裁剪，让原有排序逻辑能测量和移动整行。
  return (
    <li className="list-none">
      <ul
        id={id}
        role="presentation"
        data-sidebar-pinned-viewport
        data-testid={props.recent ? "sidebar-recent-list" : "sidebar-pinned-list"}
        ref={list}
        className={
          props.sorting
            ? "flex flex-col gap-px"
            : "flex flex-col gap-px overflow-x-hidden overflow-y-auto overscroll-y-contain [scrollbar-width:thin] *:shrink-0"
        }
        style={
          props.sorting
            ? undefined
            : {
                maxHeight: auto
                  ? `min(var(--sidebar-preview-height, ${max}px), ${max}px)`
                  : clamp(height),
              }
        }
      >
        {props.children}
      </ul>
      {canResize && (
        <div
          ref={drag.ref}
          role="separator"
          aria-label={props.label}
          aria-orientation="horizontal"
          aria-controls={id}
          aria-valuemin={MIN_HEIGHT}
          aria-valuemax={max}
          aria-valuenow={measuredHeight}
          tabIndex={0}
          data-thread-selection-safe
          className="flex h-4 cursor-row-resize touch-none items-center justify-center rounded-sm outline-none select-none after:h-1 after:w-12 after:rounded-full after:bg-sidebar-foreground/20 hover:after:bg-sidebar-foreground/40 focus-visible:after:bg-primary active:after:bg-primary any-pointer-coarse:h-6"
          onPointerDown={drag.onPointerDown}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          onPointerCancel={drag.onPointerCancel}
          onLostPointerCapture={drag.onLostPointerCapture}
          onDoubleClick={() => saveHeight(null)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            event.stopPropagation();
            const current = list.current?.clientHeight ?? measuredHeight;
            saveHeight(clamp(current + (event.key === "ArrowDown" ? 16 : -16)));
          }}
        />
      )}
    </li>
  );
}
