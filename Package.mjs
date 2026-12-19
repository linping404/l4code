// 按官方版的运行依赖边界生成 Windows x64 包。仅复制锁文件安装的实际依赖。
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { writeWindowsExecutable } from "./WindowsBranding.mjs";

const [source, output] = process.argv.slice(2).map((value) => path.resolve(value));
if (process.platform !== "win32" || process.arch !== "x64") throw Error("Windows x64 required");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const fromSource = (file) => import(pathToFileURL(path.join(source, file)));
const { DIY_VERSION: version, DIY_APP_NAME: productName } = await fromSource("packages/shared/src/diyBranding.ts");
const { selectDesktopRuntimeExternalDependencies } = await fromSource("scripts/lib/desktop-external-packages.ts");
const { selectCliRuntimeExternalDependencies } = await fromSource("scripts/lib/cli-external-packages.ts");
const require = createRequire(path.join(source, "scripts/package.json"));
const asar = require("@electron/asar");
const manifest = (app) => read(path.join(source, "apps", app, "package.json"));
const base = manifest("desktop").version;
const build = path.join(output, productName);
const resources = path.join(build, "resources");
const electron = path.join(source, "apps/desktop/node_modules/electron/dist");
const icon = path.join(source, "assets/diy/windows.ico");
const staging = path.join(output, "stage");
const nativeSources = new Map();
if (fs.existsSync(staging) || fs.existsSync(build)) throw Error("Use a fresh output directory");
fs.mkdirSync(resources, { recursive: true });
const copy = (src, dst, filter) =>
  fs.cpSync(src, dst, { recursive: true, filter, errorOnExist: true, force: false });
const makeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
const skip = /(?:^|\/)(?:\.well-known|\.bin|\.cache|\.git|__tests__|__mocks__|tests?|examples?|\.env(?:\..*)?)(?:\/|$)|\.(?:map|pdb|tsbuildinfo|log|d\.ts|d\.mts|d\.cts|obj|lib|exp|tgz)$/i;
function copyRuntime(src, dst, dependency, unpackedDir) {
  copy(src, dst, (file) => {
    const relative = path.relative(src, file).replaceAll("\\", "/");
    if (relative === "L4TaskbarBadge.dll") return false;
    if (dependency && /^(?:doc|docs|\.github)(?:\/|$)/.test(relative)) return false;
    if (dependency && /(?:^|\/)(?:\.eslintrc|\.travis\.yml)$|\.(?:cc|S|h|hh|gypi?|pdb)$/.test(relative)) return false;
    if (dependency === "koffi" && /^(vendor|cnoke\.cjs)(?:\/|$)/.test(relative)) return false;
    if (dependency === "node-addon-api" && !/^(?:$|package\.json|LICENSE\.md|index\.js)$/.test(relative)) return false;
    if (skip.test(relative) || relative.split("/").includes("node_modules")) return false;
    if (/^(?:CHANGELOG|README|CONTRIBUTING|CODE_OF_CONDUCT)(?:\..*)?$/i.test(relative)) return false;
    if (dependency === "node-pty" && /^(?:src|scripts|typings|third_party|binding\.gyp|prebuilds\/(?!win32-x64))/.test(relative)) return false;
    if (dependency === "onnxruntime-node" && /^(?:lib|script|bin\/napi-v6\/(?!win32(?:\/x64|$)))/.test(relative)) return false;
    if (file.endsWith(".ts") || file.endsWith(".tsx")) return false;
    if (fs.lstatSync(file).isSymbolicLink()) throw Error("Unexpected link in " + relative);
    if (unpackedDir && /\.(?:node|dll|exe)$/i.test(relative)) {
      nativeSources.set(path.join(unpackedDir, relative), file);
    }
    return true;
  });
}

