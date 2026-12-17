<p align="center"><img src="src/assets/diy/l4code.svg" width="82" height="82" alt="L4 Code"></p>

# L4 Code

**让 AI 承担更多工作，让人工作得更舒服。**

[English](README.en.md) · [下载桌面版](https://github.com/linping404/l4code/releases/latest) · [让 Agent 帮你安装](#三让-agent-帮你安装) · [隐私说明](PRIVACY.md) · [反馈问题](https://github.com/linping404/l4code/issues)

L4 Code 是基于 [T3 Code](https://github.com/pingdotgg/t3code) 的非官方开源增强版。我们从认知科学与人机交互的角度出发，围绕人类天然的认知局限，优化了原生应用的交互体验，让多项目、多会话并行工作更加轻松、舒适。

> L4 Code 由 [linping404](https://github.com/linping404) 维护，与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。

## 一、为什么做 L4 Code：人已成为 Agent 工作循环中的瓶颈

为什么一个人很难同时跟进多个 Agent？下面四个认知心理学概念，能帮我们理解这种负担从何而来，又该如何减轻。

① **工作记忆（Working Memory）**　工作记忆让人能在思考时暂时保留和处理信息，但它的容量有限。Cowan 在《[The Magical Number 4 in Short-Term Memory](https://www.cambridge.org/core/journals/behavioral-and-brain-sciences/article/magical-number-4-in-shortterm-memory/44023F1147D4A1D44BDC0AD226838496)》中指出，在限制复述等记忆策略的实验条件下，短时记忆通常只能容纳 3～5 个信息组块。

② **任务切换成本（Switch Cost）**　从一项任务转向另一项任务时，重新适应不同的目标和规则需要额外的时间和精力。[Monsell（2003）](https://pubmed.ncbi.nlm.nih.gov/12639695/) 总结的实验发现，人们刚切换任务时反应会变慢，通常也更容易出错。

③ **注意力残留（Attention Residue）**　切换任务后，部分注意力仍停留在先前的任务上。[Leroy（2009）](https://www.sciencedirect.com/science/article/pii/S0749597809000399) 发现，未完成的任务可能继续占用注意力，影响接下来的工作。

④ **认知卸载（Cognitive Offloading）**　[Risko 和 Gilbert（2016）](https://pubmed.ncbi.nlm.nih.gov/27542527/) 在综述中指出，人可以借助外部工具或环境来减轻认知负担。[Gilbert（2015）](https://pubmed.ncbi.nlm.nih.gov/25404057/) 的实验发现，能设置外部提醒的参与者比只能依靠记忆的参与者更准确地执行了预定动作。

AI 越强，Agent 能同时推进的任务就越多。可人的时间和注意力依然有限，整个工作循环的速度，越来越取决于人能多快做出判断、审阅结果。

**我们在 T3 Code 的基础上做这些改进，就是希望你少为记进度、找上下文分心，哪怕同时跟进几个 Agent，也能按自己的节奏工作，轻松一点，舒服一点。**

## 二、L4 Code 带来了什么

🆕 新增功能　·　✨ 对原有功能和界面的改进

| ① 项目与会话 | 用起来有什么不同 |
| --- | --- |
| ✨ **紧凑侧栏** | 收紧纵向间距，字号不变，一屏能装下更多项目与会话 |
| ✨ **按项目管理会话** | 默认像 Codex 一样按项目分组。可以在组内滚动，给其他项目留出空间，也能展开全部会话 |
| ✨ **跨项目置顶** | 发出消息后自动置顶，按你上次发送的时间排序。多个 Agent 陆续回复时，列表不会来回跳 |
| 🆕 **悬浮预览与快速回复** | 鼠标悬停即可读完其他会话的最新回复并直接发指令，当前会话的草稿留在原处 |
| ✨ **任务进度** | 在侧栏查看主会话与侧聊的运行状态，在详情卡看当前步骤、工具调用和累计耗时 |
| 🆕 **项目便签** | 在项目名旁写下「发布前再测一次窄屏」，切换会话后仍能看到。便签只保存在本机，不发给模型 |
| 🆕 **自动归档** | 已搞定的会话按设定天数自动归档，需要时仍可恢复 |

![在侧栏打开项目便签，记录发布前还要检查的移动端布局](screenshots/project-notes-zh.png)

| ② 提示词、模型与用量 | 用起来有什么不同 |
| --- | --- |
| 🆕 **AI 提示词增强** | 点击输入框旁的双星，让 AI 追问遗漏的条件或给出改写建议。按 `Tab` 采纳，按 `Esc` 恢复原文 |
| 🆕 **AI 会话主题** | 开启后把长对话整理成主题目录，点选回到对应讨论，也能带着上下文另开会话 |
| ✨ **自动更新标题** | 讨论重点改变时可自动更新会话标题，保留手动命名，也支持自定义标题规则 |
| 🆕 **跨提供商模型预设** | 把常用模型和推理强度存成预设，写到一半也能按 `Ctrl + ← / →` 切换。支持 Fast 的模型可用 `Ctrl + ↑` 切换速度 |
| 🆕 **额度与剩余时长** | 输入框外圈显示当前账号的剩余额度。使用 Codex 积分时，还能按近期消耗估算可用时长 |
| ✨ **用量与费用** | 查看上下文占用、Token 用量、缓存命中率、生成速度与主 Agent 预估费用（实际收费以提供商账单为准） |
| 🆕 **任务估时与耗时分析** | 根据同一会话的历史估算短任务要等多久。完成后点击用时，查看模型、工具和等待各占了多少时间 |

| ③ 日常开发 | 用起来有什么不同 |
| --- | --- |
| 🆕 **待提交提醒** | 改动跨了几个话题或积累较多时，在「更改」旁提醒整理 Git 提交 |
| ✨ **本地 HTML 预览** | 单击在应用内预览，按住 `Ctrl` 点击用系统浏览器打开，右键可在编辑器中打开 |
| ✨ **项目图标** | 没有自选图标的项目会自动分配不同的动物 Emoji，名字相似也容易分辨 |
| 🆕 **出口 IP 评分** | 在侧栏查看当前出口 IP 的第三方纯净度评分，支持手动查询或定时检测（结果仅供参考） |
| 🆕 **休息提醒** | 连续使用电脑 45 分钟后发出静音系统提醒，离开 5 分钟自动重新计时 |

## 三、让 Agent 帮你安装

把下面任一段提示词复制给能操作你电脑的 Agent。它会按[安装指南](INSTALL.md)选择安装包并验证启动。系统可能需要你亲自确认首次打开。

① **中文**

```text
请按 https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md 在这台电脑上安装 L4 Code 最新正式版。
从 linping404/l4code 的 GitHub Releases 选择适合本机的安装包，校验 SHA-256 后再安装。
保留已有会话和设置，不要强制退出或绕过系统安全提示。需要我授权时请暂停并说明。
完成后请启动应用，告诉我版本、安装位置和验证结果。
```

② **English**

```text
Follow https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md to install the latest stable L4 Code release on this computer.
Choose the matching package from linping404/l4code on GitHub Releases and verify its SHA-256 before installing.
Keep existing threads and settings. Never force-quit the app or bypass security prompts. Pause if you need my approval.
Launch the app and report the version, installation path and verification result.
```

## 四、下载 L4 Code 0.2.0

| 平台 | 下载与校验 | 安装方式 |
| --- | --- | --- |
| Windows x64 | [zip](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip.sha256) | 完整解压到新目录，启动 `L4 Code.exe` |
| macOS · Apple Silicon | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg.sha256) | 打开磁盘映像，拖入「应用程序」 |
| macOS · Intel | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg.sha256) | 选择 x64 版本，拖入「应用程序」 |
| Linux x64 · AppImage | [AppImage](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage.sha256) | 添加执行权限后运行，保留原文件以便回退 |
| Linux x64 · DEB | [deb](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb.sha256) | 在 Ubuntu 24.04 上用系统安装器打开 |
