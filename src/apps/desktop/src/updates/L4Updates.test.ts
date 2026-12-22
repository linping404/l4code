// oxlint-disable effecttsgo/node-builtin-import -- 使用临时目录与内存 HTTP 客户端测试离线验签、安装模式矩阵与更新状态机。
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { DIY_APP_ID, DIY_APP_NAME } from "@t3tools/shared/diyBranding";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  type L4InstallDecision,
  type L4InstallFacts,
  resolveL4InstallMode,
} from "./L4InstallMode.ts";
import {
  acknowledgeL4UpdateLaunch,
  extractL4UpdateToken,
  l4LaunchedMarkerPath,
  l4UpdateResultPath,
} from "./L4UpdateBoot.ts";
import {
  checkSignedL4Release,
  downloadSignedL4Package,
  type L4HttpClient,
  type L4HttpResponse,
  l4Target,
  l4Version,
} from "./L4UpdateFeed.ts";
import { type L4UpdatePublicKey, verifySignedL4Manifest } from "./L4UpdateKeys.ts";
import { makeL4UpdaterController } from "./L4Updates.ts";

function makeTestKeys() {
  const k1 = NodeCrypto.generateKeyPairSync("ed25519");
  const k2 = NodeCrypto.generateKeyPairSync("ed25519");
  const publicKeys: L4UpdatePublicKey[] = [
    {
      id: "k1",
      spkiDerBase64: k1.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    },
    {
      id: "k2",
      spkiDerBase64: k2.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    },
  ];
  const sign = (manifestObj: object, keyId: "k1" | "k2" = "k1") => {
    const raw = Buffer.from(`${JSON.stringify(manifestObj, null, 2)}\n`, "utf8");
    const priv = keyId === "k1" ? k1.privateKey : k2.privateKey;
    const sig = NodeCrypto.sign(null, raw, priv);
    const sigText = JSON.stringify({
      schemaVersion: 1,
      keyId,
      algorithm: "ed25519",
      signature: sig.toString("base64"),
    });
    return { raw, sigText };
  };
  return { publicKeys, sign };
}

const version = "99.2.0";
const target = l4Target("linux", "x64", true)!;
const assetName = `L4-Code-${version}-linux-x64.deb`;
const payload = Buffer.from("abc");
const payloadSha = NodeCrypto.createHash("sha256").update(payload).digest("hex");
const tagPrefix = "https://github.com/linping404/l4code/releases/tag/v";

function makeManifestObj(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    version,
    tag: `v${version}`,
    minSelfUpdateFrom: "0.2.3",
    assets: {
      [target.key]: {
        name: assetName,
        size: payload.byteLength,
        sha256: payloadSha,
      },
    },
    ...overrides,
  };
}

function makeMockHttp(routes: Record<string, () => L4HttpResponse>): L4HttpClient {
  return {
    async request(req) {
      const handler = routes[req.url];
      if (!handler) {
        return { status: 404, location: null, contentLength: null };
      }
      const res = handler();
      if (res.body && req.onChunk) {
        await req.onChunk(res.body);
        const { body: _ignored, ...rest } = res;
        return rest;
      }
      return res;
    },
  };
}

function makeWindowsFacts(overrides: Partial<L4InstallFacts> = {}): L4InstallFacts {
  return {
    platform: "win32",
    target: l4Target("win32", "x64", false),
    isPackaged: true,
    isDefaultApp: false,
    execPath: "C:\\Users\\alice\\AppData\\Local\\Programs\\L4 Code\\L4 Code.exe",
    installPath: "C:\\Users\\alice\\AppData\\Local\\Programs\\L4 Code",
    parentPath: "C:\\Users\\alice\\AppData\\Local\\Programs",
    parentWritable: true,
    installOrParentIsSymlink: false,
    helperExists: true,
    manifest: {
      schemaVersion: 1,
      productName: DIY_APP_NAME,
      version: "0.2.3",
      topLevelEntries: ["L4 Code.exe", "resources"],
      manifestFiles: ["L4 Code.exe", "resources/app.asar"],
    },
    topLevelEntries: ["L4 Code.exe", "resources"],
    protectedDirs: [
      "C:\\Users\\alice\\Desktop",
      "C:\\Users\\alice\\Downloads",
      "C:\\Users\\alice\\Documents",
      "C:\\Users\\alice",
      "C:\\Users\\alice\\AppData\\Local\\L4 Code",
      "C:\\Program Files",
      "C:\\Windows",
    ],
    isInsideOneDrive: false,
    bundleId: null,
    isInApplicationsFolder: false,
    appImagePath: null,
    appDirPath: null,
    appImageIsRegularFile: false,
    debInstalled: false,
    polkitAvailable: false,
    ...overrides,
  };
}

