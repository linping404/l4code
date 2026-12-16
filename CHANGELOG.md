[中文](#中文) · [English](#english) · [隐私说明 / Privacy](https://github.com/linping404/l4code/blob/v0.2.0/PRIVACY.md)

## 中文

L4 Code 是一款多项目 AI 编程工作台。你可以在侧栏跟进多个任务、快速回复其他会话，再回到手头的代码。**v0.2.0 首次同时提供 Windows、macOS 和 Linux 版本，并加入应用内更新。**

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

### 本次改进

- 新配置为 Codex 和 Claude Code 分别建立独立目录。已有用户沿用原来的登录和会话设置。
- 积分历史按账号和工作区保存。短暂查询失败时保留已有样本，剩余时长按最近 24 小时的使用情况估算。
- 新会话的主模型和备用模型参数菜单只高亮当前选择。Windows 通知使用 L4 Code 名称。

### 在应用内检查更新

打开「设置 → 关于 → L4 Code 更新」，点击「检查更新」。有新版时，应用会匹配系统、处理器和包格式，确认下载后显示进度，支持取消。文件保存到系统下载目录的独立子文件夹，通过大小与 SHA-256 校验后才可继续。Windows 可直接解压并定位新程序，macOS 和 DEB 打开系统安装器，AppImage 会获得执行权限并在文件管理器中显示。完成任务并退出旧版后再切换。官方版提醒只提供版本信息。

![设置中的 L4 Code 更新入口](https://raw.githubusercontent.com/linping404/l4code/v0.2.0/screenshots/updates-zh.png)

### 给项目留一张便签

把鼠标移到侧栏项目旁的便签图标，记录发布清单或下一步。便签在本机保存，切换会话后仍能看到。

![项目便签里的发布检查清单](https://raw.githubusercontent.com/linping404/l4code/v0.2.0/screenshots/project-notes-zh.png)

### 在一个地方调整常用功能

「设置 → L4 Code 增强」集中列出模型预设、提示词增强、会话主题和自动归档。分点写需求时也可以按 Tab 采纳增强建议，按 Esc 恢复原文。

![L4 Code 增强设置](https://raw.githubusercontent.com/linping404/l4code/v0.2.0/screenshots/enhancements-zh.png)

提示词增强默认手动触发。自动增强会发送未提交的草稿，AI 话题整理、自动标题和产品使用分析默认关闭。模型请求可能产生费用。[完整使用说明](https://github.com/linping404/l4code/blob/v0.2.0/README.md)

## English

L4 Code is a desktop workspace for coding with AI across multiple projects. Follow tasks in the sidebar, send a quick reply in another thread and return to your code. **Version 0.2.0 brings L4 Code to Windows, macOS and Linux, with in-app updates for all three.**

| Platform | Download and verify | Installation |
| --- | --- | --- |
| Windows x64 | [zip](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip.sha256) | Extract the entire archive into a new folder and run `L4 Code.exe` |
| macOS · Apple Silicon | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg.sha256) | Open the disk image and drag L4 Code to Applications |
| macOS · Intel | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg.sha256) | Use the x64 image and drag L4 Code to Applications |
| Linux x64 · AppImage | [AppImage](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage.sha256) | Make the file executable and launch it. Keep the old file for rollback |
| Linux x64 · DEB | [deb](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb.sha256) | Open with the system package installer on Ubuntu 24.04 |

**Apple Silicon testing**　The ARM64 DMG was cross-built on an Intel Mac. We mounted it and verified the ad hoc signature and the architecture of both the app and its resource monitor. GitHub had no ARM64 runner available, so a native launch on Apple Silicon remains untested.

**Upgrading from v0.1.0**　Finish your tasks, quit the app and back up your data first. The first release has no in-app updater, so download this ZIP manually once. Extract it into a new folder and launch the new executable. Your settings, threads and project notes carry over. Keep the previous folder until you have checked the new version.

Windows builds are unsigned. macOS builds are ad hoc signed without Developer ID or Apple notarization. Your system may block them. Check the source and matching SHA-256 before running. Stop if the checksum differs. GitHub's Source code archives are for developers.

### What changed

- New configurations give Codex and Claude Code separate home directories. Existing users keep their sign-in and thread settings.
- Credit history is tracked per account and workspace. Temporary lookup failures preserve earlier samples. Time remaining is estimated from the past 24 hours of usage.
- Primary and fallback model menus highlight the selected settings without extra default badges. Windows notifications now show the L4 Code name.

### Check for updates in the app

Go to **Settings → About → L4 Code updates** and select **Check for updates**. L4 Code finds the package for your OS, processor and installation format. You can track or cancel the download. The app saves it in a new folder inside Downloads and verifies its size and SHA-256. On Windows, extract the ZIP and locate the new executable from the app. On macOS and Debian-based systems, open the installer. AppImage users can reveal the executable file. Finish your work and quit the old version before switching. Upstream notifications are informational only.

![L4 Code update controls in Settings](https://raw.githubusercontent.com/linping404/l4code/v0.2.0/screenshots/updates-en.png)

### Leave a note for your next session

Hover over the note icon beside a project to edit a checklist or write down the next step. Notes stay on this computer and remain visible across threads.

![A release checklist in a project note](https://raw.githubusercontent.com/linping404/l4code/v0.2.0/screenshots/project-notes-en.png)

### Fine-tune your workflow

Open **Settings → L4 Code enhancements** for model presets, prompt enhancement, conversation topics and automatic archiving. When drafting a list, press Tab to accept a suggestion or Esc to restore your original text.

![L4 Code enhancements in Settings](https://raw.githubusercontent.com/linping404/l4code/v0.2.0/screenshots/enhancements-en.png)

Prompt enhancement starts in manual mode. Automatic mode sends unsent drafts. AI topics, automatic titles and analytics are off by default. Providers may charge for requests. [Read the guide](https://github.com/linping404/l4code/blob/v0.2.0/README.en.md)

---

基于 [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16) 的非官方增强版，由 linping404 维护，与 T3 Tools, Inc. 无隶属关系。

An unofficial fork of T3 Code v0.1.16 maintained by linping404. It is not affiliated with or endorsed by T3 Tools, Inc.

[完整变更 / Full changelog](https://github.com/linping404/l4code/compare/v0.1.0...v0.2.0)
