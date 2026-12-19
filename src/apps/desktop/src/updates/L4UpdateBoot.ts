// oxlint-disable effecttsgo/node-builtin-import -- 新版启动极早期（后端与数据库迁移之前）向状态目录写启动确认标记。
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const TOKEN_PREFIX = "--l4-update-token=";
const TOKEN_RE = /^[a-f0-9]{32,64}$/;

export function extractL4UpdateToken(argv: readonly string[]): string | null {
  for (const arg of argv) {
    if (!arg.startsWith(TOKEN_PREFIX)) continue;
    const token = arg.slice(TOKEN_PREFIX.length);
    if (TOKEN_RE.test(token)) return token;
  }
  return null;
}

export function resolveL4EarlyStateDir(
  // oxlint-disable-next-line t3code/no-global-process-runtime -- 启动极早期在构建 Effect HostProcess 之前执行。
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = NodeOS.homedir(),
): string {
  const override = env.L4CODE_PROFILE_ROOT?.trim();
  if (override && NodePath.isAbsolute(override)) {
    return NodePath.join(override, "Data", "userdata");
  }
  if (platform === "win32") {
    return NodePath.join(homeDir, "AppData", "Local", "L4 Code", "Data", "userdata");
  }
  if (platform === "darwin") {
    return NodePath.join(homeDir, "Library", "Application Support", "L4 Code", "Data", "userdata");
  }
  const xdgData = env.XDG_DATA_HOME?.trim() || NodePath.join(homeDir, ".local", "share");
  return NodePath.join(xdgData, "l4code", "Data", "userdata");
}

export function l4LaunchedMarkerPath(stateDir: string, token: string): string {
  return NodePath.join(stateDir, `l4-update-launched-${token}.txt`);
}

export function l4UpdateResultPath(stateDir: string): string {
  return NodePath.join(stateDir, "l4-update-result.json");
}

export function acknowledgeL4UpdateLaunch(
  argv: readonly string[] = process.argv,
  stateDir: string = resolveL4EarlyStateDir(),
): boolean {
  const token = extractL4UpdateToken(argv);
  if (!token) return false;
  try {
    if (!NodeFS.existsSync(stateDir)) return false;
    NodeFS.writeFileSync(l4LaunchedMarkerPath(stateDir, token), `${token}\n`, "utf8");
    return true;
  } catch {
    return false;
  }
}
