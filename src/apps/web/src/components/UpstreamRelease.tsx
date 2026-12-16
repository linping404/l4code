import { CLI_RELEASES_PAGE_URL } from "@t3tools/shared/cliRelease";
import { DIY_DOWNLOAD_URL } from "@t3tools/shared/diyBranding";
import { useGT } from "gt-react";
import { ArrowUpCircleIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { APP_VERSION } from "../branding";
import { AboutVersionTitle } from "./settings/AboutVersionTitle";
import { SettingsRow } from "./settings/settingsLayout";
import { useSearchableSetting } from "./settings/settingsSearch";
import { Button } from "./ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "./ui/popover";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { Switch } from "./ui/switch";
import {
  checkRelease,
  nextCheck,
  shouldNotify,
  useReleaseAlerts,
  useReleaseCache,
} from "./upstreamRelease.logic";

function ReleaseLink({ version, showVersion = false }: { version: string; showVersion?: boolean }) {
  const gt = useGT();
  const notes = gt`Release notes`;
  const link = (
    <a
      className="text-diy hover:underline"
      target="_blank"
      rel="noopener noreferrer"
      href={CLI_RELEASES_PAGE_URL + "/tag/v" + encodeURIComponent(version)}
      aria-label={showVersion ? `${version} · ${notes}` : notes}
    >
      {showVersion ? version : notes} ↗
    </a>
  );
  return showVersion ? <SharedTooltipTrigger render={link} label={notes} /> : link;
}

function useReleaseVisibility() {
  const [cache, setCache] = useReleaseCache();
  const [now, setNow] = useState(Date.now);
  const { until } = cache;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 延期到点恢复提示，与获取官方版本的计时器互不影响。
  useEffect(() => {
    if (!until) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, until - Date.now()));
    return () => window.clearTimeout(timer);
  }, [until]);
  return { cache, setCache, visible: shouldNotify(cache, APP_VERSION, now) };
}

export function UpstreamSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const [enabled, setEnabled] = useReleaseAlerts();
  const { cache, setCache, visible } = useReleaseVisibility();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 进入关于页时按缓存有效期查询一次，后台轮询仅由侧栏开关控制。
  useEffect(() => {
    void checkRelease("about");
  }, []);
  const alerts = setting("upstream-notifications");
  return (
    <>
      <SettingsRow
        id={setting("app-version").id}
        title={gt`L4 Code updates`}
        description={gt`Download updates from GitHub and install them manually.`}
        control={
          <Button
            render={<a href={DIY_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer" />}
            variant="outline"
            size="sm"
          >
            {gt`Release notes`} ↗
          </Button>
        }
      />
      <SettingsRow
        title={gt`Official T3 Code`}
        description={
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1" role="status">
            <AboutVersionTitle label={gt`Based on`} />
            <span aria-hidden>·</span>
            {cache.version ? (
              <span>
                {cache.failed ? gt`Last known version` : gt`Latest stable release`}{" "}
                <ReleaseLink version={cache.version} showVersion />
              </span>
            ) : cache.failed ? null : (
              gt`Checking…`
            )}
            {cache.failed && (
              <span className="text-warning">{gt`Check failed. Try again later.`}</span>
            )}
          </span>
        }
      />
      <SettingsRow
        {...alerts}
        description={gt`Check GitHub every 6 hours in the background and show new releases in the sidebar.`}
        control={
          <Switch aria-label={alerts.title} checked={enabled} onCheckedChange={setEnabled} />
        }
      >
        {enabled && cache.dismissed && cache.dismissed === cache.version && !visible ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setCache((old) => ({ ...old, dismissed: "", until: 0 }))}
          >
            {gt`Restore notification`} · {cache.version}
          </Button>
        ) : null}
      </SettingsRow>
    </>
  );
}

export function UpstreamNotice() {
  const gt = useGT();
  const [enabled] = useReleaseAlerts();
  const { cache, setCache, visible } = useReleaseVisibility();
  const { checkedAt, failed, version } = cache;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 按本机缓存安排下一次检查，休眠唤醒后重新核对时间。
  useEffect(() => {
    if (!enabled) return;
    const wake = () => {
      void checkRelease("background");
    };
    const current = Date.now();
    const due = nextCheck({ checkedAt, failed }, current);
    const timer = window.setTimeout(wake, due);
    window.addEventListener("focus", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", wake);
    };
  }, [enabled, checkedAt, failed]);

  if (!enabled || !visible) return null;
  const dismiss = (delay: number) =>
    setCache((old) => ({
      ...old,
      dismissed: version,
      until: delay ? Date.now() + delay : 0,
    }));
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="flex w-full min-w-0 items-center gap-2 rounded-md bg-diy/10 px-2.5 py-1.5 text-xs font-medium text-diy hover:bg-diy/15"
          />
        }
      >
        <ArrowUpCircleIcon className="size-4 shrink-0" />
        <span className="truncate">
          {gt`T3 Code update`} · {version}
        </span>
        <ChevronRightIcon className="ml-auto size-3.5 shrink-0" />
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="md">
        <div className="space-y-3 text-xs">
          <PopoverTitle>
            {gt`T3 Code update`} · {version}
          </PopoverTitle>
          <div className="flex flex-wrap justify-between gap-2 text-muted-foreground">
            <span>
              {gt`Based on T3 Code`} {APP_VERSION}
            </span>
            <ReleaseLink version={version} />
          </div>
          <div className="flex flex-wrap justify-end gap-1">
            <Button
              size="xs"
              variant="ghost"
              onClick={() => dismiss(0)}
            >{gt`Ignore this release`}</Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => dismiss(24 * 3600000)}
            >{gt`Remind me tomorrow`}</Button>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
