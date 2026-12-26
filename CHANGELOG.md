# v0.2.6

## L4 Code 0.2.6 · 基于 T3 Code 0.1.18

- **切换最近会话**　按 Ctrl+Tab 切到下一条，Ctrl+Shift+Tab 切到上一条。两个快捷键只在「最近会话」内循环。
- **关闭窗口后继续运行**　Windows 默认启用托盘驻留。要完全退出，请从托盘菜单退出。可在「设置 → 实验室」关闭驻留。
- **通知与隐私**　「仅在需要时通知」可按需开启，默认保留原有通知方式。分级遥测默认关闭。

Windows x64 用户可在「设置 → 关于」检查更新。请先结束任务、退出应用并备份 `%LOCALAPPDATA%\L4 Code`。首次启动会升级本地数据库，请等待完成。macOS 和 Linux 请[从源码构建](https://github.com/linping404/l4code/blob/v0.2.6/README.md#macos-和-linux)，本次未在这两个平台实测。

## L4 Code 0.2.6 · Based on T3 Code 0.1.18

- **Cycle through Recent Threads** with Ctrl+Tab for the next thread and Ctrl+Shift+Tab for the previous one. Both shortcuts stay within this list.
- **Keep working in the background** when you close the window on Windows. Quit from the system tray menu or disable this default behavior in Settings → Labs.
- **Notifications and privacy**　You can opt to receive notifications only when needed. Existing notification behavior remains the default. Tiered telemetry is off by default.

Windows x64 users can check for updates in Settings → About. Finish active tasks, quit the app and back up `%LOCALAPPDATA%\L4 Code` before upgrading. Allow time for the database upgrade on first launch. For macOS and Linux, [build from source](https://github.com/linping404/l4code/blob/v0.2.6/README.en.md#macos-and-linux). Neither platform was tested for this release.

# v0.2.5

## L4 Code 0.2.5 · 基于 T3 Code 0.1.17

- **会话分叉**　输入 `/fork`，从上一次完整回复另开会话，保留此前的对话内容。
- **找回历史会话**　在设置中搜索已归档会话，直接只读查看。两个汉字的关键词也能搜到更早的消息。
- **多任务与稳定性**　可展开后台任务详情。引入官方长会话渲染优化、Windows 后台进程保护和 Antigravity 工具加载修复，保留侧栏悬浮回复、收藏和项目便签。
- **细节修复**　辅助生成使用 Codex 积分前核对个人消费上限。移除增强页“最近会话已读保留”旁重复的 `++` 标识。

Windows x64 用户可在「设置 → 关于」检查更新。首次启动会升级本地数据库，大型会话库可能需要更久，请等待完成。建议升级前备份数据。macOS 和 Linux 请[从源码构建](https://github.com/linping404/l4code/blob/v0.2.5/README.md#macos-和-linux)，本次未在这两个平台实测。

## L4 Code 0.2.5 · Based on T3 Code 0.1.17

- **Fork a conversation** with `/fork` to branch from the last completed reply with the conversation so far.
- **Find older work** with archived thread search and read-only viewing. Two-character Chinese queries now reach older messages.
- **Track background work** with expandable details. This release includes upstream improvements to long conversations, Windows background processes and Antigravity tool loading. Hover replies, favorites and project notes remain available.
- **Fixes** include checking individual Codex spending limits before auxiliary requests use credits and removing a redundant `++` badge on the enhancements page.

Windows x64 users can check for updates in Settings → About. Back up your data first and allow time for the local database upgrade on first launch. For macOS and Linux, [build from source](https://github.com/linping404/l4code/blob/v0.2.5/README.en.md). Neither platform was tested for this release.

# v0.2.4

[中文版](https://github.com/linping404/l4code/blob/main/README.md) · [English guide](https://github.com/linping404/l4code/blob/main/README.en.md) · [隐私说明 / Privacy](https://github.com/linping404/l4code/blob/v0.2.4/PRIVACY.md)

## 应用内一键升级、侧栏更新提醒与体验优化

本次提供 Windows x64 ZIP。macOS 和 Linux 请[从源码构建](https://github.com/linping404/l4code/blob/main/README.md#macos-和-linux)。新版尚未在这两个平台实测。

Windows 正式版支持**应用内一键升级**，并默认开启侧栏左下角的 **L4 Code 新版提醒**：

- **一键下载、验签并自动重启更新**：应用内更新校验维护者离线 Ed25519 签名的 `release.json` 清单与完整 SHA-256，使用系统代理网络栈；在确认安装目录安全、试运行新版通过后再由独立更新接力程序原子替换并自动重启。若新版未通过早期启动确认则自动回滚，文件被占用时列出占用进程并原样保留旧版。
- **不打断运行中的本机任务**：新版本暂存完成后，若无本机运行中任务则 5 秒倒计时重启（可取消）；若有任务在跑则等待任务归零后再自动重启。
- **侧栏左下角默认提醒**：每 6 小时后台静默检查一次（失败静默），支持忽略该版本、明天提醒或在「设置 → 关于」关闭自动检查。
- **侧栏整理增强**：最近会话排除已置顶项，两区标题显示全区待处理和完成未读数量并支持点击直达；悬停最近会话可点「×」单条移除或顶部「清空所有」，5 秒内可撤销；置顶项目名后常显实心图钉，项目拖拽排序经过标题、展开会话和行间空隙时持续标出插入线并支持跨区置顶/取消置顶。
- **出口 IP 纯净度升级**：Codex 与 Claude Code 探测官方域名，Gemini 交叉比对两站给出参考分，国产、本地及未适配中转隐藏并停测；接入 IPOK 四站并发查询同一 IP，显示有效评分均值与明细。
- **会话收藏与归档**　点击星标即可收藏会话，收藏与置顶互相独立。支持只读查看归档会话，修复侧栏悬浮预览和星标颜色。
- **连接与评分提示**　完善浏览器选择和 Codex 桌面连接提示，优化 IP 评分缓存，区分缺分和限流。

**升级说明**　Windows v0.2.0–v0.2.2 尚无一键替换逻辑，需要最后手动升级一次到 v0.2.4（建议 Windows 用户将程序解压到固定独立目录，如 `%LOCALAPPDATA%\Programs\L4 Code\`）。升级到 v0.2.4 之后，后续新版本即可在侧栏提醒或「设置 → 关于」里点一下完成更新。

## One-click in-app updates, sidebar update alerts & sidebar/IP improvements

This release includes a Windows x64 ZIP. On macOS and Linux, [build from source](https://github.com/linping404/l4code/blob/main/README.en.md#macos-and-linux). This version is untested on both platforms.

Windows release builds support **one-click in-app upgrades** and enable **sidebar L4 Code update alerts** by default:

- **Signed, atomic self-update**: In-app updates verify an offline Ed25519-signed `release.json` manifest and full SHA-256 through Electron's system-proxy network stack. All verification, staging and `--version` trial checks finish before quitting; a detached native helper swaps the installation atomically and automatically rolls back if the new build fails early startup.
- **Safe around active local tasks**: After staging, L4 Code starts a cancellable 5-second restart countdown when idle, or waits automatically until running local tasks finish.
- **Default-on sidebar update alerts**: Silently checks GitHub every 6 hours in the background with one-click update, snooze, dismiss, and an opt-out switch in Settings → About.
- **Sidebar refinements**: Recents excludes pinned threads; both sections show total pending and unread counts with click-to-jump; hover `×` or section Clear removes recent items with 5-second undo; pinned projects show a persistent pin icon and continuous drag-and-drop insertion cues across sections.
- **Four-service IP reputation**: Codex and Claude Code probe their official endpoints, Gemini cross-checks ChatGPT and Claude as references, and unsupported providers stay hidden. Four services (including IPOK) are queried in parallel for the mean score and breakdown.
- **Favorites and archives**　Star threads independently of pinning. Read archived threads without restoring them. Fixed sidebar hover previews and star colors.
- **Connection and score feedback**　Improved browser selection, Codex desktop connection guidance and IP score caching. Missing scores and rate limits now have distinct messages.

**Upgrading**　Windows users on v0.2.0–v0.2.2 need one final manual upgrade to v0.2.4 (on Windows, extract to a fixed dedicated folder such as `%LOCALAPPDATA%\Programs\L4 Code\`). From v0.2.4 onward, future releases update with a single click inside the app.

[完整变更 / Full changelog](https://github.com/linping404/l4code/compare/v0.2.2...v0.2.4)

# v0.2.2

[中文版](https://github.com/linping404/l4code/blob/v0.2.2/README.md) · [English guide](https://github.com/linping404/l4code/blob/v0.2.2/README.en.md) · [隐私说明 / Privacy](https://github.com/linping404/l4code/blob/v0.2.2/PRIVACY.md)

## 这次值得等一会儿吗？

从第一轮对话起，L4 Code 就能预测任务是否会在发送后 1 分钟内完成。有把握时，输入框上方会显示「预计 1 分钟内完成」。没有提示时，任务也可能很快结束。

<a href="screenshots/minute-zh.png"><img src="screenshots/minute-zh.png" width="722" alt="输入框上方显示「预计 1 分钟内完成」"></a>

预测在本机运行，结合梯度提升回归树（GBRT）和岭回归（Ridge Regression），只使用本轮请求和已经收到的进度等信号。无需历史样本，不额外调用大语言模型。使用 xhigh、max、ultra 或 persistent 时，会等到首条完整进度或流式正文到达后才可能提示。

**升级**　v0.2.0 和 v0.2.1 可在「设置 → 关于」检查更新。Windows 包未签名，macOS 包仅有临时签名，未经 Apple 公证。请核对同名 `.sha256` 文件。

Apple Silicon 包由 Intel Mac 交叉构建，已检查签名和架构，尚未在 Apple Silicon 上实测启动。

## Is it worth waiting a minute?

Starting with your first message, L4 Code predicts whether the task will finish within one minute of sending. When confidence is high, “Expected to finish within 1 minute” appears above the composer. A task can still finish quickly without a hint.

<a href="screenshots/minute-en.png"><img src="screenshots/minute-en.png" width="722" alt="Expected to finish within 1 minute above the composer"></a>

The prediction runs on your device using gradient boosting regression trees (GBRT) and ridge regression. It uses only the current request and incoming events, with no conversation history or extra LLM calls. At xhigh, max, ultra or persistent effort, the hint waits for a complete progress update or a streaming final answer.

**Upgrade**　In v0.2.0 or v0.2.1, go to Settings → About to check for updates. The Windows build is unsigned. The macOS builds are ad hoc signed and not notarized. Verify your download against its matching `.sha256` file.

The Apple Silicon package was cross-built on an Intel Mac. Its signature and architecture were checked, but native launch on Apple Silicon remains untested.

[完整变更 / Full changelog](https://github.com/linping404/l4code/compare/v0.2.1...v0.2.2)

# v0.2.1

[中文版](https://github.com/linping404/l4code/blob/v0.2.1/README.md) · [English guide](https://github.com/linping404/l4code/blob/v0.2.1/README.en.md) · [隐私说明 / Privacy](https://github.com/linping404/l4code/blob/v0.2.1/PRIVACY.md)

## 最近会话和置顶分开了

发送消息后，会话自动进入「最近会话」。想长期保留的会话可以手动置顶，原有图钉会保留。已读会话离开后默认保留 8 小时，时长可以在「设置 → L4 Code 增强」中调整。

![最近会话、已置顶和项目分区](https://raw.githubusercontent.com/linping404/l4code/v0.2.1/screenshots/workspace-zh.png)

- 在手动排序模式下，拖动项目标题就能调整顺序。
- 悬停可预览上次回复和本轮进度，直接发送下一条消息。仅查看预览会保留完成标记，打开会话后才清除。
- 交互图可以跟随对应段落显示。旧回复保留原有布局。
- 输入框边框优先显示 Codex 5 小时余量。鼠标移到任意一条边或圆角即可查看详情。

**升级**　v0.2.0 可在「设置 → 关于」检查更新。v0.1.0 请手动下载。完成运行中的任务后退出旧版，Windows 用户请将 ZIP 完整解压到新目录。请核对下方安装包同名的 `.sha256` 文件。Windows 包未签名，macOS 包仅有临时签名，未经 Apple 公证。

**Apple Silicon**　ARM64 DMG 在 Intel Mac 上交叉构建，已挂载并检查临时签名、主程序和资源监控程序的架构。尚未在 Apple Silicon 上实测启动和终端。

**设置和数据**　升级保留原有选择。新安装默认开启 AI 会话主题和自动标题，可能额外消耗模型额度，可在「设置 → 会话」关闭。提示词增强仍默认手动触发。新配置沿用本机 Codex CLI 目录，共用登录状态。归档时，L4 Code 会尝试同步归档由它创建、且确认未在别处续聊的普通 Codex 会话。

## Recent and pinned threads now have separate lists

Sending a message puts the thread in Recents. Pin the ones you want to keep close. Existing pins stay in place. Read threads remain in Recents for eight hours after you leave them. Adjust this in Settings → L4 Code enhancements.

![Separate sections for recent threads, pins and projects](https://raw.githubusercontent.com/linping404/l4code/v0.2.1/screenshots/workspace-en.png)

- Drag project headings to reorder them in manual mode.
- Hover to read the last reply, follow progress or send another message. Previewing a thread keeps its completion indicator until you open it.
- Interactive figures can appear next to the paragraphs they illustrate. Earlier replies retain their layout.
- The composer border prioritizes the remaining five-hour Codex quota. Hover over any edge or corner for details.

**Updating**　From v0.2.0, check for updates in Settings → About. From v0.1.0, download manually. Finish active tasks and quit the old version first. On Windows, extract the entire ZIP to a new folder. Check the matching `.sha256` file below. The Windows package is unsigned. Mac builds are ad hoc signed and have not been notarized by Apple.

**Apple Silicon**　The ARM64 DMG was cross-built on an Intel Mac. We mounted the image and verified the ad hoc signature and the architectures of the app and resource monitor. App launch and the terminal have not been tested on Apple Silicon.

**Settings and data**　Upgrades preserve your choices. New installations enable AI topics and automatic titles by default. These can use additional quota and can be turned off in Settings → Threads. Prompt enhancement remains manual by default. New configurations share the local Codex CLI home and sign-in state. When you archive a thread, L4 Code also tries to archive its regular Codex session if it can confirm that it created the session and it has not continued elsewhere.

[完整变更 / Full changelog](https://github.com/linping404/l4code/compare/v0.2.0...v0.2.1)

# v0.2.0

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
