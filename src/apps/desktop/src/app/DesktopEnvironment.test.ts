import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import * as DesktopConfig from "./DesktopConfig.ts";

const defaultInput = {
  dirname: "/repo/apps/desktop/dist-electron",
  homeDirectory: "/Users/alice",
  platform: "darwin",
  processArch: "arm64",
  appVersion: "0.0.22",
  appPath: "/Applications/T3 Code.app/Contents/Resources/app.asar",
  isPackaged: false,
  resourcesPath: "/Applications/T3 Code.app/Contents/Resources",
  runningUnderArm64Translation: false,
} satisfies DesktopEnvironment.MakeDesktopEnvironmentInput;

const layerEnvironment = (
  overrides: Partial<DesktopEnvironment.MakeDesktopEnvironmentInput> = {},
  env: Record<string, string | undefined> = {},
) =>
  DesktopEnvironment.layer({
    ...defaultInput,
    ...overrides,
  }).pipe(
    Layer.provide(
      Layer.mergeAll(NodeServices.layer, NodePath.layerPosix, DesktopConfig.layerTest(env)),
    ),
  );

const makeEnvironment = (
  overrides: Partial<DesktopEnvironment.MakeDesktopEnvironmentInput> = {},
  env: Record<string, string | undefined> = {},
) => DesktopEnvironment.DesktopEnvironment.pipe(Effect.provide(layerEnvironment(overrides, env)));

describe("DesktopEnvironment", () => {
  it.effect("uses the packaged Windows server sidecar as the backend root", () =>
    Effect.gen(function* () {
      const environment = yield* makeEnvironment({
        platform: "win32",
        isPackaged: true,
        appPath: "/install/resources/app.asar",
        resourcesPath: "/install/resources",
      });

      assert.equal(environment.appRoot, "/install/resources/app.asar");
      assert.equal(environment.serverRoot, "/install/resources/server.asar");
      assert.equal(
        environment.backendEntryPath,
        "/install/resources/server.asar/apps/server/dist/bin.mjs",
      );
      assert.equal(
        environment.clientAssetsDir,
        "/install/resources/server.asar/apps/server/dist/client",
      );
    }),
  );

  it.effect("keeps implicit development state separate from production state", () =>
    Effect.gen(function* () {
      const development = yield* makeEnvironment(
        {},
        { VITE_DEV_SERVER_URL: "http://localhost:5173" },
      );
      const production = yield* makeEnvironment();

      assert.equal(development.stateDir, "/Users/alice/.t3/dev");
      assert.equal(production.stateDir, "/Users/alice/.t3/userdata");
    }),
  );

  it.effect("isolates packaged L4 Code from official desktop settings", () =>
    Effect.gen(function* () {
      const input = {
        platform: "win32",
        isPackaged: true,
        appVersion: "0.1.0",
        l4CodeBaseVersion: "0.1.16",
      } as const;
      const inherited = {
        APPDATA: "/official/profile",
        T3CODE_HOME: "/official/data",
        T3CODE_DESKTOP_APP_USER_MODEL_ID: "com.t3tools.t3code",
        VITE_DEV_SERVER_URL: "http://localhost:5173",
      };
      const environment = yield* makeEnvironment(input, inherited);
      assert.equal(environment.displayName, "L4 Code");
      assert.equal(environment.appUserModelId, "local.T3CodeDIY");
      assert.equal(environment.appVersion, "0.1.16");
      assert.isFalse(environment.isDevelopment);
      assert.equal(environment.stateDir, "/Users/alice/AppData/Local/L4 Code/Data/userdata");
      assert.equal(environment.appDataDirectory, "/Users/alice/AppData/Local/L4 Code/Roaming");

      const mac = yield* makeEnvironment({ ...input, platform: "darwin" }, inherited);
      assert.equal(mac.stateDir, "/Users/alice/Library/Application Support/L4 Code/Data/userdata");
      assert.equal(mac.serverRoot, defaultInput.appPath);
      const linux = yield* makeEnvironment(
        { ...input, platform: "linux" },
        {
          ...inherited,
          XDG_DATA_HOME: "/custom/data",
        },
      );
      assert.equal(linux.stateDir, "/custom/data/l4code/Data/userdata");
      assert.equal(linux.appDataDirectory, "/custom/data/l4code/Roaming");
      assert.equal(linux.linuxDesktopEntryName, "local.T3CodeDIY.desktop");
      assert.equal(linux.appUserModelId, "local.T3CodeDIY");
      const isolated = yield* makeEnvironment(input, {
        ...inherited,
        L4CODE_PROFILE_ROOT: "/test/profile",
      });
      assert.equal(isolated.stateDir, "/test/profile/Data/userdata");
      assert.equal(isolated.appDataDirectory, "/test/profile/Roaming");
    }),
  );
});