describe("L4 Code signed manifest verification", () => {
  it("verifies manifests signed with primary or backup key and rejects tampering", () => {
    const { publicKeys, sign } = makeTestKeys();
    const manifestObj = makeManifestObj();

    const s1 = sign(manifestObj, "k1");
    expect(verifySignedL4Manifest(s1.raw, s1.sigText, version, publicKeys).version).toBe(version);

    const s2 = sign(manifestObj, "k2");
    expect(verifySignedL4Manifest(s2.raw, s2.sigText, version, publicKeys).version).toBe(version);

    // 篡改一个字节必须拒签
    const tampered = Buffer.from(s1.raw);
    tampered[0] = (tampered[0] ?? 0) ^ 0x01;
    expect(() => verifySignedL4Manifest(tampered, s1.sigText, version, publicKeys)).toThrow();

    // 版本不匹配必须拒签
    expect(() => verifySignedL4Manifest(s1.raw, s1.sigText, "99.2.1", publicKeys)).toThrow();

    // 未知密钥必须拒签
    const wrongSig = s1.sigText.replace('"k1"', '"k9"');
    expect(() => verifySignedL4Manifest(s1.raw, wrongSig, version, publicKeys)).toThrow();
  });

  it("offers a Windows-only release exclusively on Windows and rejects empty manifests", async () => {
    const { publicKeys, sign } = makeTestKeys();
    const empty = sign(makeManifestObj({ assets: {} }));
    expect(() => verifySignedL4Manifest(empty.raw, empty.sigText, version, publicKeys)).toThrow();
    const win = l4Target("win32", "x64", false)!;
    const name = `L4-Code-${version}-windows-x64.zip`;
    const { raw, sigText } = sign(
      makeManifestObj({
        assets: { [win.key]: { name, size: payload.byteLength, sha256: payloadSha } },
      }),
    );
    const base = "https://github.com/linping404/l4code/releases/";
    const url = `${base}download/v${version}/L4-Code-${version}-release.json`;
    const http = makeMockHttp({
      [base + "latest"]: () => ({
        status: 302,
        location: tagPrefix + version,
        contentLength: null,
      }),
      [url]: () => ({ status: 200, location: null, contentLength: raw.length, body: raw }),
      [url + ".sig"]: () => ({
        status: 200,
        location: null,
        contentLength: sigText.length,
        body: Buffer.from(sigText),
      }),
    });
    const opts = {
      signal: new AbortController().signal,
      http,
      publicKeys,
      currentVersion: "0.2.3",
    };
    await expect(checkSignedL4Release({ ...opts, target: win })).resolves.toMatchObject({ name });
    for (const other of [target, l4Target("darwin", "arm64", false)!]) {
      await expect(checkSignedL4Release({ ...opts, target: other })).resolves.toBeUndefined();
    }
  });

  it("rejects invalid release locations and unexpected redirect hosts", async () => {
    expect(l4Version(tagPrefix + version, "0.2.3")).toBe(version);
    expect(l4Version(`${tagPrefix}0.1.0`, "0.2.3")).toBeUndefined();
    for (const loc of [
      null,
      `${tagPrefix}99.2.0-rc`,
      `${tagPrefix}../v99.0.0`,
      `https://example.com/${tagPrefix}${version}`,
    ]) {
      expect(() => l4Version(loc, "0.2.3")).toThrow();
    }

    const { publicKeys } = makeTestKeys();
    const http = makeMockHttp({
      "https://github.com/linping404/l4code/releases/latest": () => ({
        status: 302,
        location: tagPrefix + version,
        contentLength: null,
      }),
      [`https://github.com/linping404/l4code/releases/download/v${version}/L4-Code-${version}-release.json`]:
        () => ({
          status: 302,
          location: "https://evil.example.com/manifest.json",
          contentLength: null,
        }),
      [`https://github.com/linping404/l4code/releases/download/v${version}/L4-Code-${version}-release.json.sig`]:
        () => ({
          status: 200,
          location: null,
          contentLength: 2,
          body: Buffer.from("{}"),
        }),
    });
    await expect(
      checkSignedL4Release({
        target,
        signal: new AbortController().signal,
        http,
        currentVersion: "0.2.3",
        publicKeys,
      }),
    ).rejects.toThrow("Unexpected GitHub redirect");
  });
});

