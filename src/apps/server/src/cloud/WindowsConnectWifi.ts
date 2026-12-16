import { DIY_APP_ID } from "@t3tools/shared/diyBranding";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { CLOUD_ENDPOINT_RUNTIME_CONFIG, CLOUD_LINKED_USER_ID } from "./config.ts";

const RULE_KEY = "connect-wifi-rule";
// 旧规则可能只授权一个网络。升级后先暂停，用户恢复时移除旧记录。
const Settings = Schema.Struct({ enabled: Schema.Boolean, paused: Schema.Boolean });
const decodeSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Settings,
      Schema.Struct({ paused: Schema.Literal(true) }),
      Schema.Struct({ ssid: Schema.String, paused: Schema.Boolean }),
    ]),
  ),
);
export type Observation = "connected" | "disconnected" | "ethernet" | "unknown";
export type WifiSettings = typeof Settings.Type;

// 物理以太网一旦接通就拦截，包括尚未获得 IP 的网卡。虚拟交换机和 VPN 也可能报告以太网类型。
const observeNetwork = String.raw`
$ErrorActionPreference = 'Stop'
$owner = [System.Diagnostics.Process]::GetProcessById([int]$env:T3_CONNECT_PARENT)
$network = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType=WindowsRuntime]
$ethernet = 'SELECT MediaConnectState, InterfaceOperationalStatus FROM MSFT_NetAdapter WHERE HardwareInterface = TRUE AND (InterfaceType = 6 OR NdisPhysicalMedium = 14)'
while (-not $owner.HasExited) {
  $state = 'disconnected'
  try {
    foreach ($adapter in (Get-CimInstance -Namespace root/StandardCimv2 -Query $ethernet)) {
      if ($adapter.MediaConnectState -eq 1) {
        $state = 'ethernet'
        break
      }
      if ($adapter.MediaConnectState -ne 2 -and $adapter.InterfaceOperationalStatus -ne 6) {
        $state = 'unknown'
      }
    }
    if ($state -eq 'disconnected') {
      foreach ($profile in $network::GetConnectionProfiles()) {
        if ($profile.IsWlanConnectionProfile -and
            $profile.GetNetworkConnectivityLevel().ToString() -in 'LocalAccess','ConstrainedInternetAccess','InternetAccess') {
          $state = 'connected'
          break
        }
      }
    }
  } catch { $state = 'unknown' }
  [Console]::WriteLine($state)
  if ($env:T3_CONNECT_WATCH -ne '1') { break }
  Start-Sleep -Seconds 2
}
`;

function observation(line: string): Observation {
  return line === "connected" || line === "disconnected" || line === "ethernet" ? line : "unknown";
}

export const make = Effect.gen(function* () {
  if ((yield* HostProcess.Platform) !== "win32") return null;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const env = yield* HostProcess.Environment;
  const root = env.SystemRoot || env.SYSTEMROOT || env.windir || "C:\\Windows";
  const shell = `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
  const save = (settings: WifiSettings) =>
    secrets.set(RULE_KEY, new TextEncoder().encode(JSON.stringify(settings)));
  const initial = yield* Effect.gen(function* () {
    const stored = yield* secrets.get(RULE_KEY);
    if (Option.isSome(stored)) {
      const decoded = decodeSettings(new TextDecoder().decode(stored.value));
      if (Option.isNone(decoded)) return "unavailable" as const;
      return "enabled" in decoded.value ? decoded.value : { enabled: true, paused: true };
    }
    if (env.T3CODE_DESKTOP_APP_USER_MODEL_ID !== DIY_APP_ID)
      return { enabled: true, paused: false };
    // 旧版开启限制时会删除记录。保留已关联主机的限制，并在首次关联前记下新主机的选择。
    const enabled =
      Option.isSome(yield* secrets.get(CLOUD_LINKED_USER_ID)) ||
      Option.isSome(yield* secrets.get(CLOUD_ENDPOINT_RUNTIME_CONFIG));
    const settings = { enabled, paused: false };
    yield* save(settings);
    return settings;
  }).pipe(Effect.orElseSucceed(() => "unavailable" as const));
  const command = (watch: boolean) =>
    ChildProcess.make(
      shell,
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", observeNetwork],
      {
        env: {
          SystemRoot: root,
          T3_CONNECT_PARENT: String(process.pid),
          T3_CONNECT_WATCH: watch ? "1" : "0",
        },
        shell: false,
        detached: false,
        stdin: "ignore",
        stderr: "ignore",
        stdout: "pipe",
        forceKillAfter: "1 second",
      },
    );
  const check = spawner.string(command(false)).pipe(
    Effect.timeout("6 seconds"),
    Effect.map((line) => observation(line.trim())),
    Effect.orElseSucceed(() => "unknown" as const),
  );
  // 仅为已配置的隧道保留常驻探测进程。
  const watch = Effect.fnUntraced(function* (report: (state: Observation) => Effect.Effect<void>) {
    return yield* Effect.gen(function* () {
      const probe = yield* spawner.spawn(command(true));
      let lastRead = yield* Clock.currentTimeMillis;
      yield* probe.stdout.pipe(
        Stream.decodeText(),
        Stream.splitLines,
        Stream.timeout("6 seconds"),
        // 睡眠可能冻结超时计时器。跨过长间隔后丢弃管道里的旧结果，沿用探测失败重试流程。
        Stream.mapEffect((line) =>
          Clock.currentTimeMillis.pipe(
            Effect.map((now) => {
              const gap = now - lastRead;
              lastRead = now;
              return gap >= 0 && gap <= 6_000 ? line : null;
            }),
          ),
        ),
        Stream.takeWhile((line) => line !== null),
        Stream.runForEach((line) => report(observation(line))),
      );
    }).pipe(
      Effect.scoped,
      Effect.catch(() => Effect.logWarning("T3 Connect could not read the current Wi-Fi network.")),
      Effect.andThen(report("unknown")),
      Effect.andThen(Effect.sleep("10 seconds")),
      Effect.forever,
      Effect.withTracerEnabled(false),
    );
  });
  return { initial, save, check, watch };
});
