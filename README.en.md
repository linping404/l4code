# L4 Code

[简体中文](README.md) · [Latest release](https://github.com/linping404/l4code/releases/latest) · [Privacy](PRIVACY.md) · [Issues](https://github.com/linping404/l4code/issues)

L4 Code is a desktop workspace for coding with AI across multiple projects. Check progress in the sidebar, reply to another thread without leaving your work, and keep a local note for each project.

[linping404](https://github.com/linping404) maintains this unofficial fork of [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## Desktop test build 0.2.0

The [workflow](.github/workflows/desktop.yml) builds on each target OS, runs a terminal command, opens a synthetic conversation and checks a project note after a restart. See [Actions](https://github.com/linping404/l4code/actions) for results by commit. This branch does not publish releases.

| Platform | Local build | How to open |
| --- | --- | --- |
| Windows x64 | `L4-Code-0.2.0-windows-x64.zip` | Extract the full archive and open `L4 Code.exe` |
| macOS Apple Silicon | `L4-Code-0.2.0-macos-arm64.dmg` | Open the image and drag L4 Code to Applications |
| Linux x64 | `L4-Code-0.2.0-linux-x64.AppImage` and `.deb` | Make the AppImage executable or install the DEB on Ubuntu 24.04 |

Intel Macs can build a native x64 test package. Install the extra target with `rustup target add aarch64-apple-darwin` and pass `-AlsoBuildMacArm64` to also produce an Apple Silicon DMG. The Intel job checks the cross-built package's architecture and signature. A separate Apple Silicon job tests launching the app.

Verify the matching `.sha256` before running. The Windows build is unsigned. The Mac build has an ad hoc signature without Developer ID or notarization. Your system may block downloaded builds.

The app uses a local backend and manual updates. T3 Connect is off by default. Use your own account. Test builds keep separate account storage and leave the official app’s browser callback unchanged. Third-party sign-in flows that require that callback are unavailable. Wi-Fi controls are Windows-only. The managed WSL backend is not bundled.

## Windows release 0.1.0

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

The default data folder is `%USERPROFILE%\AppData\Local\L4 Code` on Windows, `~/Library/Application Support/L4 Code` on macOS and `$XDG_DATA_HOME/l4code` (default `~/.local/share/l4code`) on Linux. Fresh configurations in 0.2.0 give Codex and Claude Code separate homes. Upgrades retain existing settings. Finish running tasks, quit the app and back up that folder before upgrading. Get updates from [L4 Code releases](https://github.com/linping404/l4code/releases). Upstream version notices are informational.

## Build

[src](src/) contains the customized sources, tests and resources. [Build.ps1](Build.ps1) verifies the exact [upstream commit](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff), applies the files and installs dependencies using the upstream lockfile.

Build on the target OS with PowerShell 7.2+, Git, Node.js 26.14.0, pnpm 12.26.0 and stable Rust. Windows also requires MSVC, Visual Studio C++ Build Tools and the Windows SDK. Use Xcode and its command-line tools on macOS. For Ubuntu, see the build libraries in the [workflow](.github/workflows/desktop.yml). Run from the repository root with network access and a fresh working directory.

```powershell
pwsh -NoProfile -File ./Build.ps1 -WorkDirectory .build/01
```

The macOS and Linux packager resolves production dependencies again during staging. Packages and checksums appear under `out`. Move existing files aside before rebuilding the same version. L4 Code uses independent version numbers. Build timestamps distinguish builds of the same version.

[MIT license](LICENSE) · [Third-party notices](NOTICE.md)
