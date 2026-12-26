// oxlint-disable effecttsgo/node-builtin-import -- 检测安装包形态、目录边界与写权限，避免原地更新误触开发版或用户目录。
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import type { L4UpdateMode, L4UpdateModeReason } from "@t3tools/contracts/ipc";
import { DIY_APP_ID, DIY_APP_NAME, DIY_VERSION } from "@t3tools/shared/diyBranding";
import type { L4Target } from "./L4UpdateFeed.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

export interface L4InstallManifest {
  readonly schemaVersion: 1;
  readonly productName: string;
  readonly version: string;
  readonly topLevelEntries: readonly string[];
  readonly manifestFiles: readonly string[];
}

export interface L4InstallFacts {
  readonly platform: string;
  readonly target: L4Target | undefined;
  readonly isPackaged: boolean;
  readonly isDefaultApp: boolean;
  readonly execPath: string;
  readonly installPath: string;
  readonly parentPath: string;
  readonly parentWritable: boolean;
  readonly installOrParentIsSymlink: boolean;
  readonly helperExists: boolean;
  // Windows-specific
  readonly manifest: L4InstallManifest | null;
  readonly topLevelEntries: readonly string[];
  readonly protectedDirs: readonly string[];
  readonly isInsideOneDrive: boolean;
  // macOS-specific
  readonly bundleId: string | null;
  readonly isInApplicationsFolder: boolean;
  // Linux-specific
  readonly appImagePath: string | null;
  readonly appDirPath: string | null;
  readonly appImageIsRegularFile: boolean;
  readonly debInstalled: boolean;
  readonly polkitAvailable: boolean;
}

export interface L4InstallDecision {
  readonly mode: L4UpdateMode;
  readonly modeReason: L4UpdateModeReason;
  readonly canMoveToApplications: boolean;
  readonly installPath: string;
  readonly manifestFiles: readonly string[];
}

function pathModule(windows: boolean) {
  return windows ? NodePath.win32 : NodePath.posix;
}

function normalizePathForCompare(p: string, windows: boolean): string {
  const pm = pathModule(windows);
  const resolved = pm.resolve(p).replace(/[\\/]+$/, "");
  return windows ? resolved.toLowerCase() : resolved;
}

function isDriveOrFsRoot(p: string, windows: boolean): boolean {
  const pm = pathModule(windows);
  const resolved = pm.resolve(p);
  return pm.dirname(resolved) === resolved;
}

function isSameOrAncestor(a: string, b: string, windows: boolean): boolean {
  const na = normalizePathForCompare(a, windows);
  const nb = normalizePathForCompare(b, windows);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const sep = windows ? "\\" : "/";
  return nb.startsWith(`${na}${sep}`) || nb.startsWith(`${na}/`);
}