describe("L4 Code install mode safety matrix", () => {
  it("classifies dev builds, Windows safety boundaries, macOS and Linux targets accurately", () => {
    expect(resolveL4InstallMode(makeWindowsFacts({ isPackaged: false }), "0.2.3")).toMatchObject({
      mode: "dev",
      modeReason: "dev-build",
    });
    expect(resolveL4InstallMode(makeWindowsFacts({ isDefaultApp: true }), "0.2.3")).toMatchObject({
      mode: "dev",
      modeReason: "dev-build",
    });
    expect(resolveL4InstallMode(makeWindowsFacts(), "0.2.3")).toMatchObject({
      mode: "self",
      modeReason: "",
    });
    expect(
      resolveL4InstallMode(
        makeWindowsFacts({ topLevelEntries: ["L4 Code.exe", "resources", "my-resume.docx"] }),
        "0.2.3",
      ),
    ).toMatchObject({ mode: "manual", modeReason: "foreign-files" });
    expect(
      resolveL4InstallMode(
        makeWindowsFacts({ installPath: "C:\\Users\\alice\\Downloads" }),
        "0.2.3",
      ),
    ).toMatchObject({ mode: "manual", modeReason: "protected-dir" });
    expect(
      resolveL4InstallMode(
        makeWindowsFacts({ installPath: "C:\\Program Files\\L4 Code" }),
        "0.2.3",
      ),
    ).toMatchObject({ mode: "manual", modeReason: "protected-dir" });
    expect(
      resolveL4InstallMode(makeWindowsFacts({ isInsideOneDrive: true }), "0.2.3"),
    ).toMatchObject({ mode: "manual", modeReason: "onedrive" });
    expect(
      resolveL4InstallMode(makeWindowsFacts({ installOrParentIsSymlink: true }), "0.2.3"),
    ).toMatchObject({ mode: "manual", modeReason: "symlink" });
    expect(resolveL4InstallMode(makeWindowsFacts({ manifest: null }), "0.2.3")).toMatchObject({
      mode: "manual",
      modeReason: "missing-manifest",
    });
    expect(
      resolveL4InstallMode(makeWindowsFacts({ parentWritable: false }), "0.2.3"),
    ).toMatchObject({ mode: "manual", modeReason: "read-only" });
    expect(resolveL4InstallMode(makeWindowsFacts({ helperExists: false }), "0.2.3")).toMatchObject({
      mode: "manual",
      modeReason: "missing-helper",
    });

    // macOS matrix
    const macBase = makeWindowsFacts({
      platform: "darwin",
      target: l4Target("darwin", "arm64", false),
      installPath: "/Applications/L4 Code.app",
      parentPath: "/Applications",
      bundleId: DIY_APP_ID,
      isInApplicationsFolder: true,
    });
    expect(resolveL4InstallMode(macBase, "0.2.3")).toMatchObject({ mode: "self" });
    expect(
      resolveL4InstallMode(
        {
          ...macBase,
          installPath: "/private/var/folders/xx/AppTranslocation/abc/d/L4 Code.app",
        },
        "0.2.3",
      ),
    ).toMatchObject({ mode: "manual", modeReason: "translocated", canMoveToApplications: true });
    expect(
      resolveL4InstallMode({ ...macBase, installPath: "/Volumes/L4 Code/L4 Code.app" }, "0.2.3"),
    ).toMatchObject({ mode: "manual", modeReason: "disk-image", canMoveToApplications: true });

    // Linux AppImage inherited from another app must be rejected
    const linuxAiBase = makeWindowsFacts({
      platform: "linux",
      target: l4Target("linux", "x64", false),
      execPath: "/tmp/.mount_l4code/l4code",
      appDirPath: "/tmp/.mount_l4code",
      appImagePath: "/home/alice/Apps/L4-Code.AppImage",
      appImageIsRegularFile: true,
    });
    expect(resolveL4InstallMode(linuxAiBase, "0.2.3")).toMatchObject({ mode: "self" });
    expect(
      resolveL4InstallMode({ ...linuxAiBase, appDirPath: "/tmp/.mount_cursor" }, "0.2.3"),
    ).toMatchObject({ mode: "manual", modeReason: "unverified-appimage" });

    // Linux DEB extracted without dpkg install must fall back to manual
    const linuxDebBase = makeWindowsFacts({
      platform: "linux",
      target: l4Target("linux", "x64", true),
      execPath: "/opt/L4 Code/l4code",
      debInstalled: true,
      polkitAvailable: true,
    });
    expect(resolveL4InstallMode(linuxDebBase, "0.2.3")).toMatchObject({ mode: "self" });
    expect(resolveL4InstallMode({ ...linuxDebBase, debInstalled: false }, "0.2.3")).toMatchObject({
      mode: "manual",
      modeReason: "uninstalled-deb",
    });
    expect(
      resolveL4InstallMode({ ...linuxDebBase, polkitAvailable: false }, "0.2.3"),
    ).toMatchObject({ mode: "manual", modeReason: "no-polkit" });
  });
});

