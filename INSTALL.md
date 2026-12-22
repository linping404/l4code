# L4 Code 安装指南 · Installation guide

[中文](#中文) · [English](#english) · [GitHub Releases](https://github.com/linping404/l4code/releases/latest)

## 中文

适用于在用户电脑上安装或升级 L4 Code 桌面版的 Agent。直接使用发布包，无需克隆仓库、安装 Node.js 或配置模型账号。

### 1. 确认环境和版本

- 在目标电脑上识别操作系统和处理器架构。若当前只能操作远程沙箱，请说明限制，不要将沙箱里的安装算作本机安装。
- 查看现有 L4 Code 的版本、安装路径和运行状态。保留会话、设置和其他应用。若 L4 Code 正在运行，等用户结束任务并正常退出后再切换，尤其是 Agent 自己运行在 L4 Code 里时。
- 从 [linping404/l4code 最新正式版](https://github.com/linping404/l4code/releases/latest) 读取标签 `vX.Y.Z`。用去掉 `v` 的版本号替换下表的 `X.Y.Z`。全程使用同一标签。若已安装相同或更高版本，直接验证现有版本，避免重复安装或降级。
- v0.2.4 仅提供 Windows x64 ZIP。macOS 和 Linux 请说明新版尚未在这两个平台实测，提供[源码构建说明](README.md#macos-和-linux)和 [v0.2.2 历史安装包](https://github.com/linping404/l4code/releases/tag/v0.2.2)供用户选择。仅在用户选择旧版后改用 v0.2.2 标签和对应校验文件。

### 2. 选包并校验

| 目标电脑 | 发布附件 |
| --- | --- |
| Windows x64 | `L4-Code-X.Y.Z-windows-x64.zip` |
| macOS Apple Silicon | `L4-Code-X.Y.Z-macos-arm64.dmg` |
| macOS Intel | `L4-Code-X.Y.Z-macos-x64.dmg` |
| Linux x64 便携版 | `L4-Code-X.Y.Z-linux-x64.AppImage` |
| Linux x64 Debian 系发行版 | `L4-Code-X.Y.Z-linux-x64.deb` |

Linux 升级时沿用原包格式。首次安装默认选 AppImage，用户要求系统级安装且发行版兼容时选 DEB。架构不支持或找不到匹配附件时停止并说明原因。

1. 从该版本的 **Assets** 下载安装包和文件名末尾追加 `.sha256` 的校验文件，放到同一新目录。跳过 GitHub 自动生成的 Source code 压缩包。
2. 在解压、挂载或执行前，将下表中的 `FILE` 换成安装包的实际路径，计算 SHA-256。完整文件名必须与校验文件中的记录一致，64 位十六进制摘要比较时忽略大小写。校验文件缺失、格式异常或结果不匹配时停止，不能运行安装包。

| 系统 | 本地计算命令 |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 -LiteralPath 'FILE'` |
| macOS | `shasum -a 256 'FILE'` |
| Linux | `sha256sum 'FILE'` |

### 3. 安装并验证

- **Windows**　完整解压到当前用户可写的固定独立目录，例如 `%LOCALAPPDATA%\Programs\L4 Code\`（不要放在桌面、下载、OneDrive 或带版本号的临时子目录，也不要混放其他个人文件）。保留目录结构，从中启动 `L4 Code.exe`。不要将程序解压到资料目录 `%LOCALAPPDATA%\L4 Code`。后续在应用内即可一键自动替换升级并保持路径和快捷方式不变。
- **macOS**　挂载 DMG，将 `L4 Code.app` 复制到 `~/Applications` 或用户指定的应用目录，卸载磁盘映像后从副本启动。已有同名应用时先确认替换范围并保留可回退的副本。
- **Linux**　将 AppImage 放入用户可写的固定目录，使用 `chmod u+x 'FILE'` 添加执行权限后启动。DEB 使用系统软件安装器，按需由用户授权，再从应用菜单打开 L4 Code。

v0.2.4 的应用内更新验证维护者离线 Ed25519 签名的 `L4-Code-X.Y.Z-release.json` 清单及完整 SHA-256。Windows 可执行程序仍未购买 Authenticode 代码签名，macOS 包仅有临时签名且未经 Apple 公证。遇到权限或安全提示时，说明原文并请用户在系统界面确认。不要关闭安全防护、移除隔离标记或索取密码。若系统报告恶意软件或文件损坏，立即停止。参阅 [Microsoft 说明](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)和 [Apple 说明](https://support.apple.com/zh-cn/102445)。

确认主窗口或首次引导页可见。能操作界面时，在「设置 → 关于」核对 **L4 Code 应用版本**，与 T3 Code 基础版本区分。报告版本、安装路径、校验和启动结果。若无法查看桌面或仍待用户确认，明确写出未验证的步骤。无需登录、读取私人会话或发送模型请求。

## English

Use this guide to install or upgrade the L4 Code desktop app on the user's computer. The release packages require no source checkout, Node.js installation or model account setup.

### 1. Check the machine and version

- Identify the operating system and CPU architecture on the target computer. If you only have access to a remote sandbox, explain that limitation. An installation in the sandbox does not install the app on the user's computer.
- Check the installed L4 Code version, location and running state. Preserve existing threads, settings and other apps. If L4 Code is running, let the user finish their tasks and quit normally before switching versions, especially if it hosts your own session.
- Read the `vX.Y.Z` tag from [the latest stable release of linping404/l4code](https://github.com/linping404/l4code/releases/latest). Use that tag throughout. Replace `X.Y.Z` below with the version without the leading `v`. If the same or a newer version is installed, verify it and skip installation.
- v0.2.4 ships only a Windows x64 ZIP. On macOS and Linux, explain that v0.2.4 is untested there and offer [source instructions](README.en.md#macos-and-linux) or [v0.2.2 packages](https://github.com/linping404/l4code/releases/tag/v0.2.2). Switch to the v0.2.2 tag and matching checksums only if the user selects the older version.

### 2. Select and verify the package

| Target | Release asset |
| --- | --- |
| Windows x64 | `L4-Code-X.Y.Z-windows-x64.zip` |
| macOS Apple Silicon | `L4-Code-X.Y.Z-macos-arm64.dmg` |
| macOS Intel | `L4-Code-X.Y.Z-macos-x64.dmg` |
| Linux x64 portable | `L4-Code-X.Y.Z-linux-x64.AppImage` |
| Linux x64 Debian-based | `L4-Code-X.Y.Z-linux-x64.deb` |

Keep the existing package format on Linux upgrades. For a new installation, use AppImage by default. Choose DEB for a requested system-wide installation on a compatible distribution. Stop and explain if the architecture is unsupported or the matching asset is missing.

1. Download the package and its matching checksum file from **Assets** on the same release into a fresh directory. The checksum filename is the full package filename followed by `.sha256`. Skip GitHub's Source code archives.
2. Before extracting, mounting or running the package, replace `FILE` with its path and calculate SHA-256. Match the full filename exactly and compare the 64 hexadecimal digits case-insensitively. Stop if the checksum file is missing, malformed or inconsistent.

| System | Command |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 -LiteralPath 'FILE'` |
| macOS | `shasum -a 256 'FILE'` |
| Linux | `sha256sum 'FILE'` |

### 3. Install and verify launch

- **Windows**　Extract the entire ZIP into a dedicated, user-writable fixed folder such as `%LOCALAPPDATA%\Programs\L4 Code\` (avoid Desktop, Downloads, OneDrive, or mixing other personal files in the folder). Preserve the directory structure and launch `L4 Code.exe` inside it. Keep program files separate from the data folder at `%LOCALAPPDATA%\L4 Code`. Future releases can then update in place from inside the app without breaking shortcuts.
- **macOS**　Mount the DMG and copy `L4 Code.app` to `~/Applications` or the user's chosen Applications folder. Eject the disk image and launch the copy. Before replacing an existing app, confirm what will be replaced and preserve a rollback copy.
- **Linux**　Place the AppImage in a persistent user-writable folder, run `chmod u+x 'FILE'` and launch it. For DEB, use the system package installer, let the user authorize it if needed and launch L4 Code from the applications menu.

In-app updates in v0.2.4 verify an offline Ed25519-signed `L4-Code-X.Y.Z-release.json` manifest along with exact SHA-256 hashes. The Windows executable itself is unsigned and the Mac build is ad hoc signed without Apple notarization. If a permission or security prompt appears, quote it and let the user decide in the system UI. Never disable protections, remove quarantine attributes or request passwords. Stop on malware or damage warnings. See [Microsoft guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) and [Apple guidance](https://support.apple.com/en-us/102445).

Confirm that the main window or welcome screen appears. If you can interact with the UI, check the **L4 Code app version** under **Settings → About**. The T3 Code base version is separate. Report the version, installation path, checksum result and launch result. State what remains unverified if you cannot see the desktop or need user approval. No sign-in, private thread access or model request is needed.
