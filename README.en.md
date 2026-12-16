# L4 Code

[简体中文](README.md) · [Download for Windows x64](https://github.com/linping404/l4code/releases/latest) · [Privacy](PRIVACY.md) · [Issues](https://github.com/linping404/l4code/issues)

L4 Code is a desktop workspace for coding with AI across multiple projects. Check progress in the sidebar, reply to another thread without leaving your work, and keep a local note for each project.

[linping404](https://github.com/linping404) maintains this unofficial fork of [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## Get started

1. Download [L4-Code-0.1.0-windows-x64.zip](https://github.com/linping404/l4code/releases/download/v0.1.0/L4-Code-0.1.0-windows-x64.zip). GitHub's Source code archives are for developers.
2. Extract the entire ZIP and open **L4 Code → L4 Code.exe**. Keep the other files alongside it. You do not need Node.js or build tools to open the app.
3. Set up your own agent, such as Codex or Claude Code, or choose **Start without an agent** to explore. Your provider may require additional software, a sign-in or a paid subscription.
4. Open **Settings → L4 Code enhancements**. Look for `++` next to customizable features. The app follows your system language on first use. To change it, open **Settings → General → Language**.

The first release runs the backend locally on Windows x64. Updates are manual. Managed T3 Connect sign-in and an app-managed WSL backend are unavailable in this release.

**Verify your download.** This release is unsigned. Check the download source and compare the result below with the matching `.sha256` file on the [release page](https://github.com/linping404/l4code/releases/tag/v0.1.0). Do not run the app if the values differ.

```powershell
Get-FileHash -Algorithm SHA256 .\L4-Code-0.1.0-windows-x64.zip
```

## Features and data

- Hover over a project icon to leave a local note. Pin threads across projects, preview progress and reply from the sidebar.
- Click the stars beside the composer to request a prompt rewrite. You can keep the original. Automatic mode sends unsent draft text to your chosen model.
- Enable AI conversation topics to navigate long threads by subject. Automatic title updates have a separate switch.
- Inspect context usage, cached tokens, response speed and estimated main-agent costs. Your provider determines the actual charges.

Product analytics, automatic prompt enhancement, AI topics and automatic title updates are off by default. Read [Privacy](PRIVACY.md) before enabling optional requests.

The default data folder is `%USERPROFILE%\AppData\Local\L4 Code`. The app keeps its own settings and conversations. Agent tools may reuse their existing credentials. Finish running tasks, quit the app and back up that folder before upgrading. Extract the new version to a fresh directory. Get updates from [L4 Code releases](https://github.com/linping404/l4code/releases). Upstream version notices are informational.

## Build

[src](src/) contains the customized sources, tests and resources. [Build.ps1](Build.ps1) verifies the exact [upstream commit](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff), applies the files and installs dependencies using the upstream lockfile.

Use Windows x64, PowerShell 7.2+, Git, Node.js 26.14.0, pnpm 12.26.0, stable Rust for MSVC, Visual Studio C++ Build Tools and the Windows SDK. Run from the repository root with network access and a fresh, short working path.

```powershell
pwsh -NoProfile -File .\Build.ps1 -WorkDirectory D:\l4-build-01
```

The ZIP and checksum appear under `out`. L4 Code uses independent version numbers. Build timestamps distinguish builds of the same version.

[MIT license](LICENSE) · [Third-party notices](NOTICE.md)
