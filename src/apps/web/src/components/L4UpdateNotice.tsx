import { DIY_DOWNLOAD_URL, DIY_VERSION } from "@t3tools/shared/diyBranding";
import { useGT, useLocale } from "gt-react";
import { ArrowUpCircleIcon, ChevronRightIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  shouldShowL4UpdateNotice,
  useHostedRunningThreadCount,
  useL4AutoCommitCoordinator,
  useL4Update,
} from "./l4Update.logic";
import { Button } from "./ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "./ui/popover";

export function L4UpdateNotice() {
  const gt = useGT();
  const locale = useLocale();
  const { invoke, state, pending, run } = useL4Update();
  const runningCount = useHostedRunningThreadCount();
  const [now, setNow] = useState(Date.now);
  const [pausedVersion, setPausedVersion] = useState<string | null>(null);

  const snoozeUntil = state?.snoozeUntil ?? 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 延后提醒到点后重新评估显示状态。
  useEffect(() => {
    if (!snoozeUntil || snoozeUntil <= Date.now()) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.max(0, snoozeUntil - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [snoozeUntil]);

  const isStagedSelf = state?.status === "staged" && state.mode === "self" && state.error === "";
  const countdownPaused = isStagedSelf && pausedVersion === state.version;

  const coordinator = useL4AutoCommitCoordinator({
    active: isStagedSelf,
    runningCount,
    paused: countdownPaused,
    onCommit: () => {
      if (state?.version) {
        void run({ action: "commit", version: state.version });
      }
    },
  });

  if (!invoke || !state || !shouldShowL4UpdateNotice(state, now)) {
    return null;
  }

  const version = state.version;
  const percentText = new Intl.NumberFormat(locale, { style: "percent" }).format(
    state.percent / 100,
  );
  const isWarning = state.status === "error" || state.error === "auth-cancelled";
  const isBusy =
    state.status === "downloading" || state.status === "preparing" || state.status === "restarting";

  let pillText: string;
  switch (state.status) {
    case "downloading":
      pillText = gt`Downloading L4 Code ${{ version }} (${{ percent: percentText }})`;
      break;
    case "preparing":
      pillText = gt`Preparing L4 Code ${{ version }}…`;
      break;
    case "restarting":
      pillText = gt`Restarting to update…`;
      break;
    case "staged":
      if (state.error === "auth-cancelled") {
        pillText = gt`L4 Code ${{ version }} ready`;
      } else if (coordinator.waitingForTasks) {
        pillText = gt`Waiting for ${{ count: runningCount }} running tasks…`;
      } else if (coordinator.countdownSec !== null) {
        pillText = gt`Updating in ${{ seconds: coordinator.countdownSec }}s…`;
      } else if (coordinator.settlingSec !== null) {
        pillText = gt`Updating in ${{ seconds: coordinator.settlingSec }}s…`;
      } else {
        pillText = gt`Restart to update L4 Code ${{ version }}`;
      }
      break;
    case "ready":
      pillText = gt`L4 Code ${{ version }} downloaded`;
      break;
    case "error":
      pillText =
        state.error === "locked"
          ? gt`Update delayed: files in use`
          : state.error === "rolled-back"
            ? gt`Update rolled back`
            : gt`L4 Code update issue`;
      break;
    default:
      pillText = gt`L4 Code update · ${{ version }}`;
  }

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            data-l4-update-notice=""
            className={
              isWarning
                ? "flex w-full min-w-0 items-center gap-2 rounded-md bg-warning/15 px-2.5 py-1.5 text-xs font-medium text-warning hover:bg-warning/20"
                : "flex w-full min-w-0 items-center gap-2 rounded-md bg-diy/10 px-2.5 py-1.5 text-xs font-medium text-diy hover:bg-diy/15"
            }
          />
        }
      >
        {isWarning ? (
          <TriangleAlertIcon className="size-4 shrink-0" />
        ) : isBusy ? (
          <Loader2Icon className="size-4 shrink-0 animate-spin" />
        ) : (
          <ArrowUpCircleIcon className="size-4 shrink-0" />
        )}
        <span className="truncate">{pillText}</span>
        <ChevronRightIcon className="ml-auto size-3.5 shrink-0" />
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="md">
        <div className="space-y-3 text-xs">
          <PopoverTitle>{version ? gt`L4 Code ${{ version }}` : gt`L4 Code update`}</PopoverTitle>
          <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
            <span>
              {gt`Current version`} {DIY_VERSION}
            </span>
            <a
              className="text-diy hover:underline"
              target="_blank"
              rel="noopener noreferrer"
              href={DIY_DOWNLOAD_URL}
            >
              {gt`Release notes`} ↗
            </a>
          </div>

          {state.status === "downloading" ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <progress
                  aria-label={gt`L4 Code update download progress`}
                  className="h-2 w-full accent-primary"
                  max={100}
                  value={state.percent}
                />
                <span className="tabular-nums text-muted-foreground">{percentText}</span>
              </div>
              <div className="flex justify-end">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={pending !== null}
                  onClick={() => void run({ action: "cancel" })}
                >
                  {gt`Cancel download`}
                </Button>
              </div>
            </div>
          ) : null}

          {state.status === "preparing" ? (
            <p className="text-muted-foreground">
              {gt`Verifying signature and staging the new version…`}
            </p>
          ) : null}

          {state.status === "staged" ? (
            <div className="space-y-2">
              {state.error === "auth-cancelled" ? (
                <p className="text-warning">
                  {gt`Administrator authorization was cancelled. Retry when ready.`}
                </p>
              ) : coordinator.waitingForTasks ? (
                <p className="text-muted-foreground">
                  {gt`${{ count: runningCount }} local tasks are still running. L4 Code will restart automatically after they finish, and local terminals will close.`}
                </p>
              ) : coordinator.countdownSec !== null || coordinator.settlingSec !== null ? (
                <p className="text-muted-foreground">
                  {gt`Restarting automatically in ${{ seconds: coordinator.countdownSec ?? coordinator.settlingSec ?? 0 }} seconds. Local terminals will close.`}
                </p>
              ) : (
                <p className="text-muted-foreground">
                  {gt`The update is verified and ready to install. Restarting will close local terminals.`}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-1.5">
                {!countdownPaused &&
                (coordinator.countdownSec !== null || coordinator.settlingSec !== null) ? (
                  <Button size="xs" variant="ghost" onClick={() => setPausedVersion(version)}>
                    {gt`Cancel`}
                  </Button>
                ) : (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={pending !== null}
                    onClick={() => void run({ action: "cancel" })}
                  >
                    {gt`Cancel`}
                  </Button>
                )}
                <Button
                  size="xs"
                  disabled={pending !== null}
                  onClick={() => void run({ action: "commit", version })}
                >
                  {state.error === "auth-cancelled" ? gt`Retry install` : gt`Restart and update`}
                </Button>
              </div>
            </div>
          ) : null}

          {state.status === "available" ? (
            <div className="space-y-2">
              {state.mode === "manual" && state.canMoveToApplications ? (
                <p className="text-muted-foreground">
                  {gt`Move L4 Code to Applications to enable one-click updates, or download manually.`}
                </p>
              ) : null}
              <div className="flex flex-wrap justify-end gap-1.5">
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={pending !== null}
                  onClick={() => void run({ action: "dismiss", version })}
                >
                  {gt`Ignore this release`}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={pending !== null}
                  onClick={() => void run({ action: "snooze", version })}
                >
                  {gt`Remind me tomorrow`}
                </Button>
                {state.mode === "self" ? (
                  <Button
                    size="xs"
                    disabled={pending !== null}
                    onClick={() => void run({ action: "install", version })}
                  >
                    {gt`Update now`}
                  </Button>
                ) : (
                  <Button
                    size="xs"
                    disabled={pending !== null}
                    onClick={() => void run({ action: "download", version })}
                  >
                    {gt`Download update`}
                  </Button>
                )}
              </div>
            </div>
          ) : null}

          {state.status === "ready" ? (
            <div className="space-y-2">
              <p className="text-muted-foreground">
                {gt`Finish running tasks and quit L4 Code before opening the updated package.`}
              </p>
              <div className="flex justify-end gap-1.5">
                {state.canMoveToApplications ? (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={pending !== null}
                    onClick={() => void run({ action: "moveToApplications" })}
                  >
                    {gt`Move to Applications`}
                  </Button>
                ) : null}
                <Button
                  size="xs"
                  disabled={pending !== null}
                  onClick={() => void run({ action: "open", version })}
                >
                  {state.format === "zip"
                    ? gt`Extract update`
                    : state.format === "AppImage"
                      ? gt`Show AppImage`
                      : gt`Open installer`}
                </Button>
              </div>
            </div>
          ) : null}

          {state.status === "error" ? (
            <div className="space-y-2">
              <p className="text-warning">
                {state.error === "locked"
                  ? state.detail
                    ? gt`Update postponed because files are in use by ${{ detail: state.detail }}.`
                    : gt`Update postponed because installation files are still in use.`
                  : state.error === "rolled-back"
                    ? gt`The new version failed to start, so L4 Code automatically restored your previous version.`
                    : gt`Couldn't finish the update. Try checking for updates again.`}
              </p>
              <div className="flex justify-end gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={pending !== null}
                  onClick={() => void run({ action: "check" })}
                >
                  {gt`Check for updates`}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
