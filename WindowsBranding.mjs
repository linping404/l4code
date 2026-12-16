import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Electron 注册 Windows 通知时按版本资源的字符串长度读取 ProductName，长度须包含结尾的空字符。
export function writeWindowsExecutable(source, output, name, version) {
  const desktop = createRequire(path.join(source, "apps/desktop/package.json"));
  const builder = createRequire(desktop.resolve("electron-builder"));
  const { NtExecutable, NtExecutableResource, Data, Resource } =
    createRequire(builder.resolve("app-builder-lib"))("resedit");
  const original = path.join(source, "apps/desktop/node_modules/electron/dist/electron.exe");
  const exe = NtExecutable.from(fs.readFileSync(original), { ignoreCert: true });
  const resources = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(fs.readFileSync(path.join(source, "assets/diy/windows.ico")));
  const groups = Resource.IconGroupEntry.fromEntries(resources.entries);
  const versions = Resource.VersionInfo.fromEntries(resources.entries);
  if (groups.length !== 1 || versions.length !== 1) throw Error("Electron 图标或版本资源不唯一");
  const [group] = groups;
  Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries, group.id, group.lang, icons.icons.map((item) => item.data),
  );
  const [info] = versions;
  for (const lang of info.getAllLanguagesForStringValues()) {
    info.setStringValues(lang, { ProductName: name, FileDescription: name });
    if (version) {
      info.setFileVersion(version, lang.lang);
      info.setProductVersion(version, lang.lang);
      info.setStringValues(lang, {
        CompanyName: "linping404", InternalName: name, OriginalFilename: path.basename(output),
        LegalCopyright: "L4 Code contributors / Electron contributors",
        FileVersion: version, ProductVersion: version,
      });
    }
  }
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  fs.writeFileSync(output, Buffer.from(exe.generate()), { flag: "wx" });
}

if (import.meta.main) {
  const [source, output] = process.argv.slice(2);
  const { DIY_APP_NAME } = await import(pathToFileURL(path.join(source, "packages/shared/src/diyBranding.ts")));
  writeWindowsExecutable(source, output, DIY_APP_NAME);
}