export function resolveL4InstallMode(
  facts: L4InstallFacts,
  expectedVersion: string = DIY_VERSION,
): L4InstallDecision {
  const base = {
    canMoveToApplications: false,
    installPath: facts.installPath,
    manifestFiles: facts.manifest?.manifestFiles ?? [],
  };

  if (!facts.target) {
    return { ...base, mode: "unsupported", modeReason: "unsupported-platform" };
  }

  // 两道独立条件隔离开发版：未打包或 defaultApp 直接判为 dev，禁止原地覆盖。
  if (!facts.isPackaged || facts.isDefaultApp) {
    return { ...base, mode: "dev", modeReason: "dev-build" };
  }

  if (facts.platform === "win32") {
    if (
      !facts.manifest ||
      facts.manifest.schemaVersion !== 1 ||
      facts.manifest.productName !== DIY_APP_NAME ||
      facts.manifest.version !== expectedVersion ||
      facts.manifest.topLevelEntries.length === 0 ||
      facts.manifest.manifestFiles.length === 0
    ) {
      return { ...base, mode: "manual", modeReason: "missing-manifest" };
    }
    if (isDriveOrFsRoot(facts.installPath, true)) {
      return { ...base, mode: "manual", modeReason: "protected-dir" };
    }
    for (const dir of facts.protectedDirs) {
      if (!dir) continue;
      // 安装目录既不能等于受保护目录，也不能包含它们（例如桌面/下载/资料根目录）。
      if (
        normalizePathForCompare(facts.installPath, true) === normalizePathForCompare(dir, true) ||
        isSameOrAncestor(facts.installPath, dir, true)
      ) {
        return { ...base, mode: "manual", modeReason: "protected-dir" };
      }
    }
    // 还要禁止把程序装在 Program Files / Windows 之下。
    for (const systemRoot of facts.protectedDirs) {
      if (!systemRoot) continue;
      const lower = systemRoot.toLowerCase();
      if (
        (lower.includes("\\program files") || lower.endsWith("\\windows")) &&
        isSameOrAncestor(systemRoot, facts.installPath, true)
      ) {
        return { ...base, mode: "manual", modeReason: "protected-dir" };
      }
    }
    if (facts.installOrParentIsSymlink) {
      return { ...base, mode: "manual", modeReason: "symlink" };
    }
    if (facts.isInsideOneDrive) {
      return { ...base, mode: "manual", modeReason: "onedrive" };
    }
    const allowedTop = new Set(facts.manifest.topLevelEntries.map((e) => e.toLowerCase()));
    for (const entry of facts.topLevelEntries) {
      if (!allowedTop.has(entry.toLowerCase())) {
        return { ...base, mode: "manual", modeReason: "foreign-files" };
      }
    }
    if (!facts.parentWritable) {
      return { ...base, mode: "manual", modeReason: "read-only" };
    }
    if (!facts.helperExists) {
      return { ...base, mode: "manual", modeReason: "missing-helper" };
    }
    return { ...base, mode: "self", modeReason: "" };
  }

  if (facts.platform === "darwin") {
    if (facts.installPath.includes("/AppTranslocation/")) {
      return {
        ...base,
        mode: "manual",
        modeReason: "translocated",
        canMoveToApplications: true,
      };
    }
    if (facts.installPath.startsWith("/Volumes/")) {
      return {
        ...base,
        mode: "manual",
        modeReason: "disk-image",
        canMoveToApplications: true,
      };
    }
    if (facts.bundleId !== DIY_APP_ID || !facts.installPath.endsWith(".app")) {
      return { ...base, mode: "manual", modeReason: "missing-manifest" };
    }
    if (facts.installOrParentIsSymlink) {
      return { ...base, mode: "manual", modeReason: "symlink" };
    }
    if (!facts.parentWritable) {
      return {
        ...base,
        mode: "manual",
        modeReason: "read-only",
        canMoveToApplications: !facts.isInApplicationsFolder,
      };
    }
    if (!facts.helperExists) {
      return { ...base, mode: "manual", modeReason: "missing-helper" };
    }
    return { ...base, mode: "self", modeReason: "" };
  }

  if (facts.platform === "linux") {
    if (facts.target.format === "deb") {
      if (!facts.debInstalled || !isSameOrAncestor("/opt/L4 Code", facts.execPath, false)) {
        return { ...base, mode: "manual", modeReason: "uninstalled-deb" };
      }
      if (!facts.polkitAvailable) {
        return { ...base, mode: "manual", modeReason: "no-polkit" };
      }
      return { ...base, mode: "self", modeReason: "" };
    }
    // Linux AppImage：必须校验 APPDIR 是当前 execPath 的上级，防止误覆盖继承自其他 AppImage 的环境变量。
    if (
      !facts.appImagePath ||
      !facts.appDirPath ||
      !NodePath.posix.isAbsolute(facts.appImagePath) ||
      !facts.appImageIsRegularFile ||
      !isSameOrAncestor(facts.appDirPath, facts.execPath, false)
    ) {
      return { ...base, mode: "manual", modeReason: "unverified-appimage" };
    }
    if (!facts.parentWritable) {
      return { ...base, mode: "manual", modeReason: "read-only" };
    }
    return { ...base, installPath: facts.appImagePath, mode: "self", modeReason: "" };
  }

  return { ...base, mode: "unsupported", modeReason: "unsupported-platform" };
}

