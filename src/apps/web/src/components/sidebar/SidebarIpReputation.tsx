import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuItem } from "../ui/sidebar";
import { Switch } from "../ui/switch";
import { checkIpReputation, ipSourceNames, type IpReputation } from "./ipReputation";

const intervalMinutes = 10;
const interval = intervalMinutes * 60 * 1000;
type Status = "idle" | "checking" | "offline" | "failed" | IpReputation;

function useIpReputation() {
  const [automatic, setAutomatic] = useLocalStorage("l4:ip-reputation:auto", false, Schema.Boolean);
  const [status, setStatus] = useState<Status>("idle");
  const check = () => setStatus(navigator.onLine ? "checking" : "offline");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 切换网络、关闭自动检测或卸载时取消尚未完成的查询。
  useEffect(() => {
    if (status !== "checking") return;
    const controller = new AbortController();
    void checkIpReputation(controller.signal).then((result) => {
      if (!controller.signal.aborted) setStatus(result ?? "failed");
    });
    return () => controller.abort();
  }, [status]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 离线时撤掉旧分数，重连后只在开启自动检测时重新查询。
  useEffect(() => {
    const offline = () => setStatus("offline");
    const online = () => setStatus("idle");
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 手动结果到期也要失效，后台窗口等到重新显示再查询。
  useEffect(() => {
    if (status === "checking" || status === "offline") return;
    if (status !== "idle") {
      const expiry = window.setTimeout(() => setStatus("idle"), interval);
      return () => window.clearTimeout(expiry);
    }
    if (!automatic) return;
    const start = () => {
      if (!document.hidden) setStatus(navigator.onLine ? "checking" : "offline");
    };
    const timer = window.setTimeout(start, 0);
    document.addEventListener("visibilitychange", start);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
    };
  }, [automatic, status]);
  function changeAutomatic(enabled: boolean) {
    setAutomatic(enabled);
    if (!enabled) setStatus("idle");
    else check();
  }
  return { status, check, automatic, changeAutomatic };
}

export function SidebarIpReputation() {
  const gt = useGT();
  const { status, check, automatic, changeAutomatic } = useIpReputation();
  const result = typeof status === "object" ? status : null;
  const score = result?.score;
  const title = gt`IP reputation`;
  const summary =
    status === "checking"
      ? gt`Checking…`
      : status === "offline"
        ? gt`Offline`
        : status === "failed"
          ? gt`No score available. Try again later.`
          : score === undefined
            ? gt`Not checked`
            : `${score}/100`;
  const label = `${title} · ${summary}`;
  const autoLabel = gt`Check every ${{ minutes: intervalMinutes }} minutes`;
  return (
    <SidebarMenuItem className="@container/ip ml-auto flex w-[4.75rem] min-w-7 justify-end peer-[:not([inert])]/undo:hidden @max-[14rem]/tools:not-last:hidden">
      <Popover>
        <SharedTooltipTrigger
          label={label}
          side="top"
          render={
            <PopoverTrigger render={<Button variant="ghost" size="xs" aria-label={label} />} />
          }
        >
          <span className="flex items-center gap-1.5 text-xs tabular-nums text-sidebar-muted-foreground @max-[4.5rem]/ip:gap-1">
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                score === undefined
                  ? "bg-muted-foreground/50"
                  : score >= 80
                    ? "bg-success"
                    : score >= 50
                      ? "bg-warning"
                      : "bg-error",
              )}
            />
            <span className="@max-[4.5rem]/ip:hidden">IP</span>
            <span className="@max-[3rem]/ip:hidden">
              {score ?? (status === "checking" ? "…" : "–")}
            </span>
          </span>
        </SharedTooltipTrigger>
        <PopoverPopup side="top" align="end" width="md">
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <PopoverTitle>{title}</PopoverTitle>
              <span role="status" className="font-medium tabular-nums">
                {summary}
              </span>
            </div>
            {result ? (
              <div className="space-y-1.5 rounded-md bg-muted/60 p-2.5 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="font-mono">
                    {[result.country, result.address].filter(Boolean).join(" · ")}
                  </span>
                  <time>{new Date(result.checkedAt).toLocaleTimeString()}</time>
                </div>
                <div className="flex justify-between gap-2 text-muted-foreground">
                  <span>{result.source}</span>
                  <span>
                    {result.source === "ips.al"
                      ? gt`Reputation score`
                      : gt`100 − risk score (${{ risk: 100 - result.score }})`}
                  </span>
                </div>
              </div>
            ) : null}
            <p className="leading-relaxed text-muted-foreground">
              {gt`Higher scores mean better reputation. This device may use a different IP for AI requests. The score does not predict account restrictions.`}
            </p>
            <div className="space-y-1 text-muted-foreground">
              <p>{gt`Each site you contact sees your IP. Others are tried only if needed.`}</p>
              <p>{ipSourceNames}</p>
            </div>
            <div className="flex items-center justify-between gap-2 border-t pt-3">
              <label className="flex cursor-pointer items-center gap-2">
                <Switch size="sm" checked={automatic} onCheckedChange={changeAutomatic} />
                {autoLabel}
              </label>
              <Button
                size="sm"
                variant="outline"
                disabled={status === "checking" || status === "offline"}
                onClick={check}
              >
                {gt`Check now`}
              </Button>
            </div>
          </div>
        </PopoverPopup>
      </Popover>
    </SidebarMenuItem>
  );
}
