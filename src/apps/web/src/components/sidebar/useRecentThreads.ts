import * as Schema from "effect/Schema";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useGT } from "gt-react";
import { create } from "zustand";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isThreadWorking,
  sortWorkingThreadsBySend,
} from "@t3tools/client-runtime/state/thread-inbox";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { useLocalStorage, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import {
  MAX_RECENT_CONVERSATION_RETENTION_HOURS,
  useRecentConversationRetentionHours,
} from "../../hooks/useRecentConversationRetentionHours";
import { getDocumentActivity, subscribeDocumentActivity } from "../../lib/documentActivity";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { toastManager } from "../ui/toast";

const HOUR = 3_600_000;
export const useRecentPreviewKey = create<string | null>(() => null);
const STORAGE_KEY = "t3code:sidebar:recent-read";
const Marks = Schema.Record(
  Schema.String,
  Schema.Struct({
    turn: Schema.String,
    at: Schema.Finite,
    cleared: Schema.Boolean,
  }),
);
type ReadMarks = typeof Marks.Type;
type Thread = EnvironmentThreadShell;
const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function recentThreadState(thread: Thread, localVisit?: string) {
  const run = thread.latestRun;
  const sent =
    thread.latestUserAuthoredMessageAt === undefined
      ? run?.requestedAt
      : thread.latestUserAuthoredMessageAt;
  if (!sent) return null;
  const lastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, localVisit);
  const pending =
    isThreadWorking(thread) ||
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest != null ||
    (thread.pendingGuestMessageCount ?? 0) > 0 ||
    hasUnseenCompletion({ latestRun: run, lastVisitedAt });
  // 访问水位是被读消息的时间，并非阅读发生的时间。首次加载按实际发送、完成时间回溯。
  return {
    turn: JSON.stringify([sent, run?.runId, run?.completedAt]),
    activity: Math.max(Date.parse(sent), Date.parse(run?.completedAt ?? sent)),
    pending,
  };
}

export function listRecentThreads(input: {
  threads: readonly Thread[];
  visits: Readonly<Record<string, string>>;
  marks: ReadMarks;
  now: number;
  hours: number;
}) {
  const visible: Thread[] = [];
  const pending = new Map<string, string>();
  const idle = new Map<string, string>();
  const read = new Map<string, string>();
  for (const thread of input.threads) {
    const key = keyOf(thread);
    const state = recentThreadState(thread, input.visits[key]);
    if (!state) continue;
    const mark = input.marks[key];
    const saved = mark?.turn === state.turn ? mark : null;
    if (saved?.cleared) continue;
    if (state.pending) {
      pending.set(key, state.turn);
    } else {
      idle.set(key, state.turn);
      const expiresAt = (saved?.at ?? state.activity) + input.hours * HOUR;
      if (!Number.isFinite(expiresAt) || input.now >= expiresAt) continue;
      read.set(key, state.turn);
    }
    // 置顶期间仍跟踪阅读和离开时间，取消置顶后沿用原保留期限。
    if (thread.pinnedAt == null) visible.push(thread);
  }
  return { threads: sortWorkingThreadsBySend(visible), pending, read, idle };
}

function saveMarks(entries: ReadonlyMap<string, string>, at: number, cleared: boolean) {
  if (!entries.size) return;
  writeLocalStorageValue(
    STORAGE_KEY,
    (marks: ReadMarks) => {
      const next = { ...marks };
      for (const [key, mark] of Object.entries(next)) {
        if (at - mark.at > MAX_RECENT_CONVERSATION_RETENTION_HOURS * HOUR) delete next[key];
      }
      for (const [key, turn] of entries) {
        if (!cleared && next[key]?.turn === turn && next[key].cleared) continue;
        next[key] = { turn, at, cleared };
      }
      return next;
    },
    {},
    Marks,
  );
}

export function useRecentThreads(threads: readonly Thread[], routeKey: string | null, now: string) {
  const gt = useGT();
  const [hours] = useRecentConversationRetentionHours();
  const [marks, setMarks] = useLocalStorage(STORAGE_KEY, {}, Marks);
  const [expanded, setExpanded] = useLocalStorage(
    "t3code:sidebar:recent-expanded",
    true,
    Schema.Boolean,
  );
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const activity = useSyncExternalStore(subscribeDocumentActivity, getDocumentActivity);
  const preview = useRecentPreviewKey();
  const viewing = new Set(activity.visible && activity.focused ? [routeKey, preview] : []);
  const time = Date.parse(now);
  const list = listRecentThreads({ threads, visits, marks, now: time, hours });
  const previousRoute = useRef(routeKey);
  const previousPending = useRef(new Map<string, string>());
  const open = useRef(new Map<string, string>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 只在阅读、离开或新一轮开始时同步本机保留记录。
  useLayoutEffect(() => {
    const start = new Map<string, string>();
    const reset = new Set<string>();
    if (routeKey && routeKey !== previousRoute.current && marks[routeKey]?.cleared) {
      start.set(routeKey, marks[routeKey].turn);
      reset.add(routeKey);
    }
    previousRoute.current = routeKey;
    for (const [key, turn] of list.pending) {
      if (marks[key]?.turn === turn) reset.add(key);
    }
    for (const key of previousPending.current.keys()) {
      const turn = list.idle.get(key);
      if (turn) start.set(key, turn);
    }
    for (const [key, turn] of open.current) {
      if (list.idle.get(key) === turn && (!viewing.has(key) || !list.read.has(key)))
        start.set(key, turn);
    }
    previousPending.current = list.pending;
    open.current = new Map();
    for (const key of viewing) {
      if (!key) continue;
      const turn = list.read.get(key) ?? start.get(key);
      if (turn) open.current.set(key, turn);
    }
    if (reset.size)
      setMarks((old) => Object.fromEntries(Object.entries(old).filter(([key]) => !reset.has(key))));
    saveMarks(start, Date.now(), false);
  }, [viewing, list, marks, setMarks, routeKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 关闭窗口或卸载侧栏时算作离开当前会话。
  useLayoutEffect(() => {
    const leave = () => {
      saveMarks(open.current, Date.now(), false);
      open.current.clear();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  const remove = (onlyKey?: string) => {
    const targets = new Map<string, string>();
    for (const thread of list.threads) {
      const key = keyOf(thread);
      if (onlyKey && key !== onlyKey) continue;
      const turn = list.read.get(key) ?? list.pending.get(key);
      if (turn) targets.set(key, turn);
    }
    if (!targets.size) return;
    const at = Date.now();
    saveMarks(targets, at, true);
    const id = toastManager.add({
      title: onlyKey ? gt`Removed from Recent` : gt`Recent cleared`,
      timeout: 5000,
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          setMarks((old) => {
            const next = { ...old };
            for (const [key, turn] of targets) {
              if (next[key]?.turn !== turn || !next[key].cleared || next[key].at !== at) continue;
              if (marks[key]) next[key] = marks[key];
              else delete next[key];
            }
            return next;
          });
          toastManager.close(id);
        },
      },
    });
  };
  return {
    threads: list.threads,
    expanded,
    toggle: () => setExpanded((value) => !value),
    remove,
    clearAll: async () => remove(),
  };
}
