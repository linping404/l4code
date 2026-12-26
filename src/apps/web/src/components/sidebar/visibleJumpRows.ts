import { THREAD_JUMP_KEYBINDING_COMMANDS } from "@t3tools/contracts/keybindings";
import { type RefObject, useLayoutEffect, useState } from "react";

const viewport = '[data-slot="scroll-area-viewport"]';
const rowSelector = '[data-thread-item], [data-sidebar-row^="draft:"]:not([inert] *)';

// 项目和置顶区各有自己的滚动范围。至少露出半行，避免边缘几像素占用一个号码。
export function visibleJumpKeys(list: HTMLElement | null, fallback: readonly string[]) {
  const outer = list?.closest(viewport)?.getBoundingClientRect();
  if (!list || !outer?.width || outer.right <= 0 || outer.left >= window.innerWidth) {
    return fallback;
  }
  const top = Math.max(0, outer.top);
  const bottom = Math.min(window.innerHeight, outer.bottom);
  const keys = new Set<string>();
  const bounds = new Map<Element, DOMRect>();
  for (const row of list.querySelectorAll<HTMLElement>(rowSelector)) {
    const key = row.dataset.threadItem ?? row.dataset.sidebarRow;
    if (!key || keys.has(key)) continue;
    const box = row.getBoundingClientRect();
    if (!box.height || box.bottom <= top || box.top >= bottom) continue;
    const clip = row.closest(`${viewport}, [data-sidebar-pinned-viewport]`)!;
    let rect = bounds.get(clip);
    if (!rect) {
      rect = clip.getBoundingClientRect();
      bounds.set(clip, rect);
    }
    const height = Math.min(box.bottom, bottom, rect.bottom) - Math.max(box.top, top, rect.top);
    if (height < box.height / 2) continue;
    keys.add(key);
    if (keys.size === THREAD_JUMP_KEYBINDING_COMMANDS.length) break;
  }
  return [...keys];
}

export function useVisibleJumpKeys(
  listRef: RefObject<HTMLElement | null>,
  show: boolean,
  orderedKeys: readonly string[],
) {
  const [keys, setKeys] = useState<readonly string[]>([]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 仅显示提示时追踪滚动、尺寸和展开状态造成的可见行变化。
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!show || !list) return;
    const refresh = () => {
      const next = visibleJumpKeys(list, orderedKeys);
      setKeys((prev) =>
        prev.length === next.length && prev.every((key, i) => key === next[i]) ? prev : next,
      );
    };
    refresh();
    const observer = new IntersectionObserver(refresh, { threshold: 0.5 });
    for (const row of list.querySelectorAll(rowSelector)) observer.observe(row);
    return () => observer.disconnect();
  }, [listRef, show, orderedKeys]);
  return keys;
}
