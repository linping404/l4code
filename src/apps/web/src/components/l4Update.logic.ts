import { useAtomValue } from "@effect/atom-react";
import { type DesktopBridge, type L4UpdateState } from "@t3tools/contracts/ipc";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useRef, useState } from "react";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { useEnvironments } from "~/state/environments";
import { environmentThreadShells } from "~/state/threads";
import { isHostedByThisApp } from "./sidebar/useUpdateEverything";

export type L4InvokeUpdate = NonNullable<DesktopBridge["l4Update"]>;
export type L4UpdateActionRequest = Parameters<L4InvokeUpdate>[0];

const isRunningThreadStatus = (status: string) =>
  status === "preparing" || status === "starting" || status === "running";

const hostedRunningThreadCountAtom = Atom.family((environmentIds: string) =>
  Atom.make((get) =>
    environmentIds
      .split("\n")
      .filter((id) => id !== "")
      .reduce(
        (count, id) =>
          count +
          get(environmentThreadShells.environmentThreadsAtom(EnvironmentId.make(id))).filter(
            (thread) => isRunningThreadStatus(thread.status),
          ).length,
        0,
      ),
  ).pipe(Atom.withLabel(`l4-update-running-threads:${environmentIds}`)),
);

export function useHostedRunningThreadCount(): number {
  const { environments } = useEnvironments();
  const ids = environmentIdsKey(
    environments.filter(isHostedByThisApp).map(({ environmentId }) => environmentId),
  );
  return useAtomValue(hostedRunningThreadCountAtom(ids));
}

export function isL4ReleaseDismissed(
  state: Pick<L4UpdateState, "version" | "dismissedVersion" | "snoozeUntil">,
  now: number,
): boolean {
  if (!state.version || state.dismissedVersion !== state.version) return false;
  return state.snoozeUntil === 0 || now < state.snoozeUntil;
}

export function shouldShowL4UpdateNotice(state: L4UpdateState | null, now: number): boolean {
  if (!state) return false;
  if (state.mode === "dev" || state.mode === "unsupported") return false;
  switch (state.status) {
    case "available":
      return Boolean(state.version) && !isL4ReleaseDismissed(state, now);
    case "downloading":
    case "preparing":
    case "staged":
    case "ready":
    case "restarting":
      return true;
    case "error":
      return (
        state.error === "locked" ||
        state.error === "rolled-back" ||
        state.error === "auth-cancelled"
      );
    default:
      return false;
  }
}

export function useL4Update() {
  const bridge = typeof window === "undefined" ? undefined : window.desktopBridge;
  const invoke = bridge?.l4Update;
  const subscribe = bridge?.onL4UpdateState;
  const [state, setState] = useState<L4UpdateState | null>(null);
  const [pending, setPending] = useState<L4UpdateActionRequest["action"] | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 启动时向主进程读取当前状态并订阅后续推送。
  useEffect(() => {
    if (!invoke) return;
    let active = true;
    const unsubscribe = subscribe?.((next) => {
      if (active) setState(next);
    });
    void invoke({ action: "status" })
      .then((initial) => {
        if (active) setState(initial);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [invoke, subscribe]);

  async function run(request: L4UpdateActionRequest) {
    if (!invoke || pending) return;
    setPending(request.action);
    try {
      const next = await invoke(request);
      setState(next);
    } catch {
      setState((prev) =>
        prev
          ? {
              ...prev,
              status: "error",
              error:
                request.action === "check"
                  ? "check"
                  : request.action === "open"
                    ? "open"
                    : request.action === "commit"
                      ? "prepare"
                      : "download",
            }
          : null,
      );
    } finally {
      setPending(null);
    }
  }

  return { invoke, state, pending, run };
}

export interface L4AutoCommitState {
  readonly countdownSec: number | null;
  readonly waitingForTasks: boolean;
  readonly settlingSec: number | null;
}

/**
 * 暂存完成后协调自动重启：无活跃本机任务时 5 秒倒计时重启；
 * 有活跃本机任务时等待任务归零并持续 10 秒再自动重启。
 */
export function useL4AutoCommitCoordinator(options: {
  readonly active: boolean;
  readonly runningCount: number;
  readonly paused: boolean;
  readonly onCommit: () => void;
}): L4AutoCommitState {
  const { active, runningCount, paused, onCommit } = options;
  const onCommitRef = useRef(onCommit);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 保持最新回调引用，避免倒计时计时器因回调变化而重置。
  useEffect(() => {
    onCommitRef.current = onCommit;
  }, [onCommit]);

  const sawRunningRef = useRef(false);
  const [tick, setTick] = useState<{
    readonly mode: "countdown" | "settling";
    readonly remaining: number;
  } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 仅在计时器回调内推进倒计时，满足 React Compiler 约束。
  useEffect(() => {
    if (!active) {
      sawRunningRef.current = false;
      return;
    }
    if (paused) return;
    if (runningCount > 0) {
      sawRunningRef.current = true;
      return;
    }

    const mode: "countdown" | "settling" = sawRunningRef.current ? "settling" : "countdown";
    let remaining = mode === "settling" ? 10 : 5;
    const startTimer = window.setTimeout(() => {
      setTick({ mode, remaining });
    }, 0);
    const interval = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(interval);
        setTick(null);
        onCommitRef.current();
        return;
      }
      setTick({ mode, remaining });
    }, 1_000);

    return () => {
      window.clearTimeout(startTimer);
      window.clearInterval(interval);
    };
  }, [active, runningCount, paused]);

  const showTimer = active && !paused && runningCount === 0;
  return {
    countdownSec: showTimer && tick?.mode === "countdown" ? tick.remaining : null,
    waitingForTasks: active && !paused && runningCount > 0,
    settlingSec: showTimer && tick?.mode === "settling" ? tick.remaining : null,
  };
}
