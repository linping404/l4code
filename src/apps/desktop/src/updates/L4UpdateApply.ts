// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- 各平台暂存校验、试运行与接力交接；所有易失败步骤都在退出前完成。
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { DIY_APP_NAME } from "@t3tools/shared/diyBranding";
import * as Schema from "effect/Schema";
import { parseInstallManifest } from "./L4InstallMode.ts";
import { l4LaunchedMarkerPath, l4UpdateResultPath } from "./L4UpdateBoot.ts";
import { IntegrityError, type L4Offer, type L4Target, sha256File } from "./L4UpdateFeed.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

export interface StagedL4Update {
  readonly kind: "windows-dir" | "macos-app" | "linux-appimage" | "linux-deb";
  readonly version: string;
  readonly stagedPath: string;
  readonly cleanupPaths: readonly string[];
}

export interface L4ApplyHost {
  readonly platform: string;
  readonly arch: string;
  readonly resourcesPath: string;
  readonly stateDir: string;
  readonly currentVersion: string;
  readonly installPath: string;
  readonly oldManifestFiles: readonly string[];
  readonly reveal: (file: string) => void;
  readonly open: (file: string) => Promise<string>;
  readonly quit: () => void;
  readonly relaunch: () => void;
  readonly relaunchAppImage: (appImagePath: string) => void;
}

export class L4PrepareError extends Schema.TaggedError<L4PrepareError>()("L4PrepareError", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}

const isL4PrepareError = Schema.is(L4PrepareError);

async function checkDiskSpace(dirPath: string, requiredBytes: number): Promise<void> {
  if (typeof NodeFSP.statfs !== "function") return;
  try {
    const stats = await NodeFSP.statfs(dirPath);
    const available = stats.bavail * stats.bsize;
    if (Number.isFinite(available) && available < requiredBytes) {
      throw new L4PrepareError({ reason: "Insufficient disk space for update staging" });
    }
  } catch (error) {
    if (isL4PrepareError(error)) throw error;
  }
}

function withNoAsarSync<T>(fn: () => T): T {
  const proc = process as NodeJS.Process & { noAsar?: boolean };
  const prev = proc.noAsar;
  proc.noAsar = true;
  try {
    return fn();
  } finally {
    proc.noAsar = prev;
  }
}

async function assertNoSymlinksOrEscapes(rootDir: string): Promise<void> {
  const realRoot = await NodeFSP.realpath(rootDir);
  withNoAsarSync(() => {
    const stack: string[] = [realRoot];
    while (stack.length > 0) {
      const current = stack.pop()!;
      const entries = NodeFS.readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        const full = NodePath.join(current, entry.name);
        const stat = NodeFS.lstatSync(full);
        if (stat.isSymbolicLink()) {
          throw new IntegrityError();
        }
        if (stat.isDirectory()) {
          stack.push(full);
        }
      }
    }
  });
}

async function listFilesRelative(rootDir: string): Promise<string[]> {
  return withNoAsarSync(() => {
    const files: string[] = [];
    const walk = (dir: string, relPrefix: string) => {
      const entries = NodeFS.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = NodePath.join(dir, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        const stat = NodeFS.lstatSync(full);
        if (stat.isDirectory() && !stat.isSymbolicLink()) {
          walk(full, rel);
        } else {
          files.push(rel);
        }
      }
    };
    walk(rootDir, "");
    return files;
  });
}

async function verifyExecutableVersion(exePath: string, expectedVersion: string): Promise<void> {
  const env: NodeJS.ProcessEnv = { ...process.env, L4CODE_DISABLE_UPDATE_CHECK: "1" };
  delete env.ELECTRON_RUN_AS_NODE;
  const { stdout } = await execFile(exePath, ["--version"], {
    windowsHide: true,
    timeout: 15_000,
    env,
  });
  if (stdout.trim() !== expectedVersion) {
    throw new L4PrepareError({ reason: `Version check mismatch: got '${stdout.trim()}'` });
  }
}

