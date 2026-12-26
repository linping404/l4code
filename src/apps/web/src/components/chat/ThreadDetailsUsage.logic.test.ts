import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  UsageLimitSourceSnapshot,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { describe, expect, it } from "vite-plus/test";

import {
  poolSources,
  resolveComposerQuota,
  resolveThreadDetailsLimits,
} from "./ThreadDetailsUsage.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");
const instanceId = ProviderInstanceId.make("claudeAgent");

function limitsAt(usedPercent: number): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: [
      {
        id: "five_hour",
        kind: "session",
        label: "Session",
        usedPercent,
        windowDurationMins: 300,
        resetsAt: "2026-10-30T13:17:00.000Z",
      },
    ],
  };
}

const unsupported: ServerProviderUsageLimits = {
  checkedAt,
  windows: [],
  unavailable: { reason: "unsupported" },
};

function claudeInstance(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId,
    driver: claude,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: {
      status: "authenticated",
      type: "customEndpoint",
      label: "Custom API endpoint",
      endpoint: "http://127.0.0.1:8317",
    },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

interface HubAccountInput {
  readonly id: string;
  readonly driver?: ProviderDriverKind;
  readonly models?: readonly string[];
  readonly limits: ServerProviderUsageLimits;
}

function hub(
  label: string,
  accounts: readonly HubAccountInput[],
  origin = "http://127.0.0.1:8317",
): UsageLimitSourceSnapshot {
  return {
    id: UsageLimitSourceId.make(label),
    kind: "cliproxy",
    label,
    origin,
    checkedAt,
    accounts: accounts.map((account) => ({
      id: account.id,
      driver: account.driver ?? claude,
      ...(account.models ? { models: account.models } : {}),
      usageLimits: account.limits,
    })),
  };
}

function shown(
  own: ServerProviderUsageLimits,
  sources: readonly UsageLimitSourceSnapshot[],
  model: string | null,
) {
  const resolved = resolveThreadDetailsLimits(
    instanceId,
    model,
    [claudeInstance(own)],
    sources,
    now,
  );
  if (resolved?.kind !== "pool") return resolved;
  return {
    kind: resolved.kind,
    rows: resolved.windows.map((window) => ({
      label: window.label,
      left: window.remainingPercent,
      accounts: window.members.length,
      from: poolSources(window),
    })),
  };
}

describe("resolveThreadDetailsLimits", () => {
  it("prefers Codex five-hour quota until weekly exhaustion, even with reversed slots", () => {
    const session = { ...limitsAt(10).windows[0]!, id: "secondary" };
    const weekly = {
      ...session,
      id: "primary",
      kind: "weekly" as const,
      label: "Weekly",
      windowDurationMins: 10080,
      usedPercent: 95,
    };
    const current = (windows: ServerProviderUsageLimits["windows"]) =>
      resolveComposerQuota(
        instanceId,
        "chosen",
        [{ ...claudeInstance({ checkedAt, windows }), driver: codex }],
        [],
        now,
      )[0];
    expect(current([weekly, session])?.left).toBe(90);
    expect(current([{ ...weekly, usedPercent: 100 }, session])?.label).toBe("Weekly");
    expect(current([weekly, { ...session, usedPercent: 100 }])?.left).toBe(0);
    expect(current([weekly, { ...session, resetsAt: checkedAt }])?.left).toBe(5);
  });

  it("never colors another account or model with stale or unauthorized quota", () => {
    const scoped = {
      ...limitsAt(35),
      windows: [
        { ...limitsAt(35).windows[0]!, modelIds: ["chosen"] },
        { ...limitsAt(98).windows[0]!, id: "other", modelIds: ["unrelated"] },
        { ...limitsAt(100).windows[0]!, id: "expired", resetsAt: checkedAt },
      ],
    };
    const providers = [claudeInstance(scoped)];
    expect(
      resolveComposerQuota(instanceId, "chosen", providers, [], now).map((row) => row.left),
    ).toEqual([65]);
    expect(
      resolveComposerQuota(ProviderInstanceId.make("missing"), "chosen", providers, [], now),
    ).toEqual([]);
    expect(
      resolveComposerQuota(
        instanceId,
        "chosen",
        [claudeInstance({ ...scoped, needsUsageAccess: true })],
        [],
        now,
      ),
    ).toEqual([]);
  });
  it("pools only the accounts the hub routes the model to, even of another driver", () => {
    const sources = [
      hub("Hub", [
        { id: "a.json", models: ["claude-opus-5-5"], limits: limitsAt(10) },
        { id: "c.json", driver: codex, models: ["gpt-5.6-sol"], limits: limitsAt(30) },
      ]),
    ];
    expect(shown(unsupported, sources, "gpt-5.6-sol[1m]")).toEqual({
      kind: "pool",
      rows: [{ label: "Session", left: 70, accounts: 1, from: { hubs: ["Hub"], signedIn: false } }],
    });
  });
});
