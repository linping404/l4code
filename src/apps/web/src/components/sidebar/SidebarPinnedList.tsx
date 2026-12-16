import * as Schema from "effect/Schema";
import { type ReactNode, useId, useState } from "react";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useResizeDrag } from "~/hooks/useResizeDrag";
import { useViewportSize } from "~/hooks/useViewportSize";
import { observeResize } from "~/lib/observeResize";

const HEIGHT_KEY = "t3code:sidebar:pinned-height";
const Height = Schema.NullOr(Schema.Finite);
const MIN_HEIGHT = 48;

export function SidebarPinnedList(props: { label: string; sorting: boolean; children: ReactNode }) {
  const id = useId();
  const viewport = useViewportSize();
  const max = Math.max(MIN_HEIGHT, Math.floor(viewport.height * 0.6));
  const [savedHeight, saveHeight] = useLocalStorage(HEIGHT_KEY, null, Height);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(MIN_HEIGHT);
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(MIN_HEIGHT, value)));
  const height = dragHeight ?? savedHeight;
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
        data-testid="sidebar-pinned-list"
        ref={(node) => {
          if (node) return observeResize(node, () => setMeasuredHeight(node.clientHeight));
        }}
        className={
          props.sorting
            ? "flex flex-col gap-px"
            : "flex flex-col gap-px overflow-x-hidden overflow-y-auto overscroll-y-contain [scrollbar-width:thin] *:shrink-0"
        }
        style={
          props.sorting
            ? undefined
            : {
                height: height === null ? undefined : clamp(height),
                maxHeight: height === null ? Math.min(248, max) : max,
              }
        }
      >
        {props.children}
      </ul>
      {!props.sorting && (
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
            saveHeight(clamp(measuredHeight + (event.key === "ArrowDown" ? 16 : -16)));
          }}
        />
      )}
    </li>
  );
}
