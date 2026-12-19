import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { PROVIDER_IP_SOURCES, type ProviderIpReputation } from "@t3tools/contracts";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuItem } from "../ui/sidebar";
import { Switch } from "../ui/switch";
import { ipCheckTargetAtom, type IpCheckTarget } from "./ipReputation";

const sourceLinks = {
  IPfastcheck: "https://ipfastcheck.com/",
  IPQuery: "https://ipquery.io/",
  "ips.al": "https://ips.al/",
  IPOK: "https://ipok.io/",
};

const intervalMinutes = 10;
const interval = intervalMinutes * 60 * 1000;
type Status = "idle" | "checking" | "offline" | "failed" | "mismatch" | ProviderIpReputation;

function useIpReputation(target: IpCheckTarget) {
  const request = useAtomCommand(serverEnvironment.checkProviderIp, { reportFailure: false });
  const lookup = useEffectEvent(async (current: IpCheckTarget, signal: AbortSignal) => {
    const result = await request(current, { signal });
    return result._tag === "Success" ? result.value : null;
  });
  const [automatic, setAutomatic] = useLocalStorage("l4:ip-reputation:auto", false, Schema.Boolean);
  const [status, setStatus] = useState<Status>("idle");
  const check = () => setStatus(navigator.onLine ? "checking" : "offline");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 切换网络、关闭自动检测或卸载时取消尚未完成的查询。
  useEffect(() => {
    if (status !== "checking") return;
    const controller = new AbortController();
    void lookup(target, controller.signal).then((result) => {
      if (!controller.signal.aborted) setStatus(result ?? "failed");
    });
    return () => controller.abort();
  }, [status, target]);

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
  const target = useAtomValue(ipCheckTargetAtom);
  if (!target) return null;
  return <IpReputationIndicator key={JSON.stringify(target)} target={target} />;
}

function IpReputationIndicator({ target }: { target: IpCheckTarget }) {
  const gt = useGT();
  const { status, check, automatic, changeAutomatic } = useIpReputation(target);
  const result = typeof status === "object" ? status : null;
  const score = result?.score;
  const estimated = target.input.target === "gemini";
  const reference = result?.reference;
  const origin = !estimated
    ? target.input.target
    : reference && reference !== "both"
      ? reference
      : "chatgpt.com + api.anthropic.com";
  const validCount = result
    ? PROVIDER_IP_SOURCES.filter((name) => result.scores[name] !== null).length
    : 0;
  const displayScore =
    score === undefined ? undefined : `${estimated ? "≈" : ""}${Number(score.toFixed(2))}`;
  const average = result ? `${gt`Average`} (${validCount}/${PROVIDER_IP_SOURCES.length})` : null;
  const longScore = (displayScore?.length ?? 0) > 4;
  const title = gt`IP reputation`;
  const summary =
    status === "mismatch"
      ? gt`AI service IPs differ`
      : status === "checking"
        ? gt`Checking…`
        : status === "offline"
          ? gt`Offline`
          : status === "failed"
            ? gt`No score available. Try again later.`
            : score === undefined
              ? gt`Not checked`
              : `${displayScore}/100`;
  const label = [title, average, summary].filter(Boolean).join(" · ");
  const autoLabel = gt`Check every ${{ minutes: intervalMinutes }} minutes`;
  return (
    <SidebarMenuItem
      className={cn(
        "@container/ip ml-auto flex min-w-7 justify-end peer-[:not([inert])]/undo:hidden @max-[14rem]/tools:not-last:hidden",
        longScore ? "w-[5.75rem]" : "w-[4.75rem]",
      )}
    >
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
                status === "mismatch"
                  ? "bg-warning"
                  : score === undefined
                    ? "bg-muted-foreground/50"
                    : score >= 80
                      ? "bg-success"
                      : score >= 50
                        ? "bg-warning"
                        : "bg-error",
              )}
            />
            <span className={longScore ? "@max-[5.5rem]/ip:hidden" : "@max-[4.5rem]/ip:hidden"}>
              IP
            </span>
            <span className={longScore ? "@max-[4.25rem]/ip:hidden" : "@max-[3rem]/ip:hidden"}>
              {displayScore ?? (status === "checking" ? "…" : status === "mismatch" ? "!" : "–")}
            </span>
          </span>
        </SharedTooltipTrigger>
        <PopoverPopup side="top" align="end" width="md">
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <PopoverTitle>{title}</PopoverTitle>
              <div className="flex flex-wrap items-baseline justify-end gap-x-2 tabular-nums">
                {average ? <span className="text-muted-foreground">{average}</span> : null}
                <span role="status" className="font-medium">
                  {summary}
                </span>
              </div>
            </div>
            <div className="break-words text-muted-foreground">
              <span className="font-mono">{origin}</span>
            </div>
            {result ? (
              <div className="space-y-1.5 rounded-md bg-muted/60 p-2.5 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="font-mono">
                    {[result.country, result.address].filter(Boolean).join(" · ")}
                  </span>
                  <time>{new Date(result.checkedAt).toLocaleTimeString()}</time>
                </div>
                <div className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2 gap-y-1.5 border-t pt-2">
                  {PROVIDER_IP_SOURCES.map((name) => {
                    const value = result.scores[name];
                    return (
                      <div key={name} className="contents">
                        <a
                          href={sourceLinks[name]}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline decoration-muted-foreground/40 underline-offset-2 hover:decoration-current"
                        >
                          {name}
                        </a>
                        <span className="text-right text-muted-foreground">
                          {value === null
                            ? null
                            : name === "ips.al"
                              ? gt`Reputation score`
                              : gt`100 − risk score (${{ risk: 100 - value }})`}
                        </span>
                        <span className="min-w-6 text-right font-medium">{value ?? "–"}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {status === "mismatch" ? (
              <p className="text-muted-foreground">{gt`No IP was sent for scoring.`}</p>
            ) : (
              <>
                <p className="leading-relaxed text-muted-foreground">
                  {estimated
                    ? gt`Gemini estimate only. The actual IP may differ.`
                    : gt`Same-domain check. The model request may use a different IP.`}
                </p>
                <div className="space-y-1 text-muted-foreground">
                  <p>{gt`All four sites receive the detected IP. Only valid scores count toward the average.`}</p>
                  {!result ? <p>{PROVIDER_IP_SOURCES.join(" · ")}</p> : null}
                </div>
              </>
            )}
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
