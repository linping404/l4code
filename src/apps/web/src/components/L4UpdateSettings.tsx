import type { DesktopBridge, L4UpdateState } from "@t3tools/contracts";
import { DIY_DOWNLOAD_URL } from "@t3tools/shared/diyBranding";
import { useGT, useLocale } from "gt-react";
import { useEffect, useState } from "react";
import { SettingsRow } from "./settings/settingsLayout";
import { useSearchableSetting } from "./settings/settingsSearch";
import { Button } from "./ui/button";

type InvokeUpdate = NonNullable<DesktopBridge["l4Update"]>;
type UpdateAction = Exclude<Parameters<InvokeUpdate>[0]["action"], "status">;

function useL4Update(invoke: InvokeUpdate | undefined) {
  const [state, setState] = useState<L4UpdateState | null>(null);
  const [pending, setPending] = useState<UpdateAction | null>(null);
  const status = state?.status;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 下载在桌面主进程中运行，关于页只在检查或下载期间查询进度。
  useEffect(() => {
    if (!invoke || pending || (status && status !== "checking" && status !== "downloading")) {
      return;
    }
    let stopped = false;
    let timer: number | undefined;
    const read = async () => {
      try {
        const next = await invoke({ action: "status" });
        if (stopped) return;
        setState(next);
        if (next.status === "checking" || next.status === "downloading") {
          timer = window.setTimeout(() => void read(), 500);
        }
      } catch {
        if (stopped) return;
        setState({
          status: "error",
          version: "",
          format: "",
          percent: 0,
          error: status === "downloading" ? "download" : "check",
        });
      }
    };
    if (status === undefined) void read();
    else timer = window.setTimeout(() => void read(), 500);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [invoke, pending, status]);

  async function run(action: UpdateAction) {
    if (!invoke || pending) return;
    setPending(action);
    try {
      setState(
        await invoke(
          action === "download" || action === "open"
            ? { action, version: state?.version ?? "" }
            : { action },
        ),
      );
    } catch {
      setState({
        status: "error",
        version: state?.version ?? "",
        format: state?.format ?? "",
        percent: 0,
        error: action === "check" ? "check" : action === "open" ? "open" : "download",
      });
    } finally {
      setPending(null);
    }
  }
  return { state, pending, run };
}

export function L4UpdateSettings() {
  const gt = useGT();
  const locale = useLocale();
  const setting = useSearchableSetting();
  const invoke = typeof window === "undefined" ? undefined : window.desktopBridge?.l4Update;
  const { state, pending, run } = useL4Update(invoke);
  const version = state?.version ?? "";
  const status = pending === "check" ? "checking" : state?.status;
  let message: string | undefined;
  let instructions: string | undefined;
  switch (status) {
    case "checking":
      message = gt`Checking for updates…`;
      break;
    case "current":
      message = gt`You're on the latest version of L4 Code.`;
      break;
    case "available":
      message = gt`L4 Code ${{ version }} is available.`;
      break;
    case "downloading":
      message = gt`Downloading L4 Code ${{ version }}…`;
      break;
    case "ready":
      message = gt`L4 Code ${{ version }} is verified and saved in Downloads.`;
      switch (state?.format) {
        case "zip":
          instructions = gt`Extract the update to a new folder. Finish running tasks and quit L4 Code before opening the new app.`;
          break;
        case "AppImage":
          instructions = gt`Finish running tasks and quit L4 Code before opening the new AppImage. Keep the previous file for rollback.`;
          break;
        default:
          instructions = gt`Finish running tasks and quit L4 Code before installing the update.`;
      }
      break;
    case "disabled":
      message = gt`In-app updates are unavailable for this installation.`;
      break;
    case "error":
      switch (state?.error) {
        case "check":
          message = gt`Couldn't check for L4 Code updates. Try again or visit GitHub.`;
          break;
        case "verify":
          message = gt`The downloaded package didn't pass verification. Check for updates to try again.`;
          break;
        case "open":
          message = gt`Couldn't open the update. Check the Downloads folder or visit GitHub.`;
          break;
        case "unsupported":
          message = gt`There is no update package for this installation. Visit GitHub for available packages.`;
          break;
        default:
          message = gt`Couldn't download the L4 Code update. Try again or visit GitHub.`;
      }
  }

  const action = (() => {
    if (!invoke || status === "disabled" || state?.error === "unsupported") return undefined;
    switch (status) {
      case "available":
        return { id: "download", label: gt`Download update` } as const;
      case "downloading":
        return { id: "cancel", label: gt`Cancel download` } as const;
      case "ready":
        return {
          id: "open",
          label:
            state?.format === "zip"
              ? gt`Extract update`
              : state?.format === "AppImage"
                ? gt`Show AppImage`
                : gt`Open installer`,
        } as const;
      default:
        return { id: "check", label: gt`Check for updates` } as const;
    }
  })();
  const percent = state?.percent ?? 0;
  return (
    <SettingsRow
      id={setting("app-version").id}
      title={gt`L4 Code updates`}
      description={
        invoke
          ? gt`Check GitHub for a stable release and download the package for this computer.`
          : gt`Download updates from GitHub and install them manually.`
      }
      status={
        invoke ? (
          <>
            <p role="status" className={status === "error" ? "text-warning" : undefined}>
              {pending === "open" ? gt`Preparing the update…` : message}
            </p>
            {instructions ? <p className="mt-1">{instructions}</p> : null}
          </>
        ) : undefined
      }
      control={
        <div className="flex flex-wrap items-center gap-2">
          {action ? (
            <Button
              size="sm"
              variant="outline"
              disabled={!state || pending !== null || status === "checking"}
              onClick={() => void run(action.id)}
            >
              {action.label}
            </Button>
          ) : null}
          <Button
            render={<a href={DIY_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer" />}
            variant="outline"
            size="sm"
          >
            {gt`Release notes`} ↗
          </Button>
        </div>
      }
    >
      {status === "downloading" ? (
        <div className="flex max-w-md items-center gap-2">
          <progress
            aria-label={gt`L4 Code update download progress`}
            className="h-2 w-full accent-primary"
            max={100}
            value={percent}
          />
          <span aria-hidden="true" className="text-xs tabular-nums text-muted-foreground">
            {new Intl.NumberFormat(locale, { style: "percent" }).format(percent / 100)}
          </span>
        </div>
      ) : null}
    </SettingsRow>
  );
}
