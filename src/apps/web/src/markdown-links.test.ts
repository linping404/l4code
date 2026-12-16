import { PrimaryConnectionTarget, SshConnectionTarget } from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  isLocalEditorFileHref,
  resolveInlineCodeFileLinkMeta,
  resolveMarkdownFileLinkMeta,
} from "./markdown-links";
import {
  isLocalHtmlFile,
  isLocalHtmlHandlerConnection,
  markdownFileCopyPaths,
  markdownFileEditorTarget,
  resolveMarkdownFileHostPath,
} from "./markdownFileHostPath";

describe("isLocalEditorFileHref", () => {
  it("accepts absolute file deep links of known editors", () => {
    for (const href of [
      "cursor://file/Users/me/repo/file.md:186",
      "vscode://file/Users/me/repo/file.md:3:7",
      "vscode-insiders://file/Users/me/repo/file.md",
      "VSCODE://file/C:/Users/me/repo/file.md:3",
    ]) {
      expect(isLocalEditorFileHref(href), href).toBe(true);
    }
  });

  it("rejects other hosts, userinfo, relative paths, and unknown schemes", () => {
    for (const href of [
      "cursor://anysphere.cursor-deeplink/prompt?text=hi",
      "vscode://user@file/Users/me/repo/file.md",
      "vscode://file:8080/Users/me/repo/file.md",
      "vscode://vscode-remote/ssh-remote+example.com/home/user/project",
      "cursor://file",
      "cursor:file/Users/me/repo/file.md",
      "foo://file/Users/me/repo/file.md",
      "zed://file/Users/me/repo/file.md",
      "javascript:alert(1)",
      "./file.md",
      "",
    ]) {
      expect(isLocalEditorFileHref(href), href).toBe(false);
    }
  });
});

describe("relative links inside a rendered host file", () => {
  it("anchor to the file's directory while workspace membership follows cwd", () => {
    const meta = resolveMarkdownFileLinkMeta("appendix.md", "/repo", "/tmp/report");
    expect(meta).toMatchObject({
      filePath: "/tmp/report/appendix.md",
      workspaceRelativePath: null,
    });
    const inline = resolveInlineCodeFileLinkMeta("Makefile:12", "/repo", "/tmp/report");
    expect(inline).toMatchObject({ filePath: "/tmp/report/Makefile", line: 12 });
    expect(resolveMarkdownFileLinkMeta("src/main.ts", "/repo", "/repo/docs")).toMatchObject({
      filePath: "/repo/docs/src/main.ts",
      workspaceRelativePath: "docs/src/main.ts",
    });
  });
});

describe("resolveInlineCodeFileLinkMeta", () => {
  it("links bare filenames only when a line suffix marks them as file references", () => {
    expect(resolveInlineCodeFileLinkMeta("script.ts:10", "/Users/demo/project")).toMatchObject({
      targetPath: "/Users/demo/project/script.ts:10",
      line: 10,
    });
    expect(resolveInlineCodeFileLinkMeta("AGENTS.md", "/Users/demo/project")).toBeNull();
  });

  it("ignores hosts, ports, and versions", () => {
    expect(resolveInlineCodeFileLinkMeta("127.0.0.1:3000", "/Users/demo/project")).toBeNull();
    expect(resolveInlineCodeFileLinkMeta("localhost:3000", "/Users/demo/project")).toBeNull();
    expect(
      resolveInlineCodeFileLinkMeta("example.com/index.html", "/Users/demo/project"),
    ).toBeNull();
    expect(resolveInlineCodeFileLinkMeta("example.com:8080", "/Users/demo/project")).toBeNull();
    expect(resolveInlineCodeFileLinkMeta("10.0.0.1:80:1", "/Users/demo/project")).toBeNull();
    expect(
      resolveInlineCodeFileLinkMeta("localhost/index.html", "/Users/demo/project"),
    ).toBeNull();
    expect(
      resolveInlineCodeFileLinkMeta("example.uk/index.html", "/Users/demo/project"),
    ).toBeNull();
  });
});

describe("chat file chip paths", () => {
  const cwd = String.raw`C:\Users\alice\project`;

  it("never launches a system file handler over remote or forwarded connections", () => {
    const environmentId = EnvironmentId.make("unit-test");
    const local = {
      httpBaseUrl: "http://127.0.0.1:1752",
      socketUrl: "ws://localhost:1752/ws",
      target: new PrimaryConnectionTarget({
        environmentId,
        label: "Local",
        httpBaseUrl: "http://127.0.0.1:1752",
        wsBaseUrl: "ws://localhost:1752",
      }),
    };
    expect(isLocalHtmlHandlerConnection(local)).toBe(true);
    expect(isLocalHtmlHandlerConnection(null)).toBe(false);
    expect(isLocalHtmlHandlerConnection({ ...local, socketUrl: "wss://remote.example/ws" })).toBe(
      false,
    );
    expect(isLocalHtmlHandlerConnection({ ...local, httpBaseUrl: "https://remote.example" })).toBe(
      false,
    );
    expect(
      isLocalHtmlHandlerConnection({
        ...local,
        target: new SshConnectionTarget({ environmentId, label: "SSH", connectionId: "forwarded" }),
      }),
    ).toBe(false);
  });

  it("only sends local HTML paths without editor positions to the system handler", async () => {
    const meta = resolveMarkdownFileLinkMeta("看板%20v2.HTML:12", cwd);
    if (!meta) throw new Error("Expected an HTML file link");
    const { absolutePath } = await resolveMarkdownFileHostPath({
      meta,
      cwd,
      findWorkspaceMatch: async () => "docs/看板 v2.HTML",
    });
    expect(absolutePath).toBe(String.raw`C:\Users\alice\project\docs\看板 v2.HTML`);
    expect(isLocalHtmlFile(absolutePath)).toBe(true);
    expect(isLocalHtmlFile("D:/output/index.htm")).toBe(true);
    for (const path of [
      "D:/output/看板.html.txt",
      "D:/output/看板.html.exe",
      "D:/output/看板.txt:stream.html",
      "https://example.com/index.html",
      "//host/share/index.html",
      String.raw`\\host\share\index.html`,
    ]) {
      expect(isLocalHtmlFile(path), path).toBe(false);
    }
  });

  it("opens and copies the indexed file for a bare filename, preserving its line and column", async () => {
    const meta = resolveMarkdownFileLinkMeta("user.ts:261:7", cwd);
    if (!meta) throw new Error("Expected a file link");
    const hostPath = await resolveMarkdownFileHostPath({
      meta,
      cwd,
      findWorkspaceMatch: async () => "src/discord/events/user.ts",
    });

    expect(markdownFileEditorTarget(meta, hostPath)).toBe(
      String.raw`C:\Users\alice\project\src\discord\events\user.ts:261:7`,
    );
    expect(markdownFileCopyPaths(meta, hostPath, cwd)).toEqual({
      fullPath: String.raw`C:\Users\alice\project\src\discord\events\user.ts:261:7`,
      relativePath: "src/discord/events/user.ts:261:7",
    });
  });
});
