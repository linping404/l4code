import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  trackCreditUsage,
  applyUsageLimitsUpdate,
  resolveUsageLimitsAfterProbe,
} from "./usageLimits.ts";

const checkedAt = "2026-09-03T12:00:00.000Z";
const session = {
  id: "five_hour",
  kind: "session",
  label: "Session",
  usedPercent: 40,
  windowDurationMins: 300,
  resetsAt: "2026-09-03T14:00:00.000Z",
} as const;
const weekly = {
  id: "seven_day",
  kind: "weekly",
  label: "Weekly",
  usedPercent: 20,
  windowDurationMins: 10_080,
} as const;
const published = { checkedAt, windows: [session, weekly] };

describe("applyUsageLimitsUpdate", () => {
  it("averages a rolling day including breaks and resets on top-ups or plan recovery", () => {
    const sample = (
      minutes: number,
      creditBalance: number,
      previous?: ReturnType<typeof trackCreditUsage>,
    ) =>
      trackCreditUsage(
        {
          checkedAt: DateTime.formatIso(
            DateTime.makeUnsafe(Date.parse(checkedAt) + minutes * 60000),
          ),
          windows: [{ ...weekly, id: "secondary", usedPercent: 100 }],
          hasUsageCredits: true,
          creditBalance,
        },
        previous?.samples,
      );
    const start = sample(0, 120);
    expect(sample(0.5, 119, start).limits?.creditRate).toBeUndefined();
    expect(sample(1, 119, start).limits?.creditRate?.perHour).toBe(60);
    const one = sample(3, 115, start);
    expect(one.limits?.creditRate?.perHour).toBe(100);
    expect(sample(3.5, 115, one).limits?.creditRate?.lastSpentAt).toBe(
      one.limits?.creditRate?.lastSpentAt,
    );
    expect(sample(8, 115, one).limits?.creditRate?.perHour).toBe(37.5);
    const current = sample(10, 110, one);
    expect(current.limits?.creditRate?.perHour).toBe(60);
    const increased = (seconds: number, prior: ReturnType<typeof trackCreditUsage>) =>
      trackCreditUsage(
        {
          ...current.limits!,
          checkedAt: DateTime.formatIso(
            DateTime.makeUnsafe(Date.parse(checkedAt) + 600000 + seconds * 1000),
          ),
          creditBalance: 130,
        },
        prior.samples,
        prior.limits,
      );
    const pending = increased(5, current);
    expect(increased(25, pending).limits?.creditRate?.perHour).toBe(60);
    const confirmed = increased(35, pending);
    expect(confirmed.samples).toHaveLength(1);
    expect(confirmed.limits?.creditRate).toBeUndefined();
    expect(confirmed.limits?.creditBalance).toBe(130);
    expect(sample(11, 130, current).samples).toHaveLength(1);
    expect(sample(25, 110, current).limits?.creditRate?.perHour).toBe(24);
    expect(sample(26, 105, current).limits?.creditRate?.perHour).toBeCloseTo(900 / 26);
    expect(
      trackCreditUsage({ ...current.limits!, windows: [weekly] }, current.samples).samples,
    ).toEqual([]);
    let week = sample(0, 10000);
    for (let hour = 1; hour <= 169; hour++) {
      week = sample(hour * 60, 10000 - hour, week);
    }
    expect(week.samples[0]?.balance).toBe(9999);
    expect(week.limits?.creditRate?.observedMs).toBe(24 * 3_600_000);
    expect(week.limits?.creditRate?.perHour).toBe(1);
    const dayStart = sample(0, 6000);
    const morning = sample(60, 5400, dayStart);
    const evening = sample(480, 3600, morning);
    const nextDay = sample(1440, 3600, evening);
    expect(nextDay.limits?.creditRate?.perHour).toBe(100);
    expect(nextDay.limits?.creditRate?.lastSpentAt).toBe(evening.limits?.checkedAt);
    expect(sample(1500, 3600, nextDay).limits?.creditRate?.perHour).toBe(75);
    expect(sample(1500, 3600, nextDay).limits?.creditRate?.observedMs).toBe(24 * 3_600_000);
    expect(sample(1560, 3000, nextDay).limits?.creditRate?.perHour).toBe(100);
    expect(sample(1920, 3600, nextDay).limits?.creditRate).toBeUndefined();
    expect(sample(1921, 3100, evening).limits?.creditRate).toBeUndefined();
  });
  it("merges balance-only updates and clears the amount explicitly", () => {
    const next = applyUsageLimitsUpdate({
      previous: published,
      checkedAt,
      update: { windows: [], creditBalance: 12.34, hasUsageCredits: true },
    });
    expect(next?.creditBalance).toBe(12.34);
    const update = applyUsageLimitsUpdate({
      previous: next,
      checkedAt,
      update: { windows: [{ ...weekly, usedPercent: 100 }] },
    });
    expect(update?.creditBalance).toBe(12.34);
    expect(
      applyUsageLimitsUpdate({
        previous: update,
        checkedAt,
        update: { windows: [], creditBalance: null },
      })?.creditBalance,
    ).toBeNull();
  });
  it("keeps credits across window updates and accepts a credit-only revocation", () => {
    const previous = { ...published, hasUsageCredits: true };
    const next = applyUsageLimitsUpdate({
      previous,
      checkedAt,
      update: { windows: [{ ...weekly, usedPercent: 100 }] },
    });
    expect(next?.hasUsageCredits).toBe(true);
    const revoked = applyUsageLimitsUpdate({
      previous: next,
      checkedAt,
      update: { windows: [], hasUsageCredits: false },
    });
    expect(revoked?.hasUsageCredits).toBe(false);
    expect(revoked?.windows).toEqual(next?.windows);
    expect(
      resolveUsageLimitsAfterProbe({
        published: revoked,
        probed: { ...previous, checkedAt: "2026-09-03T11:59:00.000Z" },
      })?.hasUsageCredits,
    ).toBe(false);
  });
  it("returns the published object itself when no window moved", () => {
    const next = applyUsageLimitsUpdate({
      previous: published,
      checkedAt: "2026-09-03T12:00:05.000Z",
      update: {
        windows: [
          { ...weekly },
          { id: "five_hour", kind: "session", label: "Session", usedPercent: 40 },
        ],
      },
    });
    expect(next).toBe(published);
    expect(
      applyUsageLimitsUpdate({
        previous: published,
        checkedAt,
        update: { windows: [{ ...weekly, overageAllowed: true }] },
      })?.windows.find((window) => window.id === weekly.id)?.overageAllowed,
    ).toBe(true);
    const scoped = { checkedAt, windows: [{ ...weekly, modelIds: ["opencode/a"] }] };
    const providerScoped = { checkedAt, windows: [{ ...weekly, providerIds: ["opencode"] }] };
    expect(
      applyUsageLimitsUpdate({
        previous: providerScoped,
        checkedAt,
        update: { windows: [{ ...weekly, providerIds: ["console-custom"] }] },
      })?.windows[0]?.providerIds,
    ).toEqual(["console-custom"]);
    expect(
      applyUsageLimitsUpdate({
        previous: scoped,
        checkedAt,
        update: { windows: [{ ...weekly, modelIds: ["opencode/a"] }] },
      }),
    ).toBe(scoped);
    expect(
      applyUsageLimitsUpdate({
        previous: scoped,
        checkedAt,
        update: { windows: [{ ...weekly, modelIds: ["opencode/b"] }] },
      })?.windows[0]?.modelIds,
    ).toEqual(["opencode/b"]);
  });

  it("upserts by id and keeps the reset a percent-only update omits", () => {
    const next = applyUsageLimitsUpdate({
      previous: published,
      checkedAt: "2026-09-03T12:00:05.000Z",
      update: {
        windows: [{ id: "five_hour", kind: "session", label: "Session", usedPercent: 55 }],
      },
    });
    expect(next).not.toBe(published);
    expect(next).toEqual({
      checkedAt: "2026-09-03T12:00:05.000Z",
      windows: [{ ...session, usedPercent: 55 }, weekly],
    });
  });
});

