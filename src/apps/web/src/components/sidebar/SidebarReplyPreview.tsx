import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveComposerDispatchMode } from "@t3tools/client-runtime/state/composer-dispatch";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadHandoffClosesComposer } from "@t3tools/client-runtime/state/peerLinks";
import { threadCanSteer } from "@t3tools/client-runtime/state/thread-workflows";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { ArrowUpIcon, ArrowUpRightIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { create } from "zustand";

import { composerRequiresModifier } from "@t3tools/client-runtime/composer-shortcut-context";
import { useClientSettings } from "../../hooks/useSettings";
import { useStartUserThreadTurn } from "../../hooks/useThreadPin";
import { newMessageId } from "../../lib/utils";
import { readThreadShell, useTimelineVisibleTurnItems } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { environmentThreadDetails } from "../../state/threads";
import { textDirection } from "../../textDirection";
import { Button, InlineButton } from "../ui/button";
import { useRecentPreviewKey } from "./useRecentThreads";
import { lastVisibleProgress, latestCompletedReply } from "./threadReplyPreview";

const ChatMarkdown = lazy(() => import("../ChatMarkdown"));

type ReplyDraft = { text: string; status: "editing" | "sending" | "failed" };

// 悬浮卡会随移出、重排而卸载。未发送的文字只保留在本窗口，独立于主输入框。
const useReplyDrafts = create<ReadonlyMap<string, ReplyDraft>>(() => new Map());
function updateReply(key: string, draft: ReplyDraft | null) {
  useReplyDrafts.setState((previous) => {
    const next = new Map(previous);
    if (draft) next.set(key, draft);
    else next.delete(key);
    return next;
  }, true);
}

function QuickReply({
  threadRef,
  running,
  canSteer,
}: {
  threadRef: ScopedThreadRef;
  running: boolean;
  canSteer: boolean;
}) {
  const gt = useGT();
  const key = scopedThreadKey(threadRef);
  const input = useRef<HTMLTextAreaElement>(null);
  const draft = useReplyDrafts((drafts) => drafts.get(key));
  const text = draft?.text ?? "";
  const sending = draft?.status === "sending";
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const followUp = useClientSettings((settings) => settings.followUpBehavior);
  const dispatchMode = resolveComposerDispatchMode({
    running,
    canSteer,
    activeTurnDefault: followUp,
    alternateModifier: false,
  });
  const startTurn = useStartUserThreadTurn();
  const label = sending
    ? gt`Sending message`
    : dispatchMode === "queue"
      ? gt`Queue message`
      : gt`Send message`;
  const send = async () => {
    const current = readThreadShell(threadRef);
    if (
      !current ||
      !canReply(current) ||
      !text.trim() ||
      useReplyDrafts.getState().get(key)?.status === "sending"
    )
      return;
    updateReply(key, { text, status: "sending" });
    const result = await startTurn({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        message: { messageId: newMessageId(), role: "user", text: text.trim(), attachments: [] },
        modelSelection: current.modelSelection,
        runtimeMode: current.runtimeMode,
        interactionMode: current.interactionMode,
        dispatchMode,
        createdAt: new Date().toISOString(),
      },
    });
    updateReply(key, result._tag === "Success" ? null : { text, status: "failed" });
    if (result._tag === "Success") input.current?.blur();
  };
  return (
    <div className="shrink-0 pt-1">
      <div className="flex items-end gap-1 rounded-xl border border-input bg-background/80 p-1 focus-within:border-ring">
        <textarea
          ref={input}
          aria-label={gt`Quick reply`}
          placeholder={dispatchMode === "queue" ? gt`Queue message` : gt`Quick reply`}
          className="field-sizing-content max-h-[min(6lh,18vh)] min-h-7 min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-sm leading-5 outline-none placeholder:text-muted-foreground"
          rows={1}
          dir="auto"
          value={text}
          readOnly={sending}
          onChange={(event) => {
            const value = event.currentTarget.value;
            updateReply(key, value ? { text: value, status: "editing" } : null);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.stopPropagation();
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229 ||
              event.shiftKey ||
              event.altKey ||
              (composerRequiresModifier(sendShortcut, text) && !event.ctrlKey && !event.metaKey)
            )
              return;
            event.preventDefault();
            if (!event.repeat) void send();
          }}
        />
        <Button
          type="button"
          size="icon-sm-pill"
          aria-label={label}
          title={label}
          disabled={sending || !text.trim()}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void send()}
        >
          <ArrowUpIcon aria-hidden />
        </Button>
      </div>
      {draft?.status === "failed" ? (
        <div role="alert" className="pt-1 text-error">{gt`Failed to send message.`}</div>
      ) : null}
    </div>
  );
}

