import {
  resolveThreadConnectionStatus,
  type EnvironmentThreadShell,
  type ThreadStructure,
  type ThreadStructureTurnItem,
} from "@t3tools/client-runtime/state/shell";
import { msg, type Msg } from "gt-react";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";

type Activity = ThreadStructureTurnItem;

const activityNames = {
  connecting: msg("Connecting"),
  reconnecting: msg("Reconnecting"),
  offline: msg("Offline"),
  confirming: msg("Needs approval"),
  input: msg("Needs your reply"),
  background: msg("Waiting for tasks"),
  preparing: msg("Preparing"),
  queued: msg("Queued locally"),
  starting: msg("Starting provider"),
  waiting: msg("Waiting for response"),
  thinking: msg("Thinking"),
  writing: msg("Writing reply"),
  retry: msg("Retrying"),
  running: msg("Running"),
  finishing: msg("Wrapping up"),
  command: msg("Running command"),
  test: msg("Running tests"),
  build: msg("Building"),
  files: msg("Editing files"),
  search: msg("Searching files"),
  web: msg("Searching the web"),
  tool: msg("Using a tool"),
  agent: msg("Subagent working"),
  compacting: msg("Compacting context"),
  transfer: msg("Transferring context"),
  completed: msg("Completed"),
  failed: msg("Failed"),
  interrupted: msg("Stopped"),
} satisfies Record<string, string | Msg>;

export type ActivityKind = keyof typeof activityNames;
export interface RunPhase {
  readonly kind: ActivityKind;
  readonly label: string | Msg;
  readonly since: number | null;
  readonly object: string | null;
}

function isoMs(value: string | null | undefined) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function phase(
  kind: ActivityKind,
  since: number | null = null,
  object: string | null = null,
): RunPhase {
  return { kind, label: activityNames[kind], since, object };
}

export function activityForItem(item: Activity) {
  const start = item.startedAt?.epochMilliseconds ?? null;
  switch (item.type) {
    case "reasoning":
      return phase("thinking", start);
    case "assistant_message":
      return item.delivery === "async" ? null : phase("writing", start);
    case "command_execution": {
      // 仅显示工具名。原始命令可能包含私有路径、密钥或整段用户输入。
      const invocation = item.input.slice(0, 240).trim();
      const test =
        /^(?:(?:pnpm|npm|yarn|bun|npx|vp|cargo|go|python|uv)(?:\s+run|\s+-m)?\s+)?(vitest|jest|pytest|playwright|test)(?=\s|$)/iu.exec(
          invocation,
        );
      if (test) return phase("test", start, test[1]?.toLowerCase() === "test" ? null : test[1]);
      if (/^(?:vp|pnpm|npm|yarn|bun|cargo|go)(?: run)? build\b/iu.test(invocation))
        return phase("build", start);
      return phase("command", start);
    }
    case "file_change":
      return phase("files", start);
    case "file_search":
      return phase("search", start);
    case "web_search":
      return phase("web", start);
    case "dynamic_tool":
      return phase("tool", start, item.toolName?.split("__").at(-1)?.slice(0, 30) ?? null);
    case "subagent":
      return phase("agent", start);
    case "compaction":
      return phase("compacting", start);
    case "handoff":
      return phase("transfer", start);
    case "approval_request":
      return phase("confirming", start);
    case "secret_request":
    case "user_input_request":
      return phase("input", start);
    default:
      return null;
  }
}

export function isToolActivity(item: Activity) {
  switch (item.type) {
    case "command_execution":
    case "dynamic_tool":
    case "file_search":
    case "web_search":
    case "file_change":
      return true;
    default:
      return false;
  }
}

export function isLongWait(current: RunPhase, now: number) {
  return (
    (current.kind === "waiting" || current.kind === "starting" || current.kind === "retry") &&
    current.since !== null &&
    now - current.since >= 20_000
  );
}

export function formatRunClock(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  const s = String(seconds % 60).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}:${s}`
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${s}`;
}

type Shell = Pick<
  EnvironmentThreadShell,
  | "runtime"
  | "latestRun"
  | "connectionPhase"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "blockedOnThreadWait"
  | "remoteWorking"
  | "pendingBackgroundTasks"
>;

export function currentRunActivity(
  thread: Shell,
  projection: Pick<ThreadStructure, "runs" | "attempts" | "providerTurns" | "turnItems"> | null,
) {
  const summary = thread.latestRun;
  const connection = resolveThreadConnectionStatus(thread);
  if (connection) return phase(connection);
  if (thread.hasPendingApprovals) return phase("confirming");
  if (thread.hasPendingUserInput) return phase("input");
  if (
    thread.blockedOnThreadWait ||
    thread.remoteWorking ||
    (thread.runtime?.status === "idle" &&
      backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks))
  )
    return phase("background");

  const runId = thread.runtime?.activeRunId ?? summary?.runId;
  const run = runId ? projection?.runs.findLast((candidate) => candidate.id === runId) : undefined;
  const sameRun = summary?.runId === runId ? summary : null;
  const status =
    thread.runtime?.status && thread.runtime.status !== "idle"
      ? thread.runtime.status
      : (sameRun?.status ?? run?.status);
  const start = run?.startedAt?.epochMilliseconds ?? isoMs(sameRun?.startedAt);
  const request = run?.requestedAt.epochMilliseconds ?? isoMs(sameRun?.requestedAt);
  switch (status) {
    case "failed":
      return phase("failed");
    case "interrupted":
    case "cancelled":
    case "rolled_back":
      return phase("interrupted");
    case "completed":
      return phase("completed");
    case "queued":
      return phase("queued", request);
    case "preparing":
      return phase("preparing", start ?? request);
    case "starting":
      return phase("starting", start ?? request);
  }
  if (sameRun?.turnEnded) return phase("finishing");
  if (sameRun?.providerStarting || sameRun?.providerStartingLabel)
    return phase("starting", start ?? request);
  if (!runId || !projection) return phase("running");
  const attempt = projection.attempts.findLast((entry) => entry.runId === runId);
  const turn = attempt
    ? projection.providerTurns.findLast(
        (entry) => entry.runAttemptId === attempt.id && !entry.promptDropped,
      )
    : undefined;
  let sawWork = false;
  for (let i = projection.turnItems.length - 1; i >= 0; i--) {
    const item = projection.turnItems[i]!;
    if (item.runId !== runId || (turn && item.providerTurnId && item.providerTurnId !== turn.id))
      continue;
    if (item.type === "user_message") continue;
    if (item.status === "running" || item.status === "waiting") {
      const activity = activityForItem(item);
      if (activity) return activity;
    }
    if (item.completedAt && activityForItem(item) !== null) sawWork = true;
  }
  if (!sawWork && attempt?.reason === "retry" && !turn?.startedAt) {
    return phase("retry", attempt.startedAt?.epochMilliseconds ?? null);
  }
  // 只有提供商确认已开始一轮且尚无活动时，才显示等待首个响应。
  if (!sawWork && turn?.status === "running" && turn.startedAt) {
    return phase("waiting", turn.startedAt.epochMilliseconds);
  }
  return phase("running");
}
