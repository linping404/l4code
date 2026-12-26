import { toServerClock } from "@t3tools/client-runtime/clock";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  resolveThreadConnectionStatus,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { TimerIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useQuietThreadProjection, useTimelineVisibleTurnItems } from "../../state/entities";
import {
  advancePrediction,
  minute,
  predictsFast,
  runSignals,
  type Prediction,
} from "./runEstimate.logic";
import { policy } from "./runEstimate.model";

// 切回运行中的会话时沿用首次判断。只暂存时刻、标志和结果，不保留消息或定时器。
const predictions = new Map<string, { expires: number; prediction: Prediction }>();

export function ComposerRunEstimate({
  shell,
  threadRef,
  id,
}: {
  readonly shell: EnvironmentThreadShell;
  readonly threadRef: ScopedThreadRef;
  readonly id: RunId;
}) {
  const gt = useGT();
  const [display, setDisplay] = useState<"pending" | "visible" | "done">("pending");
  const thread = useQuietThreadProjection(threadRef)?.projection;
  const run = thread?.runs.findLast((candidate) => candidate.id === id);
  const active =
    run &&
    run.status === "running" &&
    !run.completedAt &&
    shell.runtime?.activeRunId === id &&
    shell.runtime.status === "running" &&
    !resolveThreadConnectionStatus(shell) &&
    !shell.blockedOnThreadWait &&
    !shell.remoteWorking &&
    !(shell.latestRun?.runId === id && (shell.latestRun.turnEnded || shell.latestRun.completedAt));
  const rows = useTimelineVisibleTurnItems(active && display === "pending" ? threadRef : null);
  const key = JSON.stringify([scopedThreadKey(threadRef), id]);
  const environmentId = shell.environmentId;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 按已提交的事件快照和服务端时钟推进判断，切换会话时撤销计时。
  useEffect(() => {
    if (!active || !run || !thread || display === "done") return;
    const start = run.requestedAt.epochMilliseconds;
    const now = Date.now();
    for (const [other, entry] of predictions) {
      if (entry.expires <= now) predictions.delete(other);
    }
    const elapsed = () => Math.max(0, toServerClock(environmentId, Date.now()) - start);
    const signals = runSignals(run, thread, rows);
    const update = () => {
      const at = elapsed();
      if (at >= minute) {
        predictions.delete(key);
        setDisplay("done");
        return;
      }
      const prediction = advancePrediction(predictions.get(key)?.prediction ?? {}, signals, at);
      predictions.set(key, { expires: Date.now() + minute - at, prediction });
      if (signals.blocked || prediction.decision === "slow") {
        setDisplay("done");
        return;
      }
      const visible = predictsFast(prediction.decision);
      if (visible) setDisplay("visible");
      const deadline = visible ? minute : prediction.quiet ? policy.quiet : policy.stop;
      timer = setTimeout(update, Math.max(0, deadline - elapsed()));
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    update();
    return () => clearTimeout(timer);
  }, [active, display, environmentId, key, rows, run, thread]);

  if (!active || display !== "visible") return null;
  return (
    <span
      data-composer-estimate
      className="mb-1.5 flex w-fit items-center gap-1.5 px-3 text-2xs text-muted-foreground"
    >
      <TimerIcon className="size-3" aria-hidden />
      {gt`Expected to finish within 1 minute`}
    </span>
  );
}