// pnpm 在依赖目录以外放置链接。展开 Windows 所需包，拒绝静默覆盖同名不同版本。
function packageDir(from, name) {
  for (let dir = from; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", name);
    if (fs.existsSync(path.join(candidate, "package.json"))) return fs.realpathSync(candidate);
    if (dir === source) break;
  }
  throw Error("Missing runtime dependency: " + name);
}
function stageDependencies(app, dest, select) {
  const visited = new Map();
  const visit = (from, name) => {
    const src = packageDir(from, name);
    const pkg = read(path.join(src, "package.json"));
    if (visited.has(name)) {
      if (visited.get(name) !== pkg.version) throw Error("Conflicting versions: " + name);
      return;
    }
    visited.set(name, pkg.version);
    const external = name.startsWith("@cursor/sdk-");
    const dst = path.join(external ? resources : dest, "node_modules", name);
    const unpacked = external ? dst : path.join(resources, path.basename(dest) + ".asar.unpacked", "node_modules", name);
    copyRuntime(src, dst, name, unpacked);
    for (const child of Object.keys(pkg.dependencies ?? {})) visit(src, child);
    for (const child of Object.keys(pkg.optionalDependencies ?? {})) {
      if (child.includes("win32-x64")) visit(src, child);
    }
  };
  for (const name of Object.keys(select(manifest(app).dependencies))) {
    visit(path.join(source, "apps", app), name);
  }
  console.log(app, Object.fromEntries(visited));
}
for (const name of fs.readdirSync(electron)) {
  if (["resources", "version", "electron.exe"].includes(name)) continue;
  if (name === "locales") {
    for (const locale of ["de", "en-US", "en-GB", "es", "es-419", "fr", "ja", "ko", "pl", "pt-BR", "ru", "sv", "zh-CN"]) {
      copy(path.join(electron, name, locale + ".pak"), path.join(build, name, locale + ".pak"));
    }
    continue;
  }
  copy(path.join(electron, name), path.join(build, name === "LICENSE" ? "LICENSE.electron.txt" : name));
}
const exe = path.join(build, productName + ".exe");
writeWindowsExecutable(source, exe, productName, version);
copy(icon, path.join(resources, "icon.ico"));
const app = path.join(staging, "app");
const server = path.join(staging, "server");
const desktopDist = path.join(source, "apps/desktop/dist-electron");
copyRuntime(desktopDist, path.join(app, "apps/desktop/dist-electron"));
copyRuntime(path.join(source, "apps/server/dist"), path.join(server, "apps/server/dist"));
copyRuntime(path.join(source, "apps/web/dist"), path.join(server, "apps/server/dist/client"));
makeJson(path.join(app, "package.json"), {
  name: "l4code", version, productName, l4CodeBaseVersion: base,
  main: "apps/desktop/dist-electron/boot.cjs", author: "linping404", license: "MIT",
});
makeJson(path.join(server, "package.json"), { name: "l4code-server", version: base, private: true });
stageDependencies("desktop", app, selectDesktopRuntimeExternalDependencies);
stageDependencies("server", server, selectCliRuntimeExternalDependencies);
for (const [from, file] of [[app, "app.asar"], [server, "server.asar"]]) {
  await asar.createPackageWithOptions(from, path.join(resources, file), {
    // matchBase 只检查文件名，避免 .build 之类的上层隐藏目录影响原生库解包。
    dot: true, unpack: "*.{node,dll,exe}",
  });
  const entries = asar.listPackage(path.join(resources, file));
  const binaries = entries.filter((name) => /\.(?:exe|dll|node)$/i.test(name));
  if (!binaries.length) throw Error("No native modules in " + file);
  for (const binary of binaries) {
    fs.accessSync(path.join(resources, file + ".unpacked", binary));
  }
}
const badge = path.join(desktopDist, "L4TaskbarBadge.dll");
if (fs.existsSync(badge)) copy(badge, path.join(resources, "L4TaskbarBadge.dll"));
const monitor = "t3-resource-monitor.exe";
copy(path.join(source, "native/resource-monitor/target/release", monitor), path.join(resources, "resource-monitor", monitor));
const helper = "l4-update-helper.exe";
copy(path.join(source, "native/l4-update-helper/target/release", helper), path.join(resources, "l4-update-helper", helper));
copy(path.join(source, "LICENSE"), path.join(build, "LICENSE.txt"));
copy(path.join(source, "third-party-licenses/onnxruntime-node-1.31.1.txt"), path.join(resources, "LICENSE.onnxruntime.txt"));
copy(path.join(import.meta.dirname, "NOTICE.md"), path.join(build, "NOTICE.md"));
const manifestFiles = [];
for (const entry of fs.readdirSync(build, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const rel = path.relative(build, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/");
  manifestFiles.push(rel);
}
manifestFiles.push("resources/l4-install.json");
manifestFiles.sort();
const topLevelEntries = fs.readdirSync(build).sort();
makeJson(path.join(resources, "l4-install.json"), {
  schemaVersion: 1,
  productName,
  version,
  topLevelEntries,
  manifestFiles,
});
for (const file of [
  "app.asar",
  "server.asar",
  "icon.ico",
  "l4-install.json",
  "l4-update-helper/l4-update-helper.exe",
  "node_modules/@cursor/sdk-win32-x64/bin/rg.exe",
]) {
  fs.accessSync(path.join(resources, file));
}
// 在生成压缩包前检查构建机路径，兼顾 JavaScript 转义和 Windows 宽字符。
const paths = [source, import.meta.dirname, process.env.USERPROFILE, process.env.CARGO_HOME, process.env.RUSTUP_HOME]
  .filter(Boolean).flatMap((item) => [item, item.replaceAll("\\", "/"), item.replaceAll("\\", "\\\\")]);
const needles = [...new Set(paths)].flatMap((item) => [Buffer.from(item), Buffer.from(item, "utf16le")]);
for (const entry of fs.readdirSync(build, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = path.join(entry.parentPath, entry.name);
  const bytes = fs.readFileSync(file);
  if (!needles.some((needle) => bytes.includes(needle))) continue;
  // 部分锁定的原生依赖由同名的 GitHub 运行器编译，原件已内嵌其 Cargo 路径。
  const original = nativeSources.get(file);
  if (process.env.GITHUB_ACTIONS === "true" && original && bytes.equals(fs.readFileSync(original))) continue;
  throw Error("Local build path found in " + entry.name);
}
console.log(productName, version, "based on", base);