describe("L4 Code updater controller, scheduling & boot ack", () => {
  it("cleans partial downloads on truncation, wrong digest, or abort", async () => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-dl-"));
    try {
      const offer = {
        name: assetName,
        version,
        size: payload.byteLength,
        digest: payloadSha,
        url: "https://release-assets.githubusercontent.com/pkg",
        selfUpdateAllowed: true,
      };
      for (const body of ["ab", "abcd", "bad", "abc"]) {
        const abort = new AbortController();
        const http: L4HttpClient = {
          async request(req) {
            if (body === "abc") abort.abort();
            await req.onChunk?.(Buffer.from(body));
            return { status: 200, location: null, contentLength: body.length };
          },
        };
        await expect(
          downloadSignedL4Package({
            offer,
            downloadsDir: root,
            signal: abort.signal,
            http,
            onProgress: () => undefined,
          }),
        ).rejects.toThrow();
        expect(await NodeFSP.readdir(root)).toEqual([]);
      }
    } finally {
      await NodeFSP.rm(root, { recursive: true, force: true });
    }
  });

  it("supports one-click install -> staged -> commit, handles DEB auth cancel & background safety", async () => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-ctrl-"));
    const stateDir = NodePath.join(root, "state");
    const downloadsDir = NodePath.join(root, "downloads");
    await NodeFSP.mkdir(stateDir, { recursive: true });
    await NodeFSP.mkdir(downloadsDir, { recursive: true });

    const { publicKeys, sign } = makeTestKeys();
    const { raw, sigText } = sign(makeManifestObj(), "k1");
    const dlBase = `https://github.com/linping404/l4code/releases/download/v${version}/`;
    const http = makeMockHttp({
      "https://github.com/linping404/l4code/releases/latest": () => ({
        status: 302,
        location: tagPrefix + version,
        contentLength: null,
      }),
      [`${dlBase}L4-Code-${version}-release.json`]: () => ({
        status: 200,
        location: null,
        contentLength: raw.byteLength,
        body: raw,
      }),
      [`${dlBase}L4-Code-${version}-release.json.sig`]: () => ({
        status: 200,
        location: null,
        contentLength: sigText.length,
        body: Buffer.from(sigText, "utf8"),
      }),
      [`${dlBase}${assetName}`]: () => ({
        status: 200,
        location: null,
        contentLength: payload.byteLength,
        body: payload,
      }),
    });

    const stageUpdate = vi.fn(async (file: string) => ({
      kind: "linux-deb" as const,
      version,
      stagedPath: file,
      cleanupPaths: [],
    }));
    const commitUpdate = vi
      .fn()
      .mockResolvedValueOnce({ outcome: "auth-cancelled" as const })
      .mockResolvedValueOnce({ outcome: "restarting" as const });
    const broadcasts: string[] = [];
    const decision: L4InstallDecision = {
      mode: "self",
      modeReason: "",
      canMoveToApplications: false,
      installPath: "/opt/L4 Code",
      manifestFiles: [],
    };

    const controller = makeL4UpdaterController(target, {
      platform: "linux",
      arch: "x64",
      resourcesPath: root,
      stateDir,
      currentVersion: "0.2.3",
      disableAutoCheck: true,
      publicKeys,
      http,
      downloads: () => downloadsDir,
      reveal: vi.fn(),
      open: vi.fn(async () => ""),
      quit: vi.fn(),
      relaunch: vi.fn(),
      relaunchAppImage: vi.fn(),
      broadcast: (s) => broadcasts.push(s.status),
      detectInstallDecision: async () => decision,
      stageUpdate,
      commitUpdate,
    });

    try {
      await controller.start();
      await controller.handle({ action: "check" });
      await vi.waitFor(async () =>
        expect((await controller.handle({ action: "status" })).status).toBe("available"),
      );

      // 一键 install 自动下载并暂存
      await controller.handle({ action: "install", version });
      await vi.waitFor(async () =>
        expect((await controller.handle({ action: "status" })).status).toBe("staged"),
      );
      expect(stageUpdate).toHaveBeenCalledOnce();

      // 首次 commit 模拟 polkit 取消：回到 staged + auth-cancelled，不退出应用
      const cancelled = await controller.handle({ action: "commit", version });
      expect(cancelled.status).toBe("staged");
      expect(cancelled.error).toBe("auth-cancelled");

      // 再次 commit 成功进入 restarting
      const committed = await controller.handle({ action: "commit", version });
      expect(committed.status).toBe("restarting");
      expect(broadcasts).toContain("staged");

      // dismiss / snooze / setAutoCheck 持久化
      await controller.handle({ action: "setAutoCheck", enabled: false });
      const prefsRaw = JSON.parse(
        await NodeFSP.readFile(NodePath.join(stateDir, "l4-updates.json"), "utf8"),
      );
      expect(prefsRaw.autoCheckOff).toBe(true);
    } finally {
      controller.dispose();
      await NodeFSP.rm(root, { recursive: true, force: true });
    }
  });

  it("ignores post-update result for a different installPath and surfaces matching locked result", async () => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-res-"));
    const stateDir = NodePath.join(root, "state");
    await NodeFSP.mkdir(stateDir, { recursive: true });
    const resPath = l4UpdateResultPath(stateDir);
    await NodeFSP.writeFile(
      resPath,
      JSON.stringify({
        status: "locked",
        installPath: "C:\\Apps\\L4 Code",
        fromVersion: "0.2.3",
        toVersion: "0.2.4",
        lockers: ["L4 Code.exe (PID 42)"],
      }),
      "utf8",
    );

    const makeCtrl = (installPath: string) =>
      makeL4UpdaterController(l4Target("win32", "x64", false), {
        platform: "win32",
        arch: "x64",
        resourcesPath: root,
        stateDir,
        currentVersion: "0.2.3",
        disableAutoCheck: true,
        downloads: () => root,
        reveal: vi.fn(),
        open: vi.fn(async () => ""),
        quit: vi.fn(),
        relaunch: vi.fn(),
        relaunchAppImage: vi.fn(),
        detectInstallDecision: async () => ({
          mode: "self",
          modeReason: "",
          canMoveToApplications: false,
          installPath,
          manifestFiles: [],
        }),
      });

    try {
      // 不匹配的安装目录（如开发版）不消费也不报错
      const other = makeCtrl("D:\\Dev\\L4 Code");
      await other.start();
      expect((await other.handle({ action: "status" })).error).toBe("");
      other.dispose();

      // 匹配的安装目录读取并提示占用进程
      const matched = makeCtrl("c:\\apps\\l4 code");
      await matched.start();
      const s = await matched.handle({ action: "status" });
      expect(s.status).toBe("error");
      expect(s.error).toBe("locked");
      expect(s.detail).toContain("PID 42");
      matched.dispose();
    } finally {
      await NodeFSP.rm(root, { recursive: true, force: true });
    }
  });

  it("acknowledges valid launch tokens early without touching missing directories", async () => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-boot-"));
    const token = "a".repeat(48);
    try {
      expect(extractL4UpdateToken(["app.exe", `--l4-update-token=${token}`])).toBe(token);
      expect(extractL4UpdateToken(["app.exe", "--l4-update-token=../evil"])).toBeNull();
      expect(acknowledgeL4UpdateLaunch([`--l4-update-token=${token}`], root)).toBe(true);
      const written = await NodeFSP.readFile(l4LaunchedMarkerPath(root, token), "utf8");
      expect(written.trim()).toBe(token);
    } finally {
      await NodeFSP.rm(root, { recursive: true, force: true });
    }
  });
});
