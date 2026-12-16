<p align="center"><img src="src/assets/diy/l4code.svg" width="82" height="82" alt="L4 Code"></p>

# L4 Code

[English](README.en.md) · [下载 Windows x64 版](https://github.com/linping404/l4code/releases/latest) · [隐私说明](PRIVACY.md) · [反馈问题](https://github.com/linping404/l4code/issues)

L4 Code 是一款适合同时处理多个项目的 AI 编程工作台。你可以在侧栏查看各个会话的进展，给另一个任务快速回复，再回到手上的代码。

由 [linping404](https://github.com/linping404) 维护，基于 [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16) 的非官方增强版。与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。

## 第一次使用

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

会话与设置默认保存在 `%USERPROFILE%\AppData\Local\L4 Code`，与官方版分开。已安装的提供方工具可能共用各自的登录状态。提示词增强默认手动触发，AI 话题整理、自动更新标题和产品使用分析默认关闭。开启自动增强会发送尚未提交的草稿，详见[隐私说明](PRIVACY.md)。

升级前结束运行中的任务，完全退出程序，备份资料目录。将新版本解压到**新文件夹**，从那里启动。删除旧程序目录不会删除上述资料。在「关于」里看到的官方版更新仅供参考，L4 Code 的新版本发布在[这里](https://github.com/linping404/l4code/releases)。

## 从源码构建

本仓库的 [src](src/) 保存相对官方版的定制源码、测试与资源。构建脚本会取回固定的[上游提交](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff)，核对版本后覆盖定制文件，再使用上游锁文件安装构建依赖。

在 Windows x64 上准备 PowerShell 7.2+、Git、Node.js 26.14.0、pnpm 12.26.0、Rust stable（MSVC 工具链）、Visual Studio C++ Build Tools 和 Windows SDK。在仓库根目录运行以下命令。建议使用较短的空目录，每次构建使用一个新目录。

```powershell
pwsh -NoProfile -File .\Build.ps1 -WorkDirectory D:\l4-build-01
```

构建需要联网。压缩包和校验文件生成在 `out`。版本号独立于官方版，构建时间用于区分同一版本的不同构建。

[MIT 许可](LICENSE) · [来源与第三方声明](NOTICE.md)