export function parseInstallManifest(raw: string): L4InstallManifest | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (
      data.schemaVersion !== 1 ||
      typeof data.productName !== "string" ||
      typeof data.version !== "string" ||
      !Array.isArray(data.topLevelEntries) ||
      !Array.isArray(data.manifestFiles)
    ) {
      return null;
    }
    const topLevelEntries = data.topLevelEntries.filter(
      (entry): entry is string => typeof entry === "string" && entry.length > 0,
    );
    const manifestFiles = data.manifestFiles.filter(
      (entry): entry is string => typeof entry === "string" && entry.length > 0,
    );
    if (
      topLevelEntries.length !== data.topLevelEntries.length ||
      manifestFiles.length !== data.manifestFiles.length
    ) {
      return null;
    }
    return {
      schemaVersion: 1,
      productName: data.productName,
      version: data.version,
      topLevelEntries,
      manifestFiles,
    };
  } catch {
    return null;
  }
}

async function probeDirWritable(dir: string): Promise<boolean> {
  const probe = NodePath.join(
    dir,
    `.l4-probe-${process.pid}-${NodeCrypto.randomBytes(4).toString("hex")}`,
  );
  try {
    const handle = await NodeFSP.open(probe, "wx", 0o600);
    await handle.close();
    await NodeFSP.unlink(probe);
    return true;
  } catch {
    await NodeFSP.unlink(probe).catch(() => undefined);
    return false;
  }
}

async function isSymlinkPath(targetPath: string): Promise<boolean> {
  try {
    const stat = await NodeFSP.lstat(targetPath);
    return stat.isSymbolicLink();
  } catch {
    return false;
  }
}

