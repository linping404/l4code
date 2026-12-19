import { DIY_DOWNLOAD_URL } from "@t3tools/shared/diyBranding";
import { useGT, useLocale } from "gt-react";
import { useEffect, useState } from "react";
import { isL4ReleaseDismissed, type L4UpdateActionRequest, useL4Update } from "./l4Update.logic";
import { SettingsRow } from "./settings/settingsLayout";
import { useSearchableSetting } from "./settings/settingsSearch";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";

export function L4UpdateSettings() {
  const gt = useGT();
  const locale = useLocale();
  const setting = useSearchableSetting();
  const { invoke, state, pending, run } = useL4Update();
  const [now, setNow] = useState(Date.now);

  const snoozeUntil = state?.snoozeUntil ?? 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 延后提醒过期时刷新恢复按钮状态。
  useEffect(() => {
    if (!snoozeUntil || snoozeUntil <= Date.now()) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.max(0, snoozeUntil - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [snoozeUntil]);

  const version = state?.version ?? "";
  const status = pending === "check" ? "checking" : state?.status;
  const mode = state?.mode;

  let modeHint: string | undefined;
  if (mode === "dev") {
    modeHint = gt`Local development build. In-app installation is disabled; use your local build script to sync.`;
  } else if (mode === "manual") {
    switch (state?.modeReason) {
      case "foreign-files":
        modeHint = gt`Automatic replacement is disabled because the install folder contains other files.`;
        break;
      case "protected-dir":
        modeHint = gt`Automatic replacement is disabled for this folder location. Move L4 Code to a dedicated user folder.`;
        break;
      case "onedrive":
        modeHint = gt`Automatic replacement is disabled inside OneDrive folders.`;
        break;
      case "read-only":
        modeHint = gt`Automatic replacement needs write access to the install folder.`;
        break;
      case "translocated":
      case "disk-image":
        modeHint = gt`Move L4 Code to Applications to enable one-click updates.`;
        break;
      case "no-polkit":
        modeHint = gt`No system authorization agent found. Updates will open with the system installer.`;
        break;
      default:
        break;
    }
  }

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
    case "preparing":
      message = gt`Verifying signature and preparing L4 Code ${{ version }}…`;
      break;
    case "staged":
      message =
        state?.error === "auth-cancelled"
          ? gt`Administrator authorization was cancelled. L4 Code ${{ version }} is ready to install.`
          : gt`L4 Code ${{ version }} is verified and ready to install.`;
      instructions = gt`Restarting will close local terminals. Click Restart and update when ready.`;
      break;
    case "restarting":
      message = gt`Restarting to install L4 Code ${{ version }}…`;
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
          message = gt`The release signature or package digest didn't pass verification.`;
          break;
        case "prepare":
          message = gt`Couldn't stage the update. Check free disk space and try again.`;
          break;
        case "locked":
          message = state.detail
            ? gt`Update postponed because files are in use by ${{ detail: state.detail }}.`
            : gt`Update postponed because installation files are still in use.`;
          break;
        case "rolled-back":
          message = gt`The new version failed to start, so L4 Code automatically restored your previous version.`;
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

  const action: { readonly req: L4UpdateActionRequest; readonly label: string } | undefined =
    (() => {
      if (!invoke || status === "disabled" || state?.error === "unsupported") return undefined;
      switch (status) {
        case "available":
          if (mode === "dev") {
            return { req: { action: "check" }, label: gt`Check for updates` };
          }
          if (mode === "self") {
            return { req: { action: "install", version }, label: gt`Update now` };
          }
          return { req: { action: "download", version }, label: gt`Download update` };
        case "downloading":
        case "preparing":
          return { req: { action: "cancel" }, label: gt`Cancel download` };
        case "staged":
          return {
            req: { action: "commit", version },
            label: state?.error === "auth-cancelled" ? gt`Retry install` : gt`Restart and update`,
          };
        case "restarting":
          return undefined;
        case "ready":
          return {
            req: { action: "open", version },
            label:
              state?.format === "zip"
                ? gt`Extract update`
                : state?.format === "AppImage"
                  ? gt`Show AppImage`
                  : gt`Open installer`,
          };
        default:
          return { req: { action: "check" }, label: gt`Check for updates` };
      }
    })();

  const percent = state?.percent ?? 0;
  const dismissed = state ? isL4ReleaseDismissed(state, now) : false;

  return (
    <>
      <SettingsRow
        id={setting("app-version").id}
        title={gt`L4 Code updates`}
        description={
          invoke
            ? gt`Check GitHub for signed L4 Code releases and update this computer.`
            : gt`Download updates from GitHub and install them manually.`
        }
        status={
          invoke ? (
            <>
              <p
                role="status"
                className={
                  status === "error" || state?.error === "auth-cancelled"
                    ? "text-warning"
                    : undefined
                }
              >
                {pending === "open" || pending === "commit" ? gt`Preparing the update…` : message}
              </p>
              {instructions ? <p className="mt-1">{instructions}</p> : null}
              {modeHint ? <p className="mt-1 text-muted-foreground">{modeHint}</p> : null}
            </>
          ) : undefined
        }
        control={
          <div className="flex flex-wrap items-center gap-2">
            {state?.canMoveToApplications ? (
              <Button
                size="sm"
                variant="outline"
                disabled={pending !== null}
                onClick={() => void run({ action: "moveToApplications" })}
              >
                {gt`Move to Applications`}
              </Button>
            ) : null}
            {status === "staged" ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={pending !== null}
                onClick={() => void run({ action: "cancel" })}
              >
                {gt`Cancel`}
              </Button>
            ) : null}
            {action ? (
              <Button
                size="sm"
                variant={
                  status === "staged" || (status === "available" && mode === "self")
                    ? "default"
                    : "outline"
                }
                disabled={!state || pending !== null || status === "checking"}
                onClick={() => void run(action.req)}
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
      {invoke && state && mode !== "dev" && mode !== "unsupported" ? (
        <SettingsRow
          title={gt`L4 Code update notifications`}
          description={gt`Check GitHub every 6 hours in the background and show new L4 Code releases in the sidebar.`}
          control={
            <Switch
              aria-label={gt`L4 Code update notifications`}
              checked={state.autoCheck}
              disabled={pending !== null}
              onCheckedChange={(checked) => void run({ action: "setAutoCheck", enabled: checked })}
            />
          }
        >
          {state.autoCheck && dismissed && version ? (
            <Button
              size="xs"
              variant="ghost"
              disabled={pending !== null}
              onClick={() => void run({ action: "clearNotice" })}
            >
              {gt`Restore notification`} · {version}
            </Button>
          ) : null}
        </SettingsRow>
      ) : null}
    </>
  );
}
