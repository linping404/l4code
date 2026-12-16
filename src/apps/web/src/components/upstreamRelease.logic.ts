import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Schema from "effect/Schema";
import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";

const enabledKey = "l4:upstream:notify";
const cacheKey = "l4:upstream:release";
const hour = 3_600_000;
const stableTag = /^v(\d{1,9}\.\d{1,9}\.\d{1,9})$/;
const cacheSchema = Schema.Struct({
  version: Schema.String,
  checkedAt: Schema.Number,
  failed: Schema.Boolean,
  dismissed: Schema.String,
  until: Schema.Number,
});
type Cache = typeof cacheSchema.Type;
const empty: Cache = { version: "", checkedAt: 0, failed: false, dismissed: "", until: 0 };
const readCache = () => readLocalStorageValue(cacheKey, empty, cacheSchema);
export const useReleaseCache = () => useLocalStorage(cacheKey, empty, cacheSchema);
export const useReleaseAlerts = () => useLocalStorage(enabledKey, false, Schema.Boolean);

const releaseSchema = Schema.Struct({
  tag_name: Schema.String,
  draft: Schema.Literal(false),
  prerelease: Schema.Literal(false),
});

export function stableRelease(data: unknown) {
  const release = Schema.decodeUnknownOption(releaseSchema)(data);
  return release._tag === "Some" ? stableTag.exec(release.value.tag_name)?.[1] : undefined;
}

export function shouldNotify(cache: Cache, base: string, now: number) {
  return (
    stableTag.test("v" + cache.version) &&
    compareSemverVersions(cache.version, base) > 0 &&
    (cache.dismissed !== cache.version || (cache.until > 0 && now >= cache.until))
  );
}

export function nextCheck(cache: Pick<Cache, "checkedAt" | "failed">, now: number) {
  if (!cache.checkedAt || cache.checkedAt > now) return 0;
  return Math.max(0, cache.checkedAt + (cache.failed ? hour : 6 * hour) - now);
}

// 同一窗口复用请求。跨窗口获得锁后再次检查缓存，避免多个启动事件重复查询。
let pending: Promise<void> | undefined;
export function checkRelease(source: "about" | "background") {
  if (pending) return pending;
  const check = async () => {
    if (source === "background" && !readLocalStorageValue(enabledKey, false, Schema.Boolean)) {
      return;
    }
    if (nextCheck(readCache(), Date.now()) > 0) return;
    let version: string | undefined;
    try {
      const response = await fetch(
        "https://api.github.com/repos/pingdotgg/t3code/releases/latest",
        {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        },
      );
      if (response.ok) version = stableRelease(await response.json());
    } catch {
      // 离线、超时和无效响应共用失败提示，保留最近一次成功的版本号。
    }
    writeLocalStorageValue(
      cacheKey,
      (old) => ({
        ...old,
        version: version ?? old.version,
        failed: !version,
        checkedAt: Date.now(),
      }),
      empty,
      cacheSchema,
    );
  };
  pending = (navigator.locks ? navigator.locks.request(cacheKey, check) : check()).finally(() => {
    pending = undefined;
  });
  return pending;
}
