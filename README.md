<p align="center"><img src="src/assets/diy/l4code.svg" width="82" height="82" alt="L4 Code"></p>

# L4 Code

[English](README.en.md) · [最新正式版](https://github.com/linping404/l4code/releases/latest) · [隐私说明](PRIVACY.md) · [反馈问题](https://github.com/linping404/l4code/issues)

L4 Code 是一款适合同时处理多个项目的 AI 编程工作台。你可以在侧栏查看各个会话的进展，给另一个任务快速回复，再回到手上的代码。

由 [linping404](https://github.com/linping404) 维护，基于 [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16) 的非官方增强版。与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。

## 0.2.0 桌面测试版

本分支用于构建和验证三平台版本。[自动检查](.github/workflows/desktop.yml)会打开合成会话、运行终端命令，并在重启后检查项目便签。构建结果以对应提交的 [Actions](https://github.com/linping404/l4code/actions) 记录为准。测试分支不会发布正式安装包。

| 平台 | 本机构建产物 | 打开方式 |
| --- | --- | --- |
| Windows x64 | `L4-Code-0.2.0-windows-x64.zip` | 完整解压后启动 `L4 Code.exe` |
| macOS Apple Silicon | `L4-Code-0.2.0-macos-arm64.dmg` | 打开磁盘映像，将 L4 Code 拖到「应用程序」 |
| Linux x64 | `L4-Code-0.2.0-linux-x64.AppImage`、`.deb` | 为 AppImage 添加执行权限后运行，或在 Ubuntu 24.04 上用系统安装器安装 DEB |

Intel Mac 可构建本机 x64 测试包。先用 `rustup target add aarch64-apple-darwin` 安装目标工具链，再为构建命令添加 `-AlsoBuildMacArm64` 可同时生成 Apple Silicon DMG。工作流在 Intel 上检查交叉构建包的架构与签名，Apple Silicon 启动测试单独运行。

运行前请对照同目录的 `.sha256` 文件校验。Windows 测试包未签名，macOS 测试包使用临时签名，没有 Developer ID 签名或 Apple 公证。系统可能阻止来自网络的测试包运行。

测试版使用本机后端和手动更新。T3 Connect 默认关闭。登录请使用自己的账号，测试包保留独立账号存储，不接管官方版的浏览器回跳协议，暂不支持依赖该回跳的第三方登录。Wi-Fi 联动仅在 Windows 上可用。托管 WSL 后端未随包提供。

## 已发布的 Windows 0.1.0

1. 下载 [L4-Code-0.1.0-windows-x64.zip](https://github.com/linping404/l4code/releases/download/v0.1.0/L4-Code-0.1.0-windows-x64.zip)，将整个压缩包解压到本地文件夹。GitHub 自动生成的 Source code 是源码。
2. 打开解压后的 **L4 Code** 文件夹，双击 **L4 Code.exe**。保留同目录的文件和子目录。使用桌面应用无需安装 Node.js 或构建工具。
3. 按引导设置自己的智能体，例如 Codex 或 Claude Code。可以先选择「不使用智能体直接开始」浏览界面。模型服务可能需要另外安装命令行工具、登录或付费。
4. 打开「设置 → L4 Code 增强」查看功能。标有 `++` 的设置可以直接调整。界面跟随系统语言，也可以在「设置 → 通用」中切换。

首版支持 Windows x64 本机后端，采用手动更新。暂不提供托管 T3 Connect 登录、应用内托管 WSL 后端或其他平台的安装包。

**下载校验**　此版本没有 Windows 代码签名。请核对来源，并将下面命令的输出与同一 [Release](https://github.com/linping404/l4code/releases/tag/v0.1.0) 中的 `.sha256` 文件对照。若不一致，请勿运行。

```powershell
Get-FileHash -Algorithm SHA256 .\L4-Code-0.1.0-windows-x64.zip
```

## 值得试试

| 想做的事 | 操作 |
| --- | --- |
| 给一个项目留交接信息 | 将鼠标移到项目图标上，写下便签。内容保存在本机 |
| 同时跟进多个任务 | 跨项目置顶会话，在侧栏预览进展、快速回复，或查看定时任务 |
| 把需求说清楚 | 点击输入框旁的双星，请增强模型提出修改建议。可以应用建议或保留原文 |
| 回顾长会话 | 在会话设置中开启 AI 话题整理，按主题跳转。标题自动更新可以单独开启 |
| 核对用量 | 查看上下文、缓存、生成速度和主代理的费用估算。实际收费以提供方账单为准 |

## 资料和更新

Windows 资料默认保存在 `%USERPROFILE%\AppData\Local\L4 Code`，macOS 使用 `~/Library/Application Support/L4 Code`，Linux 使用 `$XDG_DATA_HOME/l4code`（默认 `~/.local/share/l4code`）。0.2.0 首次配置为 Codex 和 Claude Code 分别创建独立目录。升级沿用已有设置。提示词增强默认手动触发，AI 话题整理、自动更新标题和产品使用分析默认关闭。开启自动增强会发送尚未提交的草稿，详见[隐私说明](PRIVACY.md)。

升级前结束运行中的任务，完全退出程序，备份资料目录。将新版本解压到**新文件夹**，从那里启动。删除旧程序目录不会删除上述资料。在「关于」里看到的官方版更新仅供参考，L4 Code 的新版本发布在[这里](https://github.com/linping404/l4code/releases)。

## 从源码构建

本仓库的 [src](src/) 保存相对官方版的定制源码、测试与资源。构建脚本会取回固定的[上游提交](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff)，核对版本后覆盖定制文件，再使用上游锁文件安装构建依赖。

在对应平台上准备 PowerShell 7.2+、Git、Node.js 26.14.0、pnpm 12.26.0 和 Rust stable。Windows 需要 MSVC 工具链、Visual Studio C++ Build Tools 和 Windows SDK。macOS 需要 Xcode 及命令行工具。Ubuntu 需要编译工具、libsecret 开发包、ImageMagick 和 Electron 运行库，完整列表见[工作流](.github/workflows/desktop.yml)。在仓库根目录运行以下命令，每次指定新的空目录。

```powershell
pwsh -NoProfile -File ./Build.ps1 -WorkDirectory .build/01
```

构建需要联网。macOS 和 Linux 沿用官方版打包器，暂存生产依赖时会再解析版本。安装包和校验文件生成在 `out`。重新构建同一版本前请先移走已有的同名文件。版本号独立于官方版，构建时间用于区分同一版本的不同构建。

[MIT 许可](LICENSE) · [来源与第三方声明](NOTICE.md)
