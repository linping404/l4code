// oxlint-disable effecttsgo/node-builtin-import -- 临时目录用于核对流式下载失败后是否还留有文件。
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import { l4Version, l4Target, makeL4Updater, saveL4Package } from "./L4Updates.ts";

const version = "99.2.0";
const name = "L4-Code-99.2.0-linux-x64.deb";
const digest = "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const target = l4Target("linux", "x64", true)!;
const offer = { name, version, size: 3, digest: digest.slice(7) };
const tag = "https://github.com/linping404/l4code/releases/tag/v";

describe("L4 Code updates", () => {
  it("only offers newer stable packages matching this installation", () => {
    expect(l4Version(tag + version)).toBe(version);
    expect(l4Version(tag + "0.1.0")).toBeUndefined();
    expect(l4Target("darwin", "arm64", false)?.name).toBe("macos-arm64");
    expect(l4Target("darwin", "x64", false)?.name).toBe("macos-x64");
    expect(l4Target("win32", "x64", false)?.format).toBe("zip");
    expect(l4Target("linux", "arm64", false)).toBeUndefined();
    expect(l4Target("linux", "x64", false)?.format).toBe("AppImage");
    for (const location of [
      null,
      tag + "99.2.0-rc",
      tag + "../v99.0.0",
      "https://example.com/" + tag + version,
    ]) {
      expect(() => l4Version(location)).toThrow();
    }
  });

  it("cleans partial downloads after cancellation, truncation or incorrect digest", async () => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-download-"));
    try {
      for (const body of ["ab", "abcd", "bad", "abc"]) {
        const abort = new AbortController();
        await expect(
          saveL4Package(new Response(body), offer, root, abort.signal, () => {
            if (body === "abc") abort.abort();
          }),
        ).rejects.toThrow();
        expect(await NodeFSP.readdir(root)).toEqual([]);
      }
    } finally {
      await NodeFSP.rm(root, { recursive: true, force: true });
    }
  });

  it("pins user consent to the offered version, shares downloads and rechecks before opening", async () => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "l4-install-"));
    const open = vi.fn(async () => "");
    const update = makeL4Updater(target, { downloads: () => root, open, reveal: vi.fn() });
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.redirect(tag + version))
      .mockResolvedValueOnce(new Response(null, { headers: { "content-length": "3" } }))
      .mockResolvedValueOnce(new Response(offer.digest + "  " + name + "\r\n"))
      .mockResolvedValueOnce(new Response("abc"));
    vi.stubGlobal("fetch", request);
    try {
      await update({ action: "check" });
      const status = () => update({ action: "status" });
      await vi.waitFor(async () => expect((await status()).status).toBe("available"));
      expect((await update({ action: "download", version: "98.0.0" })).status).toBe("available");
      await Promise.all([
        update({ action: "download", version }),
        update({ action: "download", version }),
      ]);
      await vi.waitFor(async () => expect((await status()).status).toBe("ready"));
      expect(request).toHaveBeenCalledTimes(4);
      await update({ action: "open", version });
      expect(open).toHaveBeenCalledOnce();
      const [folder] = await NodeFSP.readdir(root);
      await NodeFSP.writeFile(NodePath.join(root, folder!, name), "bad");
      expect((await update({ action: "open", version })).error).toBe("verify");
      expect(open).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      await NodeFSP.rm(root, { recursive: true, force: true });
    }
  });
});
