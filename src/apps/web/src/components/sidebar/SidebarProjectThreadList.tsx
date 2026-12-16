import { PROJECT_FOLDER_PREVIEW_COUNT } from "@t3tools/client-runtime/state/thread-list";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { observeResize } from "~/lib/observeResize";
import { ScrollArea } from "../ui/scroll-area";

const gapHeight = PROJECT_FOLDER_PREVIEW_COUNT - 1;
const compactHeight = `calc(var(--spacing) * 7 * ${PROJECT_FOLDER_PREVIEW_COUNT} + ${gapHeight}px)`;

export function SidebarProjectThreadList(props: {
  expanded: boolean;
  multiline: boolean;
  children: readonly ReactNode[];
}) {
  const { expanded, multiline, children } = props;
  const list = useRef<HTMLUListElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 多行模式下部分会话没有第二行，按前六条实际高度限高。
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || expanded || !multiline) return;
    const rows = children.slice(0, PROJECT_FOLDER_PREVIEW_COUNT).map((_, i) => node.children[i]!);
    const measure = () => {
      const height = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
      node.closest("li")?.style.setProperty("--folder-height", `${height + gapHeight}px`);
    };
    measure();
    return observeResize(rows, measure);
  }, [children, expanded, multiline]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 收起后只定位组内当前会话，保留外层侧栏位置。
  useLayoutEffect(() => {
    if (expanded) return;
    const node = list.current;
    const active = node?.querySelector<HTMLElement>('[data-sidebar-row][aria-current="page"]');
    const viewport = node?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (active && viewport) {
      const bottom =
        active.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom;
      if (bottom > 0) viewport.scrollTop += bottom;
    }
  }, [expanded]);

  return (
    <li className="min-w-0 shrink-0 list-none">
      <ScrollArea
        chainVerticalScroll
        focusRing={false}
        className="h-auto"
        style={{
          maxHeight: expanded
            ? undefined
            : multiline
              ? `var(--folder-height, ${compactHeight})`
              : compactHeight,
        }}
      >
        <ul ref={list} role="presentation" className="flex min-w-0 flex-col gap-px">
          {children}
        </ul>
      </ScrollArea>
    </li>
  );
}
