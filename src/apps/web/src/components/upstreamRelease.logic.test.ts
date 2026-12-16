import { expect, it } from "vite-plus/test";
import { nextCheck, shouldNotify, stableRelease } from "./upstreamRelease.logic";

const release = { tag_name: "v0.1.17", draft: false, prerelease: false };
const cache = { version: "0.1.17", checkedAt: 100, failed: false, dismissed: "", until: 0 };

it("accepts only published stable T3 Code tags", () => {
  expect(stableRelease(release)).toBe("0.1.17");
  for (const override of [
    { draft: true },
    { prerelease: true },
    { tag_name: "v0.1.18-nightly.1" },
    { tag_name: "v0.1.18/other" },
    { tag_name: null },
  ]) {
    expect(stableRelease({ ...release, ...override })).toBeUndefined();
  }
});

it("compares the upstream base numerically, and dismisses only the selected release", () => {
  expect(shouldNotify(cache, "0.1.9", 100)).toBe(true);
  expect(shouldNotify(cache, "0.1.17", 100)).toBe(false);
  expect(shouldNotify(cache, "0.2.0", 100)).toBe(false);
  const dismissed = { ...cache, dismissed: cache.version };
  expect(shouldNotify(dismissed, "0.1.16", 100)).toBe(false);
  expect(shouldNotify({ ...dismissed, version: "0.1.18" }, "0.1.16", 100)).toBe(true);
  expect(shouldNotify({ ...dismissed, until: 101 }, "0.1.16", 100)).toBe(false);
  expect(shouldNotify({ ...dismissed, until: 101 }, "0.1.16", 101)).toBe(true);
});

it("reuses fresh checks, backs off on failure and recovers after a clock change", () => {
  expect(nextCheck(cache, 100)).toBe(6 * 3600000);
  expect(nextCheck({ ...cache, failed: true }, 100)).toBe(3600000);
  expect(nextCheck(cache, 100 + 6 * 3600000)).toBe(0);
  expect(nextCheck(cache, 50)).toBe(0);
  expect(nextCheck({ checkedAt: 0, failed: false }, 50)).toBe(0);
});
