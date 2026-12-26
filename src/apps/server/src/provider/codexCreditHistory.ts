import { type ProviderInstanceId, ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import {
  CREDIT_HISTORY_MS,
  legacyCreditPeriods,
  type CreditPeriod,
} from "@t3tools/provider-core/server/usageLimits";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import {
  CreditSample,
  readProviderStatusCache,
  resolveProviderStatusCachePath,
} from "./providerStatusCache.ts";

const historySchema = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.Literal(1),
    instanceId: Schema.String,
    driver: Schema.Literal("codex"),
    periods: Schema.Array(
      Schema.Struct({
        email: Schema.NonEmptyString,
        workspaceId: Schema.optional(Schema.NonEmptyString),
        windows: Schema.Array(ServerProviderUsageWindow),
        samples: Schema.Array(CreditSample).check(Schema.isMaxLength(7 * 1440 + 3)),
        closed: Schema.optional(Schema.Boolean),
      }),
    ),
  }),
);
const decodeHistory = Schema.decodeUnknownEffect(historySchema);
const encodeHistory = Schema.encodeEffect(historySchema);

export const makeCodexCreditStore = Effect.fn("makeCodexCreditStore")(function* (
  cacheDir: string,
  instanceId: ProviderInstanceId,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const filePath = path.join(cacheDir, "credit-history", instanceId + ".json");
  const driver = ProviderDriverKind.make("codex");
  const now = yield* Clock.currentTimeMillis;
  let migrated = false;
  const read = Effect.gen(function* () {
    if (!(yield* fs.exists(filePath))) {
      migrated = true;
      const oldPath = yield* resolveProviderStatusCachePath({ cacheDir, instanceId });
      return legacyCreditPeriods(yield* readProviderStatusCache(oldPath), { instanceId, driver });
    }
    const data = yield* decodeHistory(yield* fs.readFileString(filePath));
    if (data.instanceId !== instanceId) return [];
    return data.periods;
  });
  const loaded = yield* read.pipe(
    Effect.catch(() =>
      Effect.logWarning("无法读取 Codex 积分历史，等待有效读数。").pipe(Effect.as([])),
    ),
  );
  const initial: readonly CreditPeriod[] = loaded.flatMap((period) => {
    const samples = period.samples.filter((s) => s.at >= now - CREDIT_HISTORY_MS && s.at <= now);
    if (
      !samples.length ||
      !samples.every((s, i) => {
        const previous = samples[i - 1];
        return !previous || (previous.at <= s.at && previous.balance >= s.balance);
      })
    )
      return [];
    return [samples.length === period.samples.length ? period : { ...period, samples }];
  });

  // 同一实例可能同时收到推送和查询结果。按顺序写入最新版本，失败后保留内存记录，下次再试。
  const lock = yield* Semaphore.make(1);
  let saved: readonly CreditPeriod[] | undefined;
  const save = (periods: readonly CreditPeriod[]) =>
    lock
      .withPermits(1)(
        Effect.gen(function* () {
          if (periods === saved) return;
          yield* writeFileStringAtomically({
            filePath,
            contents: yield* encodeHistory({ version: 1, instanceId, driver: "codex", periods }),
          }).pipe(
            Effect.provideService(FileSystem.FileSystem, fs),
            Effect.provideService(Path.Path, path),
          );
          saved = periods;
        }),
      )
      .pipe(Effect.catch(() => Effect.logWarning("Codex 积分历史写入失败，将在下次更新时重试。")));
  if (
    loaded.length &&
    (migrated || loaded.length !== initial.length || loaded.some((p, i) => p !== initial[i]))
  )
    yield* save(initial);
  else saved = initial;
  return { initial, save };
});
