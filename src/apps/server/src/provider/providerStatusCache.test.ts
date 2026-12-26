import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  defaultInstanceIdForDriver,
  ProviderDriverKind,
} from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { createModelCapabilities } from "@t3tools/shared/model";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Path from "effect/Path";
import { makeCodexCreditStore } from "./codexCreditHistory.ts";
import * as FileSystem from "effect/FileSystem";
import { trackCreditUsage } from "@t3tools/provider-core/server/usageLimits";

import {
  hydrateCachedProvider,
  readProviderStatusCache,
  writeProviderStatusCache,
} from "./providerStatusCache.ts";

const emptyCapabilities = createModelCapabilities({ optionDescriptors: [] });
const CODEX_DRIVER = ProviderDriverKind.make("codex");

const makeProvider = (
  provider: ProviderDriverKind,
  overrides?: Partial<ServerProvider>,
): ServerProvider => ({
  instanceId: defaultInstanceIdForDriver(provider),
  driver: provider,
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-04-11T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
  ...overrides,
});

it.layer(NodeServices.layer)("providerStatusCache", (it) => {
  it.effect(
    "migrates once and keeps account history when a failed probe replaces the status cache",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const dir = yield* fs.makeTempDirectoryScoped();
          const checked = yield* DateTime.now;
          const now = DateTime.toEpochMillis(checked);
          const provider = makeProvider(CODEX_DRIVER, {
            auth: { status: "authenticated", email: "Test@example.com", workspaceId: "one" },
            usageLimits: trackCreditUsage(
              {
                checkedAt: DateTime.formatIso(checked),
                creditBalance: 80,
                hasUsageCredits: true,
                windows: [{ id: "secondary", kind: "weekly", label: "Weekly", usedPercent: 100 }],
              },
              [{ at: now - 3600000, balance: 100 }],
            ).limits,
          });
          const filePath = path.join(dir, "codex.json");
          yield* writeProviderStatusCache({ filePath, provider });
          const open = makeCodexCreditStore(dir, provider.instanceId);
          const store = yield* open;
          const period = store.initial[0]!;
          assert.strictEqual(period.email, "test@example.com");
          assert.strictEqual(period.samples.length, 2);
          yield* writeProviderStatusCache({
            filePath,
            provider: makeProvider(CODEX_DRIVER, { auth: { status: "unknown" } }),
          });
          assert.deepStrictEqual((yield* open).initial, store.initial);
          yield* store.save([
            { ...period, workspaceId: "two" },
            period,
            {
              ...period,
              workspaceId: "expired",
              samples: [{ at: now - 8 * 86400000, balance: 5 }],
            },
          ]);
          const reopened = yield* open;
          assert.deepStrictEqual(
            reopened.initial.map((p) => p.workspaceId),
            ["two", "one"],
          );
          assert.isEmpty(
            (yield* makeCodexCreditStore(
              dir,
              defaultInstanceIdForDriver(ProviderDriverKind.make("claudeAgent")),
            )).initial,
          );
        }),
      ),
  );
  it.effect("stores credit history locally without adding samples to client JSON", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const filePath = yield* fs.makeTempFileScoped();
      const checkedAt = "2026-04-11T00:00:00.000Z";
      const tracked = trackCreditUsage(
        {
          checkedAt,
          creditBalance: 110,
          hasUsageCredits: true,
          windows: [{ id: "secondary", kind: "weekly", label: "Weekly", usedPercent: 100 }],
        },
        [{ at: Date.parse(checkedAt) - 3600000, balance: 120 }],
      );
      const provider = makeProvider(CODEX_DRIVER, { usageLimits: tracked.limits });
      assert.notInclude(JSON.stringify(provider), "120");
      yield* writeProviderStatusCache({ filePath, provider });
      const cached = yield* readProviderStatusCache(filePath);
      assert.deepStrictEqual(cached?.creditSamples, tracked.samples);
      assert.strictEqual(cached?.usageLimits?.creditRate?.perHour, 10);
      assert.strictEqual(cached?.usageLimits?.creditRate?.observedMs, 3_600_000);
    }).pipe(Effect.scoped),
  );

  it("hydrates cached provider status while preserving current settings-derived models", () => {
    const cachedCodex = makeProvider(CODEX_DRIVER, {
      checkedAt: "2026-04-10T12:00:00.000Z",
      auth: { status: "authenticated", subscriptionSharing: true },
      models: [
        {
          slug: "gpt-5-mini",
          name: "GPT-5 Mini",
          isCustom: false,
          supportsAudioInput: true,
          capabilities: emptyCapabilities,
        },
      ],
      message: "Cached message",
      skills: [
        {
          name: "github:gh-fix-ci",
          path: "/tmp/skills/gh-fix-ci/SKILL.md",
          enabled: true,
          displayName: "CI Debug",
        },
      ],
    });
    const fallbackCodex = makeProvider(CODEX_DRIVER, {
      auth: { status: "unknown", subscriptionSharing: true },
      models: [
        {
          slug: "gpt-5.4",
          name: "GPT-5.4",
          isCustom: false,
          capabilities: emptyCapabilities,
        },
      ],
      message: "Pending refresh",
    });

    const cliCache = { ...cachedCodex, auth: { status: "authenticated" as const } };
    assert.strictEqual(
      hydrateCachedProvider({ cachedProvider: cliCache, fallbackProvider: fallbackCodex }),
      fallbackCodex,
    );
    assert.deepStrictEqual(
      hydrateCachedProvider({
        cachedProvider: cachedCodex,
        fallbackProvider: fallbackCodex,
      }),
      {
        ...fallbackCodex,
        models: [
          ...fallbackCodex.models,
          {
            slug: "gpt-5-mini",
            name: "GPT-5 Mini",
            isCustom: false,
            supportsAudioInput: false,
            capabilities: emptyCapabilities,
          },
        ],
        installed: cachedCodex.installed,
        version: cachedCodex.version,
        status: cachedCodex.status,
        auth: cachedCodex.auth,
        checkedAt: cachedCodex.checkedAt,
        slashCommands: cachedCodex.slashCommands,
        skills: cachedCodex.skills,
        modelsIncomplete: true,
        message: cachedCodex.message,
      },
    );
  });
});
