<p align="center"><img src="src/assets/diy/l4code.svg" width="82" height="82" alt="L4 Code"></p>

# L4 Code

[English](README.en.md) · [最新正式版](https://github.com/linping404/l4code/releases/latest) · [隐私说明](PRIVACY.md) · [反馈问题](https://github.com/linping404/l4code/issues)

L4 Code 是一款适合同时处理多个项目的 AI 编程工作台。你可以在侧栏查看各个会话的进展，给另一个任务快速回复，再回到手上的代码。

由 [linping404](https://github.com/linping404) 维护，基于 [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16) 的非官方增强版。与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。

## 让 Agent 帮你安装

把下面任一段提示词复制给能操作你电脑的 Agent。它会按[安装指南](INSTALL.md)选择安装包并验证启动。系统可能需要你亲自确认首次打开。

**中文**

```text
请按 https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md 在这台电脑上安装 L4 Code 最新正式版。
从 linping404/l4code 的 GitHub Releases 选择适合本机的安装包，校验 SHA-256 后再安装。
保留已有会话和设置，不要强制退出或绕过系统安全提示。需要我授权时请暂停并说明。
完成后请启动应用，告诉我版本、安装位置和验证结果。
```

**English**

```text
Follow https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md to install the latest stable L4 Code release on this computer.
Choose the matching package from linping404/l4code on GitHub Releases and verify its SHA-256 before installing.
Keep existing threads and settings. Never force-quit the app or bypass security prompts. Pause if you need my approval.
Launch the app and report the version, installation path and verification result.
```

## 下载 L4 Code 0.2.0

| 平台 | 下载与校验 | 安装方式 |
| --- | --- | --- |
| Windows x64 | [zip](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip.sha256) | 完整解压到新目录，启动 `L4 Code.exe` |
| macOS · Apple Silicon | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg.sha256) | 打开磁盘映像，拖入「应用程序」 |
| macOS · Intel | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg.sha256) | 选择 x64 版本，拖入「应用程序」 |
| Linux x64 · AppImage | [AppImage](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage.sha256) | 添加执行权限后运行，保留原文件以便回退 |
| Linux x64 · DEB | [deb](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb.sha256) | 在 Ubuntu 24.04 上用系统安装器打开 |

**Apple Silicon 验证范围**　ARM64 DMG 在 Intel Mac 上交叉构建，已挂载并核验临时签名、主程序和资源监控程序架构。GitHub 未能分配 ARM64 运行器，尚未在 Apple Silicon 上实测启动。

**从 v0.1.0 升级**　请先结束任务、退出程序并备份资料目录。旧版没有应用内更新入口，需要手动下载一次。把 ZIP 解压到新文件夹，从中打开新版即可沿用原有设置、会话和项目便签。保留旧目录，确认新版正常后再清理。

Windows 版未签名。macOS 版仅使用临时签名，未经 Developer ID 签名或 Apple 公证，系统可能阻止打开。请核对来源与对应的 SHA-256，校验不一致时请勿运行。GitHub 的 Source code 压缩包仅供构建使用。

## 第一次使用

按引导配置 Codex、Claude Code 等智能体，或选「不使用智能体直接开始」浏览界面。模型服务可能需要另装工具、登录或付费。界面可在「设置 → 通用」里切换语言。公开版使用本机后端，T3 Connect 默认关闭，依赖官方版浏览器回跳的第三方登录暂不可用。Wi-Fi 联动仅限 Windows，未附带托管 WSL 后端。

## 亮点功能

### 在应用内检查更新

打开「设置 → 关于 → L4 Code 更新」，点击「检查更新」。有新版时，应用会匹配系统、处理器和包格式，确认下载后显示进度，支持取消。文件保存到系统下载目录的独立子文件夹，通过大小与 SHA-256 校验后才可继续。Windows 可直接解压并定位新程序，macOS 和 DEB 打开系统安装器，AppImage 会获得执行权限并在文件管理器中显示。完成任务并退出旧版后再切换。官方版提醒只提供版本信息。

![设置中的 L4 Code 更新入口](screenshots/updates-zh.png)

### 给项目留一张便签

把鼠标移到侧栏项目旁的便签图标，记录发布清单或下一步。便签在本机保存，切换会话后仍能看到。

![项目便签里的发布检查清单](screenshots/project-notes-zh.png)

### 在一个地方调整常用功能

「设置 → L4 Code 增强」集中列出模型预设、提示词增强、会话主题和自动归档。分点写需求时也可以按 Tab 采纳增强建议，按 Esc 恢复原文。

![L4 Code 增强设置](screenshots/enhancements-zh.png)

## 使用技巧

| 想做的事 | 操作 |
| --- | --- |
| 给一个项目留交接信息 | 将鼠标移到项目图标上，写下便签。内容保存在本机 |
| 同时跟进多个任务 | 跨项目置顶会话，在侧栏预览进展、快速回复，或查看定时任务 |
| 把需求说清楚 | 点击输入框旁的双星，请增强模型提出修改建议。可以应用建议或保留原文 |
| 回顾长会话 | 在会话设置中开启 AI 话题整理，按主题跳转。标题自动更新可以单独开启 |
| 核对用量 | 查看上下文、缓存、生成速度和主代理的费用估算。实际收费以提供方账单为准 |

## 资料和更新

Windows 资料默认保存在 `%USERPROFILE%\AppData\Local\L4 Code`，macOS 使用 `~/Library/Application Support/L4 Code`，Linux 使用 `$XDG_DATA_HOME/l4code`（默认 `~/.local/share/l4code`）。0.2.0 首次配置为 Codex 和 Claude Code 分别创建独立目录。升级沿用已有设置。提示词增强默认手动触发，AI 话题整理、自动更新标题和产品使用分析默认关闭。开启自动增强会发送尚未提交的草稿，详见[隐私说明](PRIVACY.md)。

## 从源码构建

本仓库的 [src](src/) 保存相对官方版的定制源码、测试与资源。构建脚本会取回固定的[上游提交](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff)，核对版本后覆盖定制文件，再使用上游锁文件安装构建依赖。

在对应平台上准备 PowerShell 7.2+、Git、Node.js 26.14.0、pnpm 12.26.0 和 Rust stable。Windows 需要 MSVC 工具链、Visual Studio C++ Build Tools 和 Windows SDK。macOS 需要 Xcode 及命令行工具。Ubuntu 需要编译工具、libsecret 开发包、ImageMagick 和 Electron 运行库，完整列表见[工作流](.github/workflows/desktop.yml)。在仓库根目录运行以下命令，每次指定新的空目录。

```powershell
pwsh -NoProfile -File ./Build.ps1 -WorkDirectory .build/01
```

构建需要联网。macOS 和 Linux 沿用官方版打包器，暂存生产依赖时会再解析版本。安装包和校验文件生成在 `out`。重新构建同一版本前请先移走已有的同名文件。版本号独立于官方版，构建时间用于区分同一版本的不同构建。

[MIT 许可](LICENSE) · [来源与第三方声明](NOTICE.md)