describe("resolveUsageLimitsAfterProbe", () => {
  it("uses read order for windows while taking metadata from the successful probe", () => {
    const live = {
      checkedAt: "2026-09-03T12:00:05.000Z",
      windows: [
        { ...session, usedPercent: 95 },
        { ...weekly, usedPercent: 70 },
      ],
      resetCredits: { availableCount: 2 },
      externalUsage: { label: "Old dashboard", url: "https://example.com/old" },
    };
    const probed = {
      ...published,
      windows: [{ ...session, usedPercent: 0 }],
      resetCredits: { availableCount: 1 },
      externalUsage: { label: "Usage dashboard", url: "https://example.com/usage" },
    };

    expect(resolveUsageLimitsAfterProbe({ published: live, probed })).toEqual({
      ...probed,
      checkedAt: live.checkedAt,
      windows: live.windows,
    });

    const sameTime = { ...probed, checkedAt: live.checkedAt };
    const newer = { ...probed, checkedAt: "2026-09-03T12:00:06.000Z" };
    expect(resolveUsageLimitsAfterProbe({ published: live, probed: sameTime })).toEqual(sameTime);
    expect(resolveUsageLimitsAfterProbe({ published: live, probed: newer })).toEqual(newer);
  });

  it("keeps the last good windows through a failed probe but not an unsupported one", () => {
    const failed = { checkedAt, windows: [], unavailable: { reason: "probeFailed" as const } };
    const unsupported = { checkedAt, windows: [], unavailable: { reason: "unsupported" as const } };
    expect(resolveUsageLimitsAfterProbe({ published, probed: failed })).toBe(published);
    expect(resolveUsageLimitsAfterProbe({ published, probed: unsupported })).toBe(unsupported);
    expect(resolveUsageLimitsAfterProbe({ published: undefined, probed: failed })).toBe(failed);
  });
});