async function readMacBundleId(appBundlePath: string): Promise<string | null> {
  try {
    const plist = await NodeFSP.readFile(
      NodePath.join(appBundlePath, "Contents", "Info.plist"),
      "utf8",
    );
    const match = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
    return match?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

async function commandExists(name: string): Promise<boolean> {
  try {
    await execFile("which", [name], { timeout: 3_000 });
    return true;
  } catch {
    return false;
  }
}

async function isDebPackageInstalled(): Promise<boolean> {
  try {
    const { stdout } = await execFile("dpkg-query", ["-W", "-f=${Status}", "l4code"], {
      timeout: 5_000,
    });
    return stdout.includes("install ok installed");
  } catch {
    return false;
  }
}

export async function collectL4InstallFacts(options: {
  readonly platform: string;
  readonly target: L4Target | undefined;
  readonly isPackaged: boolean;
  readonly isDefaultApp: boolean;
  readonly execPath: string;
  readonly resourcesPath: string;
  readonly stateDir: string;
  readonly userDataDir: string;
  readonly baseDir: string;
  readonly specialDirs: readonly string[];
  readonly isInApplicationsFolder: boolean;
}): Promise<L4InstallFacts> {
  const execReal = await NodeFSP.realpath(options.execPath).catch(() => options.execPath);
  let installPath = NodePath.dirname(execReal);
  if (options.platform === "darwin") {
    // <app>.app/Contents/MacOS/L4 Code -> <app>.app
    installPath = NodePath.resolve(execReal, "..", "..", "..");
  }

  let appImagePath: string | null = null;
  let appDirPath: string | null = null;
  let appImageIsRegularFile = false;
  if (options.platform === "linux" && options.target?.format === "AppImage") {
    const rawAppImage = process.env.APPIMAGE?.trim() ?? null;
    const rawAppDir = process.env.APPDIR?.trim() ?? null;
    appDirPath = rawAppDir;
    if (rawAppImage && NodePath.isAbsolute(rawAppImage)) {
      try {
        const realAppImage = await NodeFSP.realpath(rawAppImage);
        const stat = await NodeFSP.lstat(realAppImage);
        appImageIsRegularFile = stat.isFile() && !stat.isSymbolicLink();
        appImagePath = realAppImage;
        installPath = realAppImage;
      } catch {
        appImagePath = rawAppImage;
      }
    }
  }

  const parentPath = NodePath.dirname(installPath);
  const installOrParentIsSymlink =
    (await isSymlinkPath(installPath)) || (await isSymlinkPath(parentPath));

  let manifest: L4InstallManifest | null = null;
  let topLevelEntries: string[] = [];
  let isInsideOneDrive = false;
  const protectedDirs: string[] = [
    ...options.specialDirs,
    NodeOS.homedir(),
    options.stateDir,
    options.userDataDir,
    options.baseDir,
  ];

  if (options.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA?.trim();
    if (localAppData) {
      protectedDirs.push(NodePath.join(localAppData, DIY_APP_NAME));
    }
    for (const envKey of ["ProgramFiles", "ProgramFiles(x86)", "SystemRoot", "WINDIR"]) {
      const value = process.env[envKey]?.trim();
      if (value) protectedDirs.push(value);
    }
    const profileRoot = process.env.L4CODE_PROFILE_ROOT?.trim();
    if (profileRoot) protectedDirs.push(profileRoot);

    for (const envKey of ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]) {
      const oneDrive = process.env[envKey]?.trim();
      if (oneDrive && isSameOrAncestor(oneDrive, installPath, true)) {
        isInsideOneDrive = true;
      }
    }
    if (installPath.toLowerCase().includes("\\onedrive")) {
      isInsideOneDrive = true;
    }

    try {
      const rawManifest = await NodeFSP.readFile(
        NodePath.join(options.resourcesPath, "l4-install.json"),
        "utf8",
      );
      manifest = parseInstallManifest(rawManifest);
    } catch {
      manifest = null;
    }
    try {
      topLevelEntries = await NodeFSP.readdir(installPath);
    } catch {
      topLevelEntries = [];
    }
  }

  const helperName = options.platform === "win32" ? "l4-update-helper.exe" : "l4-update-helper";
  const helperPath = NodePath.join(options.resourcesPath, "l4-update-helper", helperName);
  const helperExists = await NodeFSP.stat(helperPath)
    .then((s) => s.isFile())
    .catch(() => false);

  const bundleId = options.platform === "darwin" ? await readMacBundleId(installPath) : null;
  const debInstalled =
    options.platform === "linux" && options.target?.format === "deb"
      ? await isDebPackageInstalled()
      : false;
  const polkitAvailable =
    options.platform === "linux" && options.target?.format === "deb"
      ? (await commandExists("pkexec")) && (await commandExists("dpkg"))
      : false;

  const shouldProbeWrite =
    options.isPackaged &&
    !options.isDefaultApp &&
    !(options.platform === "linux" && options.target?.format === "deb") &&
    !(options.platform === "darwin" && installPath.startsWith("/Volumes/"));
  const parentWritable = shouldProbeWrite ? await probeDirWritable(parentPath) : false;

  return {
    platform: options.platform,
    target: options.target,
    isPackaged: options.isPackaged,
    isDefaultApp: options.isDefaultApp,
    execPath: execReal,
    installPath,
    parentPath,
    parentWritable,
    installOrParentIsSymlink,
    helperExists,
    manifest,
    topLevelEntries,
    protectedDirs,
    isInsideOneDrive,
    bundleId,
    isInApplicationsFolder: options.isInApplicationsFolder,
    appImagePath,
    appDirPath,
    appImageIsRegularFile,
    debInstalled,
    polkitAvailable,
  };
}
