# L4 Code

[简体中文](README.md) · [Latest release](https://github.com/linping404/l4code/releases/latest) · [Privacy](PRIVACY.md) · [Issues](https://github.com/linping404/l4code/issues)

L4 Code is a desktop workspace for coding with AI across multiple projects. Check progress in the sidebar, reply to another thread without leaving your work, and keep a local note for each project.

[linping404](https://github.com/linping404) maintains this unofficial fork of [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## Install with an agent

Copy either prompt into an agent that can run commands on your computer. It will follow the [installation guide](INSTALL.md#english) and check that the app opens. Your system may ask you to approve the first launch.

**English**

```text
Follow https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md to install the latest stable L4 Code release on this computer.
Choose the matching package from linping404/l4code on GitHub Releases and verify its SHA-256 before installing.
Keep existing threads and settings. Never force-quit the app or bypass security prompts. Pause if you need my approval.
Launch the app and report the version, installation path and verification result.
```

**中文**

```text
请按 https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md 在这台电脑上安装 L4 Code 最新正式版。
从 linping404/l4code 的 GitHub Releases 选择适合本机的安装包，校验 SHA-256 后再安装。
保留已有会话和设置，不要强制退出或绕过系统安全提示。需要我授权时请暂停并说明。
完成后请启动应用，告诉我版本、安装位置和验证结果。
```

## Download L4 Code 0.2.0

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

## Getting started

Set up an agent such as Codex or Claude Code, or choose **Start without an agent** to explore. Providers may require additional tools, a login or a paid plan. Change the language in **Settings → General**. The app runs a local backend. T3 Connect is off by default and sign-in flows that require the official app’s browser callback are unavailable. Wi-Fi controls are Windows-only. The managed WSL backend is not bundled.

## Highlights

### Check for updates in the app

Go to **Settings → About → L4 Code updates** and select **Check for updates**. L4 Code finds the package for your OS, processor and installation format. You can track or cancel the download. The app saves it in a new folder inside Downloads and verifies its size and SHA-256. On Windows, extract the ZIP and locate the new executable from the app. On macOS and Debian-based systems, open the installer. AppImage users can reveal the executable file. Finish your work and quit the old version before switching. Upstream notifications are informational only.

![L4 Code update controls in Settings](screenshots/updates-en.png)

### Leave a note for your next session

Hover over the note icon beside a project to edit a checklist or write down the next step. Notes stay on this computer and remain visible across threads.

![A release checklist in a project note](screenshots/project-notes-en.png)

### Fine-tune your workflow

Open **Settings → L4 Code enhancements** for model presets, prompt enhancement, conversation topics and automatic archiving. When drafting a list, press Tab to accept a suggestion or Esc to restore your original text.

![L4 Code enhancements in Settings](screenshots/enhancements-en.png)

## Features and data

- Hover over a project icon to leave a local note. Pin threads across projects, preview progress and reply from the sidebar.
- Click the stars beside the composer to request a prompt rewrite. You can keep the original. Automatic mode sends unsent draft text to your chosen model.
- Enable AI conversation topics to navigate long threads by subject. Automatic title updates have a separate switch.
- Inspect context usage, cached tokens, response speed and estimated main-agent costs. Your provider determines the actual charges.

Product analytics, automatic prompt enhancement, AI topics and automatic title updates are off by default. Read [Privacy](PRIVACY.md) before enabling optional requests.

The default data folder is `%USERPROFILE%\AppData\Local\L4 Code` on Windows, `~/Library/Application Support/L4 Code` on macOS and `$XDG_DATA_HOME/l4code` (default `~/.local/share/l4code`) on Linux. Fresh configurations in 0.2.0 give Codex and Claude Code separate homes. Upgrades retain existing settings. Finish running tasks, quit the app and back up that folder before upgrading. Get updates from [L4 Code releases](https://github.com/linping404/l4code/releases). Upstream version notices are informational.

## Build

[src](src/) contains the customized sources, tests and resources. [Build.ps1](Build.ps1) verifies the exact [upstream commit](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff), applies the files and installs dependencies using the upstream lockfile.

Build on the target OS with PowerShell 7.2+, Git, Node.js 26.14.0, pnpm 12.26.0 and stable Rust. Windows also requires MSVC, Visual Studio C++ Build Tools and the Windows SDK. Use Xcode and its command-line tools on macOS. For Ubuntu, see the build libraries in the [workflow](.github/workflows/desktop.yml). Run from the repository root with network access and a fresh working directory.

```powershell
pwsh -NoProfile -File ./Build.ps1 -WorkDirectory .build/01
```

The macOS and Linux packager resolves production dependencies again during staging. Packages and checksums appear under `out`. Move existing files aside before rebuilding the same version. L4 Code uses independent version numbers. Build timestamps distinguish builds of the same version.

[MIT license](LICENSE) · [Third-party notices](NOTICE.md)
