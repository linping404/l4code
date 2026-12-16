import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { StickyNoteIcon } from "lucide-react";
import { type RefObject, useRef, useState } from "react";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { isEditableFocused } from "~/lib/editableFocus";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";

const Note = Schema.NullOr(Schema.String);

export function SidebarProjectNote(props: {
  projectKey: string;
  name: string;
  rowId: string;
  anchor: RefObject<HTMLElement | null>;
}) {
  const gt = useGT();
  const key = `t3code:sidebar:project-note:${props.projectKey}`;
  const [saved] = useLocalStorage(key, null, Note);
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const text = unsaved ?? saved ?? "";
  const label = gt`Note for ${{ project: props.name }}`;
  const visible = open || !!text;

  function focusForAppend() {
    const field = input.current;
    if (!field) return false;
    const active = field.ownerDocument.activeElement;
    if (active === field) return false;
    if (active?.closest("[data-prompt-composing]")) {
      active.addEventListener(
        "compositionend",
        () => {
          requestAnimationFrame(() => {
            if (field.matches(":hover") && field.ownerDocument.activeElement === active)
              focusForAppend();
          });
        },
        { once: true },
      );
      return false;
    }
    returnFocus.current =
      active instanceof HTMLElement && (active === trigger.current || isEditableFocused(active))
        ? active
        : null;
    const scrollTop = field.scrollTop;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    field.scrollTop = scrollTop;
    return false;
  }

  function close() {
    setOpen(false);
    const previous = returnFocus.current;
    const field = input.current;
    returnFocus.current = null;
    if (!previous || !field) return;
    // 悬停打开时浮窗不接管焦点。让用户刚点中的其他控件优先。
    queueMicrotask(() => {
      const doc = field.ownerDocument;
      if (previous.isConnected && (doc.activeElement === field || doc.activeElement === doc.body)) {
        previous.focus({ preventScroll: true });
      }
    });
  }

  return (
    <span
      data-note-visible={visible ? "" : undefined}
      className={cn(
        "absolute inset-y-0 right-14 flex items-center",
        !visible &&
          "opacity-0 focus-within:opacity-100 group-hover/project-folder:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      <Popover
        open={open}
        onOpenChange={(next, details) => {
          const event = details.event;
          // 鼠标只靠悬停，保留键盘激活和触屏点按。
          if (
            details.reason === "trigger-press" &&
            "pointerType" in event &&
            event.pointerType === "mouse"
          ) {
            details.cancel();
            return;
          }
          const active = trigger.current?.ownerDocument.activeElement;
          if (active?.matches("[data-note-composing]")) {
            if (details.reason !== "trigger-hover") {
              details.cancel();
              return;
            }
            // 最后一次 input 可能晚于 compositionend。等输入落到原项目，再按鼠标当前位置切换。
            active.addEventListener(
              "compositionend",
              () => {
                requestAnimationFrame(() => {
                  if (!trigger.current) return;
                  if (next) {
                    if (trigger.current.matches(":hover")) setOpen(true);
                  } else if (
                    !trigger.current.matches(":hover") &&
                    !popup.current?.matches(":hover")
                  ) {
                    close();
                  }
                });
              },
              { once: true },
            );
            return;
          }
          if (next) setOpen(true);
          else close();
        }}
      >
        <PopoverTrigger
          ref={trigger}
          openOnHover
          delay={300}
          closeDelay={150}
          render={
            <Button
              data-sidebar-action-for={props.rowId}
              size="icon-xs"
              variant="ghost-muted"
              aria-label={label}
              onMouseDown={(event) => event.preventDefault()}
            />
          }
        >
          <StickyNoteIcon
            aria-hidden
            className={visible ? "fill-warning/20 text-warning-foreground" : undefined}
          />
        </PopoverTrigger>
        <PopoverPopup
          ref={popup}
          anchor={props.anchor}
          side="right"
          align="start"
          sideOffset={8}
          collisionAvoidance={{ side: "shift", align: "shift" }}
          width="md"
          padding="none"
          initialFocus={open ? focusForAppend : false}
          finalFocus={false}
        >
          <div className="bg-warning-surface px-3.5 pb-3">
            <div className="flex items-center gap-2 border-b border-warning/20 py-2">
              <StickyNoteIcon aria-hidden className="size-4 shrink-0 text-warning-foreground" />
              <div className="min-w-0 flex-1 truncate">
                <PopoverTitle>{label}</PopoverTitle>
              </div>
            </div>
            <textarea
              ref={input}
              data-project-note-input=""
              data-note-composing={composing ? "" : undefined}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse" && !event.buttons) focusForAppend();
              }}
              aria-label={label}
              placeholder={gt`Jot something down…`}
              className="mt-2 block field-sizing-content max-h-[min(22rem,50dvh)] min-h-[min(9rem,50dvh)] w-full resize-none overscroll-contain bg-transparent text-sm leading-relaxed wrap-anywhere outline-none placeholder:text-current/50"
              dir="auto"
              value={text}
              onChange={(event) => {
                const next = event.currentTarget.value;
                const stored = writeLocalStorageValue(key, next || null, null, Note);
                setUnsaved(stored ? null : next);
              }}
            />
            {unsaved !== null && (
              <div className="mt-1 text-xs text-error" role="alert">
                {gt`Couldn't save this note. Copy the text before leaving.`}
              </div>
            )}
          </div>
        </PopoverPopup>
      </Popover>
    </span>
  );
}
