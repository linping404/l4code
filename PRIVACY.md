# L4 Code 隐私说明

适用于 Windows x64、macOS（Apple Silicon 和 Intel）与 Linux x64。下方附英文说明。

**本机资料**　会话、设置、日志和浏览器资料保存在独立目录。Windows 默认使用 `%USERPROFILE%\AppData\Local\L4 Code`，macOS 使用 `~/Library/Application Support/L4 Code`，Linux 使用 `$XDG_DATA_HOME/l4code`（默认 `~/.local/share/l4code`）。项目便签保存在本机。会话图片可能保留本地快照，默认保留 30 天，删除会话时提前清理。移除程序文件夹会保留这些资料。清除资料前请退出应用并确认已备份所需内容。首次配置时，Codex 沿用本机 Codex CLI 目录，Claude Code 使用专属目录。升级保留已有配置。共用 Codex 目录时，登录和退出会影响其他客户端。在 L4 Code 中归档会话时，也会尝试同步归档可确认由它创建且未在别处继续的普通 Codex 会话。各智能体工具可能另行保存登录信息、历史和缓存。

**远程访问**　L4 Code 保留 T3 Connect 客户端，托管远程访问默认关闭。登录和连接使用 T3 Tools 提供的服务，受其服务条款和隐私政策约束。请使用自己的账号。启用后，获授权的设备可远程访问已连接的环境。L4 Code 不接管官方版的浏览器回跳协议。

**智能体与模型**　使用智能体时，所选服务商会处理请求。根据你的操作与授权，请求可能包含提示词、附件、历史消息、代码、文件路径和工具输出。初次引导中选择扫描已有会话，会读取所选来源的本地历史。请只打开可信项目，在批准文件或命令访问前检查权限。服务商的数据保留和计费规则由其自行制定。

**可选的 AI 请求**

- 提示词增强默认为手动。点击双星后会把草稿正文及最多四条近期提示词发给增强模型。启用自动模式后，停笔即可触发，**即使你还没有发送草稿**。默认等待 3 秒，处理最多 4,000 个字符。草稿附件和引用原文不随增强请求发送。自动模式可能在编辑期间预先连接模型服务。
- AI 整理会话主题和自动更新标题在新安装时默认开启，升级保留原设置。开启话题整理后，服务端会将话题列表与近期消息片段交给模型。打开自动标题更新后，话题变化时可能额外请求模型。可在会话设置中关闭这些功能。额外请求可能消耗额度。

**其他网络连接**　分级遥测和中继追踪默认关闭。Windows 默认在关闭窗口后继续驻留托盘，后台网络活动可能继续。可从托盘菜单退出。应用和智能体工具仍可能联网获取模型清单、提供方状态或版本信息。打开「关于」会向 GitHub 查询官方版版本。正式打包版默认每 6 小时匿名向 GitHub 检查一次 L4 Code 新版本（不发送凭据、Cookie、会话、草稿或项目内容），可在「设置 → 关于」关闭。确认更新后，应用会验证维护者离线 Ed25519 签名清单与安装包 SHA-256，校验在本机完成。官方版后台更新提醒与 IP 检测默认关闭。手动查询或开启自动 IP 检测时，模型所在环境会访问支持的模型服务域名。Gemini 会同时访问 ChatGPT 和 Claude 的域名来估算出口，两站地址不一致时不评分。服务端按提供商实例在内存中保留最近一个完整出口 IP 和各站评分，自动检测最多复用 2 小时内的评分。手动刷新、出口变化或需要补查评分时，按需将完整出口 IP 提交给 IPfastcheck、IPQuery、ips.al 和 [IPOK](https://ipok.io/)。评分站也可看到连接它的公网 IP。连接外部仓库、服务或远程环境时，相关服务会收到完成操作所需的请求。

**公开反馈**　[GitHub Issues](https://github.com/linping404/l4code/issues) 对公众可见。提交前请去除令牌、用户名、个人路径、会话和私有代码。

## Privacy notice in English

This notice covers L4 Code for Windows x64, macOS (Apple Silicon / Intel) and Linux x64.

The default data directory is `%USERPROFILE%\AppData\Local\L4 Code` on Windows, `~/Library/Application Support/L4 Code` on macOS and `$XDG_DATA_HOME/l4code` (default `~/.local/share/l4code`) on Linux. It holds conversations, settings, logs and browser data. Project notes stay local. Local image snapshots may be retained for 30 days and removed earlier when you delete the thread. Removing the program folder leaves this data in place. Quit the app and back up anything you need before deleting data. New installations use the local Codex CLI home and a separate Claude Code home. Upgrades keep existing settings. Signing in or out affects other clients sharing the Codex home. When you archive a thread, L4 Code also attempts to archive the corresponding regular Codex session if it can verify that it created the session and the session has not continued elsewhere. Agent tools may store separate credentials, history and caches.

Hosted remote access through T3 Connect is off by default. Sign-in and remote connections use services provided by T3 Tools under its terms and privacy policy. Use your own account. Once enabled, authorized devices can access your connected environment. L4 Code leaves the official app’s browser callback protocol unchanged.

Your chosen provider processes agent requests. Depending on your actions and permissions, these may include prompts, attachments, history, source code, paths and tool results. Opting into history discovery reads the selected tools’ local history. Review project access and command permissions carefully. Each provider sets its own retention and billing policies.

Prompt enhancement starts in manual mode. Clicking the stars sends draft text and up to four recent prompts to the enhancement model. Automatic mode can connect early and **send drafts before you submit them**, by default after three seconds of inactivity, up to 4,000 characters. Draft attachments and the original contents of references stay out of this request.

AI conversation topics and automatic title updates are on by default for new installations. Upgrades keep your previous choices. Topics send the topic list and recent excerpts for classification. When enabled, title reviews can make additional requests as the topic changes. You can turn these features off in thread settings. Extra requests may use your quota.

Tiered telemetry and relay tracing are off by default. On Windows, the app stays in the system tray by default when you close the window. Background network activity may continue until you quit from the tray menu. Model catalogs, provider status and version checks may still use the network. About checks GitHub for the upstream version. Packaged builds check GitHub anonymously every 6 hours for new L4 Code releases (without cookies, credentials, threads, drafts or project contents); you can disable this in Settings → About. When you choose to update, the app verifies the offline Ed25519-signed manifest and package SHA-256 locally. Background upstream notifications and IP reputation checks are off by default. IP checks contact supported model domains from the provider’s environment. Gemini estimates use the ChatGPT and Claude domains and skip scoring if their addresses differ. The server keeps the last full exit IP and scores in memory per provider instance. Automatic checks reuse scores for up to two hours. Manual refreshes, address changes and score updates send the full exit IP to IPfastcheck, IPQuery, ips.al and [IPOK](https://ipok.io/) as needed. These services also see the IP connecting to them. External repositories, remote environments and integrations receive requests necessary for the actions you take.

[GitHub issues](https://github.com/linping404/l4code/issues) are public. Remove credentials, personal details, paths, conversations and private code before posting.
