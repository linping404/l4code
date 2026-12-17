<p align="center"><img src="src/assets/diy/l4code.svg" width="82" height="82" alt="L4 Code"></p>

# L4 Code

**Let AI take on more work. Make your day a little easier.**

[简体中文](README.md) · [Download for desktop](https://github.com/linping404/l4code/releases/latest) · [Install with an agent](#3-install-with-an-agent) · [Privacy](PRIVACY.md) · [Issues](https://github.com/linping404/l4code/issues)

L4 Code is an unofficial, open-source fork of [T3 Code](https://github.com/pingdotgg/t3code). Drawing on cognitive science and human-computer interaction, we’ve refined the original interface to account for the natural limits of human cognition and make working across multiple projects and threads more comfortable.

> [linping404](https://github.com/linping404) maintains L4 Code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## 1. Why L4 Code exists — human attention has become the bottleneck in the agent loop

Why is it so hard for one person to keep up with several agents working in parallel? Four concepts from cognitive psychology help explain where that effort goes and how to reduce it.

① **Working memory.** Working memory lets us briefly hold and process information as we think. Its capacity is limited. In [*The Magical Number 4 in Short-Term Memory*](https://www.cambridge.org/core/journals/behavioral-and-brain-sciences/article/magical-number-4-in-shortterm-memory/44023F1147D4A1D44BDC0AD226838496), Cowan found evidence for a short-term memory capacity of three to five chunks of information under experimental conditions that limit strategies such as rehearsal.

② **Switch cost.** Switching tasks takes extra time and effort as we adjust to a new set of goals and rules. In experiments reviewed by [Monsell (2003)](https://pubmed.ncbi.nlm.nih.gov/12639695/), people responded more slowly and usually made more errors immediately after switching tasks.

③ **Attention residue.** After a switch, some of our attention can linger on the previous task. [Leroy (2009)](https://www.sciencedirect.com/science/article/pii/S0749597809000399) found that an unfinished task can hold your attention and affect your performance on the next one.

④ **Cognitive offloading.** In their review, [Risko and Gilbert (2016)](https://pubmed.ncbi.nlm.nih.gov/27542527/) describe how people use tools or their surroundings to reduce mental effort. In experiments by [Gilbert (2015)](https://pubmed.ncbi.nlm.nih.gov/25404057/), participants who could set external reminders carried out planned actions more accurately than those who had to rely on memory alone.

As AI grows more capable, agents can take on more tasks at once. That leaves one person with more decisions to make and more results to review. Increasingly, the pace of work depends on how much time and attention that person can give it.

**We built on T3 Code to take some of the effort out of tracking progress and finding context, so you can work with several agents at a pace that feels comfortable.**

## 2. What changes in L4 Code

🆕 New in L4 Code　·　✨ Improvements to existing T3 Code features

| ① Projects and threads | What you can do |
| --- | --- |
| ✨ **Compact sidebar** | Tighter vertical spacing fits more projects and threads on screen at the same font size. |
| ✨ **Project groups** | Threads are grouped by project by default, as in Codex. Scroll inside a busy project to keep the others in view, or expand it to see every thread. |
| ✨ **Cross-project pins** | Sending a message pins the thread. Threads stay in the order you last messaged them, even as replies arrive. |
| 🆕 **Hover preview & quick reply** | Hover over a thread in the sidebar to read its latest reply and send a follow-up, leaving your current draft untouched. |
| ✨ **Task progress** | Track main and side-chat status in the sidebar, and inspect the current step, tool calls, and elapsed time in Thread details. |
| 🆕 **Project notes** | Jot down “Check the small-screen layout before release” beside a project. Visible across threads, saved locally, never sent to the model. |
| 🆕 **Automatic archiving** | Auto-archive settled threads after your chosen number of days, and restore them anytime from the archive. |

![A project note in the sidebar with a reminder to review the mobile layout before release](screenshots/project-notes-en.png)

| ② Prompts, models and usage | What you can do |
| --- | --- |
| 🆕 **Prompt enhancement** | Click the stars beside the composer for clarifying questions or a suggested rewrite. Press `Tab` to accept or `Esc` to restore your draft. |
| 🆕 **AI conversation topics** | Turn on the topic index to jump back to earlier discussions or start a new thread with the relevant context. |
| ✨ **Auto-updating titles** | Optionally refresh thread titles as the discussion shifts, while keeping manual names and custom title rules. |
| 🆕 **Model presets** | Save models and reasoning levels across providers. Cycle presets with `Ctrl + ← / →` mid-draft, and toggle Fast with `Ctrl + ↑` where supported. |
| 🆕 **Quota and time left** | The border around the composer shows your remaining quota. For Codex credits, recent usage helps estimate how long your balance will last. |
| ✨ **Usage and costs** | Inspect context usage, token counts, cache hit rate, generation speed, and estimated main-agent cost (providers determine actual billing). |
| 🆕 **Timing & breakdown** | Get a rough estimate for short tasks based on past turns in the same thread. Click a reply’s duration to see time spent on model responses, tool calls, and waiting. |

| ③ Everyday tools | What you can do |
| --- | --- |
| 🆕 **Commit reminders** | Get a reminder next to Changes when uncommitted edits span several topics or grow large. |
| ✨ **Local HTML previews** | Click to preview inside the app, `Ctrl`-click to open in your system browser, or right-click to open in your editor. |
| ✨ **Project icons** | Projects without a custom icon automatically get distinct animal emoji, making similarly named projects easy to tell apart. |
| 🆕 **IP reputation** | Check a third-party reputation score for your public IP in the sidebar, manually or on a schedule (for reference only). |
| 🆕 **Break reminders** | Get a silent reminder after 45 minutes at the computer. Five minutes away resets the timer. |

## 3. Install with an agent

Copy either prompt into an agent that can run commands on your computer. It will follow the [installation guide](INSTALL.md#english) and check that the app opens. Your system may ask you to approve the first launch.

① **English**

```text
Follow https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md to install the latest stable L4 Code release on this computer.
Choose the matching package from linping404/l4code on GitHub Releases and verify its SHA-256 before installing.
Keep existing threads and settings. Never force-quit the app or bypass security prompts. Pause if you need my approval.
Launch the app and report the version, installation path and verification result.
```

② **中文**

```text
请按 https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md 在这台电脑上安装 L4 Code 最新正式版。
从 linping404/l4code 的 GitHub Releases 选择适合本机的安装包，校验 SHA-256 后再安装。
保留已有会话和设置，不要强制退出或绕过系统安全提示。需要我授权时请暂停并说明。
完成后请启动应用，告诉我版本、安装位置和验证结果。
```

## 4. Download L4 Code 0.2.0

| Platform | Download and verify | Installation |
| --- | --- | --- |
| Windows x64 | [zip](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-windows-x64.zip.sha256) | Extract the entire archive into a new folder and run `L4 Code.exe` |
| macOS · Apple Silicon | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-arm64.dmg.sha256) | Open the disk image and drag L4 Code to Applications |
| macOS · Intel | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-macos-x64.dmg.sha256) | Use the x64 image and drag L4 Code to Applications |
| Linux x64 · AppImage | [AppImage](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.AppImage.sha256) | Make the file executable and launch it. Keep the old file for rollback |
| Linux x64 · DEB | [deb](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.0/L4-Code-0.2.0-linux-x64.deb.sha256) | Open with the system package installer on Ubuntu 24.04 |