export async function stageL4Update(
  archiveFile: string,
  offer: L4Offer,
  target: L4Target,
  host: L4ApplyHost,
): Promise<StagedL4Update> {
  // 暂存前复核压缩包/安装包摘要。
  if ((await sha256File(archiveFile)) !== offer.digest) {
    throw new IntegrityError();
  }

  const rand = NodeCrypto.randomBytes(4).toString("hex");
  const parentDir = NodePath.dirname(host.installPath);

  if (target.format === "zip" && host.platform === "win32") {
    await checkDiskSpace(parentDir, offer.size * 3);
    const root = process.env.SystemRoot;
    if (!root) throw new L4PrepareError({ reason: "Missing SystemRoot" });
    const extractDir = NodePath.join(parentDir, `.l4e-${rand}`);
    const stagedPath = NodePath.join(parentDir, `.l4s-${rand}`);
    await NodeFSP.mkdir(extractDir, { recursive: true });
    try {
      await execFile(
        NodePath.join(root, "System32", "tar.exe"),
        ["-xf", archiveFile, "-C", extractDir],
        { windowsHide: true, timeout: 180_000 },
      );
      const extractedApp = NodePath.join(extractDir, DIY_APP_NAME);
      const exe = NodePath.join(extractedApp, `${DIY_APP_NAME}.exe`);
      if (!(await NodeFSP.stat(exe)).isFile()) {
        throw new IntegrityError();
      }
      await assertNoSymlinksOrEscapes(extractedApp);
      const manifestRaw = await NodeFSP.readFile(
        NodePath.join(extractedApp, "resources", "l4-install.json"),
        "utf8",
      );
      const manifest = parseInstallManifest(manifestRaw);
      if (
        !manifest ||
        manifest.productName !== DIY_APP_NAME ||
        manifest.version !== offer.version ||
        manifest.manifestFiles.length === 0
      ) {
        throw new IntegrityError();
      }
      // 核对新清单中的每个文件都存在，可及时发现杀软隔离了原生模块；绕过 Electron ASAR 拦截以便将 .asar 识别为文件。
      withNoAsarSync(() => {
        for (const rel of manifest.manifestFiles) {
          const full = NodePath.join(extractedApp, rel);
          const stat = NodeFS.lstatSync(full);
          if (!stat.isFile() || stat.isSymbolicLink()) {
            throw new L4PrepareError({ reason: `Missing staged file: ${rel}` });
          }
        }
      });
      await NodeFSP.rename(extractedApp, stagedPath);
      await NodeFSP.rm(extractDir, { recursive: true, force: true }).catch(() => undefined);
      await verifyExecutableVersion(
        NodePath.join(stagedPath, `${DIY_APP_NAME}.exe`),
        offer.version,
      );
      return {
        kind: "windows-dir",
        version: offer.version,
        stagedPath,
        cleanupPaths: [stagedPath],
      };
    } catch (error) {
      await NodeFSP.rm(extractDir, { recursive: true, force: true }).catch(() => undefined);
      await NodeFSP.rm(stagedPath, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  if (target.format === "dmg" && host.platform === "darwin") {
    await checkDiskSpace(parentDir, offer.size * 3);
    const mountDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-dmg-"));
    const stagedPath = NodePath.join(parentDir, `.${DIY_APP_NAME}.app.l4s-${rand}`);
    let mounted = false;
    try {
      await execFile(
        "/usr/bin/hdiutil",
        ["attach", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", mountDir, archiveFile],
        { timeout: 60_000 },
      );
      mounted = true;
      const sourceApp = NodePath.join(mountDir, `${DIY_APP_NAME}.app`);
      await execFile("/usr/bin/ditto", [sourceApp, stagedPath], { timeout: 120_000 });
      await execFile("/usr/bin/codesign", ["--verify", "--deep", "--strict", stagedPath], {
        timeout: 30_000,
      });
      const macExe = NodePath.join(stagedPath, "Contents", "MacOS", DIY_APP_NAME);
      const expectedArch = host.arch === "arm64" ? "arm64" : "x86_64";
      await execFile("/usr/bin/lipo", [macExe, "-verify_arch", expectedArch], {
        timeout: 15_000,
      });
      await verifyExecutableVersion(macExe, offer.version);
      return {
        kind: "macos-app",
        version: offer.version,
        stagedPath,
        cleanupPaths: [stagedPath],
      };
    } catch (error) {
      await NodeFSP.rm(stagedPath, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    } finally {
      if (mounted) {
        await execFile("/usr/bin/hdiutil", ["detach", mountDir, "-force"], {
          timeout: 30_000,
        }).catch(() => undefined);
      }
      await NodeFSP.rmdir(mountDir).catch(() => undefined);
    }
  }

  if (target.format === "AppImage" && host.platform === "linux") {
    await checkDiskSpace(parentDir, offer.size * 2);
    const baseName = NodePath.basename(host.installPath);
    const stagedPath = NodePath.join(parentDir, `.${baseName}.l4s-${rand}`);
    try {
      await NodeFSP.copyFile(archiveFile, stagedPath);
      const origMode = await NodeFSP.stat(host.installPath)
        .then((s) => s.mode)
        .catch(() => 0o755);
      await NodeFSP.chmod(stagedPath, (origMode & 0o777) | 0o700);
      const fh = await NodeFSP.open(stagedPath, "r+");
      try {
        await fh.sync();
      } finally {
        await fh.close();
      }
      await verifyExecutableVersion(stagedPath, offer.version);
      return {
        kind: "linux-appimage",
        version: offer.version,
        stagedPath,
        cleanupPaths: [stagedPath],
      };
    } catch (error) {
      await NodeFSP.rm(stagedPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  if (target.format === "deb" && host.platform === "linux") {
    const debDir = NodePath.join(host.stateDir, "l4-update-deb");
    await NodeFSP.mkdir(debDir, { recursive: true, mode: 0o700 });
    await NodeFSP.chmod(debDir, 0o700).catch(() => undefined);
    const stagedPath = NodePath.join(debDir, `l4code-${offer.version}-${rand}.deb`);
    try {
      await NodeFSP.copyFile(archiveFile, stagedPath);
      await NodeFSP.chmod(stagedPath, 0o600);
      if ((await sha256File(stagedPath)) !== offer.digest) {
        throw new IntegrityError();
      }
      const { stdout } = await execFile("dpkg-deb", ["-f", stagedPath, "Package", "Version"], {
        timeout: 15_000,
      });
      const pkgMatch = /^Package:\s*(\S+)/m.exec(stdout);
      const verMatch = /^Version:\s*(\S+)/m.exec(stdout);
      const debPkg = pkgMatch?.[1];
      const debVer = verMatch?.[1];
      if (
        debPkg !== "l4code" ||
        !debVer ||
        (debVer !== offer.version && !debVer.startsWith(`${offer.version}-`))
      ) {
        throw new IntegrityError();
      }
      return {
        kind: "linux-deb",
        version: offer.version,
        stagedPath,
        cleanupPaths: [stagedPath],
      };
    } catch (error) {
      await NodeFSP.rm(stagedPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  throw new L4PrepareError({ reason: `Unsupported staging format: ${target.format}` });
}

async function spawnHelperAndWaitReady(
  helperExe: string,
  jobPath: string,
  cwd: string,
): Promise<{ readonly child: NodeChildProcess.ChildProcess }> {
  const child = NodeChildProcess.spawn(helperExe, [jobPath], {
    cwd,
    detached: true,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });

  await new Promise<void>((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => {
      cleanup();
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new L4PrepareError({ reason: "Timed out waiting for update helper ready signal" }));
    }, 5_000);

    const cleanup = () => {
      clearTimeout(timer);
      child.stdout?.off("data", onData);
      child.off("error", onError);
      child.off("exit", onExit);
    };

    const onData = (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      if (buf.includes("ready\n") || buf.includes("ready\r\n")) {
        cleanup();
        child.stdout?.destroy();
        resolve();
      }
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onExit = (code: number | null) => {
      cleanup();
      reject(
        new L4PrepareError({ reason: `Update helper exited prematurely (${code ?? "signal"})` }),
      );
    };

    child.stdout?.on("data", onData);
    child.once("error", onError);
    child.once("exit", onExit);
  });

  // 保留 stdin 管道直到主进程真正退出（防止 PID 复用），同时 unref 避免阻挡退出。
  child.unref();
  return { child };
}

export type CommitL4Result =
  | { readonly outcome: "restarting" }
  | { readonly outcome: "auth-cancelled" };

export async function commitL4Update(
  staged: StagedL4Update,
  host: L4ApplyHost,
): Promise<CommitL4Result> {
  if (staged.kind === "linux-deb") {
    // DEB 在应用完全运行时先执行 pkexec dpkg -i，取消授权时应用无需任何恢复。
    try {
      await execFile("pkexec", ["dpkg", "-i", "--", staged.stagedPath], {
        timeout: 180_000,
      });
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? (error as { code?: number | string }).code
          : undefined;
      if (code === 126 || code === 127) {
        return { outcome: "auth-cancelled" };
      }
      throw error;
    }
    await NodeFSP.rm(staged.stagedPath, { force: true }).catch(() => undefined);
    host.relaunch();
    return { outcome: "restarting" };
  }

  if (staged.kind === "linux-appimage") {
    const parent = NodePath.dirname(host.installPath);
    const baseName = NodePath.basename(host.installPath);
    const backup = NodePath.join(
      parent,
      `.${baseName}.l4old-${NodeCrypto.randomBytes(4).toString("hex")}`,
    );
    await NodeFSP.link(host.installPath, backup).catch(() => undefined);
    await NodeFSP.rename(staged.stagedPath, host.installPath);
    host.relaunchAppImage(host.installPath);
    return { outcome: "restarting" };
  }

  // Windows ZIP & macOS DMG：将接力程序复制到系统临时目录运行，脱离原安装目录锁。
  const helperName = host.platform === "win32" ? "l4-update-helper.exe" : "l4-update-helper";
  const sourceHelper = NodePath.join(host.resourcesPath, "l4-update-helper", helperName);
  const tempHelperDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-uh-"));
  const tempHelperExe = NodePath.join(tempHelperDir, helperName);
  await NodeFSP.copyFile(sourceHelper, tempHelperExe);
  if (host.platform !== "win32") {
    await NodeFSP.chmod(tempHelperExe, 0o755);
  }

  const token = NodeCrypto.randomBytes(24).toString("hex");
  const stamp = token.slice(0, 10);
  const parent = NodePath.dirname(host.installPath);
  const backupPath = NodePath.join(parent, `.l4o-${stamp}`);
  const failedPath = NodePath.join(parent, `.l4f-${stamp}`);
  const launchExe =
    staged.kind === "macos-app"
      ? NodePath.join(host.installPath, "Contents", "MacOS", DIY_APP_NAME)
      : NodePath.join(host.installPath, `${DIY_APP_NAME}.exe`);
  const oldManifestFiles =
    staged.kind === "macos-app"
      ? await listFilesRelative(host.installPath).catch(() => [])
      : [...host.oldManifestFiles];

  const job = {
    kind: staged.kind,
    installPath: host.installPath,
    stagedPath: staged.stagedPath,
    backupPath,
    failedPath,
    launchExe,
    launchArgs: [`--l4-update-token=${token}`],
    launchWithOpen: staged.kind === "macos-app",
    resultPath: l4UpdateResultPath(host.stateDir),
    launchedMarkerPath: l4LaunchedMarkerPath(host.stateDir, token),
    token,
    fromVersion: host.currentVersion,
    toVersion: staged.version,
    oldManifestFiles,
    lockTimeoutMs: 90_000,
    launchTimeoutMs: 20_000,
  };
  const jobPath = NodePath.join(tempHelperDir, "job.json");
  await NodeFSP.writeFile(jobPath, JSON.stringify(job, null, 2), { mode: 0o600 });

  await spawnHelperAndWaitReady(tempHelperExe, jobPath, tempHelperDir);
  // 接力程序已就绪，触发正常 DesktopLifecycle 退出（保存窗口状态并停止全部后端和隧道）。
  host.quit();
  return { outcome: "restarting" };
}

export async function openManualL4Package(
  file: string,
  offer: L4Offer,
  target: L4Target,
  host: Pick<L4ApplyHost, "reveal" | "open">,
): Promise<string | undefined> {
  if ((await sha256File(file)) !== offer.digest) {
    throw new IntegrityError();
  }
  if (target.format === "zip") {
    const folder = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(file), "Windows-"));
    const root = process.env.SystemRoot;
    if (!root) throw new Error("Missing SystemRoot");
    await execFile(NodePath.join(root, "System32", "tar.exe"), ["-xf", file, "-C", folder], {
      windowsHide: true,
      timeout: 180_000,
    });
    const exe = NodePath.join(folder, DIY_APP_NAME, `${DIY_APP_NAME}.exe`);
    if (!(await NodeFSP.stat(exe)).isFile()) throw new IntegrityError();
    host.reveal(exe);
    return exe;
  }
  if (target.format === "AppImage") {
    await NodeFSP.chmod(file, 0o700);
    host.reveal(file);
    return file;
  }
  if (await host.open(file)) {
    host.reveal(file);
    throw new Error("Could not open installer");
  }
  return undefined;
}