function canReply(thread: EnvironmentThreadShell) {
  return (
    !thread.archivedAt &&
    !thread.deletedAt &&
    !thread.hasPendingApprovals &&
    !thread.hasPendingUserInput &&
    !threadHandoffClosesComposer(thread.handoff)
  );
}

/** 由共享悬浮卡按需挂载。预览不切换路由，也不会触发主会话的打开、聚焦或滚动逻辑。 */
export function SidebarReplyPreview(props: {
  thread: EnvironmentThreadShell;
  title: string;
  cwd: string | undefined;
  onOpen: () => void;
  activity: ReactNode;
  children?: ReactNode;
}) {
  const { thread } = props;
  const gt = useGT();
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  const key = scopedThreadKey(ref);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 浮层挂载期间保护正在阅读或回复的会话，移开后才开始保留计时。
  useEffect(() => {
    useRecentPreviewKey.setState(key);
    return () => {
      if (useRecentPreviewKey.getState() === key) useRecentPreviewKey.setState(null);
    };
  }, [key]);
  const rows = useTimelineVisibleTurnItems(ref);
  const activeRunId = thread.runtime?.activeRunId;
  const canSteer = useAtomValue(
    environmentThreadDetails.quietThreadAtom(ref),
    (value) =>
      Boolean(props.activity) &&
      threadCanSteer(value?.projection ?? null, {
        activeRunId,
        compactCommandIsActive: false,
        compactionRunning: rows.some(
          ({ item }) =>
            item.type === "compaction" && item.runId === activeRunId && item.status === "running",
        ),
      }),
  );
  const runs = useAtomValue(
    environmentThreadDetails.quietThreadAtom(ref),
    (value) => value?.projection.runs,
  );
  const status = useAtomValue(environmentThreadDetails.statusAtom(ref));
  const error = useAtomValue(environmentThreadDetails.errorAtom(ref));
  const reply = runs ? latestCompletedReply(thread.id, rows, runs) : null;
  const progress = props.activity
    ? lastVisibleProgress(
        thread.id,
        thread.runtime?.activeRunId ?? thread.latestRun?.runId ?? null,
        rows,
      )
    : null;
  const live = status === "live" && error === null;
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const loading = (
    <span className="text-muted-foreground">
      <T>Loading reply…</T>
    </span>
  );
  return (
    <div className="flex max-h-[min(72vh,calc(var(--available-height)-1rem))] w-[min(28rem,calc(var(--available-width)-1.5rem))] min-w-0 flex-col gap-2 px-1 py-2">
      <div className="flex min-w-0 shrink-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium" dir={textDirection(props.title)}>
          {props.title}
        </span>
        <InlineButton tone="muted" onClick={props.onOpen}>
          <T>Open thread</T>
          <ArrowUpRightIcon aria-hidden className="size-3" />
        </InlineButton>
      </div>
      {props.children}
      {reply ? (
        <>
          <div className="shrink-0 border-t border-border/60 pt-2 text-muted-foreground">
            {props.activity || reply.runId !== thread.latestRun?.runId
              ? gt`Previous reply`
              : gt`Latest reply`}
          </div>
          <Suspense fallback={loading}>
            <div
              key={reply.id}
              data-sidebar-reply=""
              className="min-h-0 overflow-auto overscroll-contain pe-1 select-text"
            >
              <ChatMarkdown
                text={reply.text}
                cwd={props.cwd}
                environmentId={ref.environmentId}
                threadRef={ref}
                parseRawHtml={false}
              />
            </div>
          </Suspense>
        </>
      ) : error !== null || status === "deleted" ? (
        <span className="text-muted-foreground">
          <T>Could not load the reply</T>
        </span>
      ) : props.activity ? null : live ? (
        <span className="text-muted-foreground">
          <T>No completed reply yet</T>
        </span>
      ) : (
        loading
      )}
      {reply && props.activity ? <div className="shrink-0 border-t border-border/60" /> : null}
      {props.activity}
      {progress ? (
        <span className="line-clamp-2 shrink-0 text-muted-foreground">{progress}</span>
      ) : null}
      {live && canOperate && canReply(thread) ? (
        <QuickReply threadRef={ref} running={Boolean(props.activity)} canSteer={canSteer} />
      ) : null}
    </div>
  );
}
