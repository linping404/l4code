<p align="center"><img src="src/assets/diy/l4code.svg" width="82" height="82" alt="L4 Code"></p>

# L4 Code

**让 AI 承担更多工作，让人工作得更舒服。**

[English](README.en.md) · [功能一览](#二l4-code-带来了什么) · [下载桌面版](https://github.com/linping404/l4code/releases/latest) · [让 Agent 帮你安装](#三让-agent-帮你安装) · [隐私说明](PRIVACY.md) · [反馈问题](https://github.com/linping404/l4code/issues)

L4 Code 是一款开源、跨平台的 AI 编程工作台，也是 [T3 Code](https://github.com/pingdotgg/t3code) 的非官方增强版。你可以在同一个窗口里集中管理多个项目的 Codex、Claude Code 等 AI 编程会话。

同时推进多项任务时，把鼠标悬停在其他会话上就能预览并回复，无需离开当前会话。跨项目置顶、AI 会话主题整理和项目便签帮你跟踪进度，减少来回切换时的注意力消耗。

![工作区左侧依次显示最近会话、已置顶和项目，右侧展开会话详情](screenshots/workspace-zh.png)

> L4 Code 由 [linping404](https://github.com/linping404) 维护，与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。

## 一、为什么做 L4 Code：人已成为 Agent 工作循环中的瓶颈

为什么一个人很难同时跟进多个 Agent？下面四个认知心理学概念，能帮我们理解这种负担从何而来，又该如何减轻。

1. **工作记忆（Working Memory）**　工作记忆让人能在思考时暂时保留和处理信息，但它的容量有限。Cowan 在《[The Magical Number 4 in Short-Term Memory](https://www.cambridge.org/core/journals/behavioral-and-brain-sciences/article/magical-number-4-in-shortterm-memory/44023F1147D4A1D44BDC0AD226838496)》中指出，在限制复述等记忆策略的实验条件下，短时记忆通常只能容纳 3～5 个信息组块。

2. **任务切换成本（Switch Cost）**　从一项任务转向另一项任务时，重新适应不同的目标和规则需要额外的时间和精力。[Monsell（2003）](https://pubmed.ncbi.nlm.nih.gov/12639695/) 总结的实验发现，人们刚切换任务时反应会变慢，通常也更容易出错。

3. **注意力残留（Attention Residue）**　切换任务后，部分注意力仍停留在先前的任务上。[Leroy（2009）](https://www.sciencedirect.com/science/article/pii/S0749597809000399) 发现，未完成的任务可能继续占用注意力，影响接下来的工作。

4. **认知卸载（Cognitive Offloading）**　[Risko 和 Gilbert（2016）](https://pubmed.ncbi.nlm.nih.gov/27542527/) 在综述中指出，人可以借助外部工具或环境来减轻认知负担。[Gilbert（2015）](https://pubmed.ncbi.nlm.nih.gov/25404057/) 的实验发现，能设置外部提醒的参与者比只能依靠记忆的参与者更准确地执行了预定动作。

AI 越强，Agent 能同时推进的任务就越多。可人的时间和注意力依然有限，整个工作循环的速度，越来越取决于人能多快做出判断、审阅结果。

**L4 Code 的设计目标是减少跟踪任务进度和查找上下文所需的精力，让人把更多注意力放在判断和决策上。**

## 二、L4 Code 带来了什么

<img src="screenshots/new.png" width="33" height="16" alt="NEW"> 新增功能　·　<img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> 增强功能　·　截图中的项目、会话和用量均为示例。

### 1. 项目管理与并行会话

<table>
  <tr>
    <td width="53%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>最近会话</strong><br><br>各项目的会话按用户最近一次发送消息的时间排序。运行中、待审批、待回答和未读的会话持续显示。已读会话在离开后默认保留 8 小时，时长可调。<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>跨项目置顶</strong><br><br>不同项目的会话可集中置顶。再次发送消息会将会话移至首位，Agent 的回复不影响排序。<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>数字跳转</strong><br><br>按住 <code>Ctrl</code> 查看编号，再按 <code>1</code> 到 <code>9</code> 跳转。同一会话在不同分区共用一个编号，如图中的 <code>Ctrl + 2</code>。
    </td>
    <td width="47%" align="center" valign="middle">
      <a href="screenshots/thread-shortcuts-zh.png"><img src="screenshots/thread-shortcuts-zh.png" width="280" alt="按住 Ctrl 后，最近会话和已置顶中的无障碍测试都显示 Ctrl+2"></a>
    </td>
  </tr>
  <tr>
    <td width="53%" valign="middle">
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>按项目分组</strong><br><br>每个项目默认显示 6 行。会话更多时，可以在组内滚动，也可以展开全部。<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>紧凑侧栏与项目图标</strong><br><br>紧凑模式缩小行距，保留原有字号。未设置图标的项目会自动分配动物表情。<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>自动更新会话标题</strong><br><br>标题默认采用 <code>MM/DD-HH-主题</code>，按会话创建时的北京时间标记，主题最多 12 字。讨论转向后，AI 可更新主题，保留日期和小时。手动命名的标题保持不变。
    </td>
    <td width="47%" align="center" valign="middle">
      <a href="screenshots/project-groups-zh.png"><img src="screenshots/project-groups-zh.png" width="280" alt="按项目分组的紧凑侧栏，用不同图标和日期标题区分会话"></a>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>项目便签</strong><br><br>
      项目便签可记录发布清单或待办事项，同一项目下的所有会话共用一份便签。内容仅保存在本机，不发送给模型。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/project-notes-zh.png"><img src="screenshots/project-notes-zh.png" width="100%" alt="地图工作室的便签，下一步是检查窄屏布局"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>悬浮预览与快速回复</strong><br><br>
      鼠标悬停在侧栏会话上时，可预览最近一条已完成的回复，并在浮窗中发送消息。当前会话和未发送的草稿保持不变。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/quick-reply-zh.png"><img src="screenshots/quick-reply-zh.png" width="100%" alt="在另一个会话的悬浮卡片中阅读结果并输入追问"></a>
    </td>
  </tr>
</table>

<img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> **并排侧聊**　在会话详情中选择「打开侧聊」，可在右侧面板单独讨论相关问题。主会话保留原有草稿，侧聊内容可通过「添加到聊天」引入主会话。

<a href="screenshots/side-chat-zh.png"><img src="screenshots/side-chat-zh.png" width="100%" alt="主会话保留回归测试草稿，侧聊讨论关闭筛选面板后如何归还焦点"></a>

<table>
  <tr>
    <td width="48%" valign="middle">
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>任务进度</strong><br><br>侧栏显示主会话和侧聊的运行状态。点开右侧的「任务进度」，可以看到工具调用次数和用时。<br><br>图中正在测试三种屏幕宽度。4 步中已完成 2 步，所以进度条显示 50%。
    </td>
    <td width="52%" align="center" valign="middle">
      <a href="screenshots/task-progress-zh.png"><img src="screenshots/task-progress-zh.png" width="305" alt="任务已完成两步，正在运行测试，最后一步是整理对比截图"></a>
    </td>
  </tr>
  <tr>
    <td width="48%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>待提交提醒</strong><br><br>
      改动跨了多个话题，或积累了较多文件和代码改动时，「更改」旁会出现「建议整理提交」。点这里查看改动，再决定如何拆分提交。
    </td>
    <td width="52%" align="center" valign="middle">
      <a href="screenshots/commit-zh.png"><img src="screenshots/commit-zh.png" width="320" alt="更改行中的建议整理提交提醒"></a>
    </td>
  </tr>
</table>

### 2. AI 辅助与模型选择

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>AI 会话主题</strong><br><br>
      AI 按主题整理对话，将同一主题下不连续的轮次归在一起。图中「筛选面板与条件标签」涵盖第 1–3 轮和第 5 轮。点击轮次可跳转到原文。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/topics-zh.png"><img src="screenshots/topics-zh.png" width="292" alt="主题目录把同一话题的多段讨论归在一起，当前选中第 4 轮"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>从主题另开会话</strong><br><br>
      点击主题右侧的箭头，新会话的草稿会自动引用原会话并标注相关轮次。原会话及其草稿保持不变。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/topic-continue-zh.png"><img src="screenshots/topic-continue-zh.png" width="100%" alt="新草稿引用移动端布局第 4 轮，并追问按 Esc 后焦点的位置"></a>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>AI 提示词增强</strong><br><br>
      点击输入框中的双星图标，AI 可针对草稿中尚未明确的条件提问。图中可选择需要检查的操作和结果形式。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/prompt-questions-zh.png"><img src="screenshots/prompt-questions-zh.png" width="100%" alt="草稿澄清卡片中已勾选标签换行和横屏按钮"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <strong>查看改写建议</strong><br><br>
      AI 也可直接生成改写建议。图中的建议明确了三种屏幕宽度、需要检查的遮挡问题和截图要求。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/prompt-zh.png"><img src="screenshots/prompt-zh.png" width="100%" alt="原始需求和补充了检查条件的改写建议"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <strong>采纳或恢复原文</strong><br><br>
      按 <code>Tab</code> 把建议放进输入框，确认后再发送。按 <code>Esc</code> 可忽略建议，刚采纳时也能恢复原文。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/prompt-applied-zh.png"><img src="screenshots/prompt-applied-zh.png" width="100%" alt="改写已应用到草稿，右上角可以恢复原文"></a>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>跨提供商模型预设</strong><br><br>
      把常用模型和推理强度排成一组。聚焦输入框，按 <code>Ctrl + ←</code> 或 <code>Ctrl + →</code> 切换档位。支持 Fast 的模型可以用 <code>Ctrl + ↑</code> 切换速度。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/model-presets-zh.png"><img src="screenshots/model-presets-zh.png" width="100%" alt="同一组中的两个 Codex 档位和一个 Claude 档位"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <strong>切换下一条消息的模型</strong><br><br>
      切到 Claude 后，草稿和光标仍在原处。发送时才会切换提供商，部分对话历史可能无法交接。
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/model-switch-zh.png"><img src="screenshots/model-switch-zh.png" width="100%" alt="下条消息将使用 Claude，输入框中仍保留回归测试的要求"></a>
    </td>
  </tr>
</table>

### 3. 额度、用量与耗时

<img src="screenshots/new.png" width="33" height="16" alt="NEW"> **额度与剩余时长**　输入框外圈的彩色线段表示剩余额度。把鼠标移到边线上，可以查看各项余量和重置时间。

<table>
  <tr>
    <td width="33%" valign="middle">
      <strong>套餐额度</strong><br><br>图中 5 小时额度还剩 68%，绿色线段覆盖输入框周长的 68%。
    </td>
    <td width="67%" align="center" valign="middle">
      <a href="screenshots/quota-zh.png"><img src="screenshots/quota-zh.png" width="100%" alt="悬停输入框边线，显示 5 小时额度和周额度"></a>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="middle">
      <strong>Codex 积分</strong><br><br>套餐用完后，若有积分接续，外圈变成紫色。按最近 24 小时的消耗估算，图中积分还可用约 10.1 小时。
    </td>
    <td width="67%" align="center" valign="middle">
      <a href="screenshots/credits-zh.png"><img src="screenshots/credits-zh.png" width="100%" alt="紫色输入框显示积分余额、平均消耗和预计可用时长"></a>
    </td>
  </tr>
</table>

<img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> **用量与费用**　输入框左下角有两个入口。费用按主 Agent 用量估算，不含子代理等额外用量，实际收费以提供商账单为准。

<table>
  <tr>
    <td width="54%" valign="middle">
      <strong>上下文窗口</strong><br><br>点圆环，查看已用 Token、窗口上限和剩余比例。
    </td>
    <td width="46%" align="center" valign="middle">
      <a href="screenshots/context-zh.png"><img src="screenshots/context-zh.png" width="256" alt="上下文已用 30.3%，剩余 69.7%"></a>
    </td>
  </tr>
  <tr>
    <td width="54%" valign="middle">
      <strong>会话统计</strong><br><br>点绿色速度表，查看累计用量、参考费用和缓存命中率。图中蓝线表示生成速度，绿线表示缓存命中率。
    </td>
    <td width="46%" align="center" valign="middle">
      <a href="screenshots/speed-zh.png"><img src="screenshots/speed-zh.png" width="288" alt="十轮对话的用量、速度和缓存命中率"></a>
    </td>
  </tr>
</table>

<img src="screenshots/new.png" width="33" height="16" alt="NEW"> **一分钟预测**　从第一轮起，L4 Code 就能用本地的梯度提升回归树（GBRT）和岭回归（Ridge Regression）预测任务能否在发送后 1 分钟内完成。有把握时，输入框上方会显示「预计 1 分钟内完成」。

<a href="screenshots/minute-zh.png"><img src="screenshots/minute-zh.png" width="722" alt="输入框上方显示「预计 1 分钟内完成」"></a>

**耗时分析**　完成后点回复下方的时钟，查看模型、工具和等待各占了多久。图中这一轮共 14 秒，生成用了 10 秒，等待用了 4 秒。

<a href="screenshots/timing-zh.png"><img src="screenshots/timing-zh.png" width="722" alt="单轮耗时和输入输出明细"></a>

### 4. 更多功能

- <img src="screenshots/new.png" width="33" height="16" alt="NEW"> **自动归档**　已搞定的会话按设定天数归档。重新激活会取消倒计时，归档后也能恢复。
- <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> **本地 HTML 预览**　单击链接在应用内预览，按住 `Ctrl` 点击用系统浏览器打开，右键可选择在编辑器中打开。
- <img src="screenshots/new.png" width="33" height="16" alt="NEW"> **出口 IP 评分**　在侧栏手动查询或开启定时检测。Codex 和 Claude Code 探测官方域名，Gemini 参考 ChatGPT 和 Claude 的出口。同时查询四家评分站，显示有效得分的平均值和各站明细。
- <img src="screenshots/new.png" width="33" height="16" alt="NEW"> **休息提醒**　连续使用电脑 45 分钟后，桌面端会发一条静音通知。离开满 5 分钟，回来后重新计时。

常用选项集中在「设置 → L4 Code 增强」。侧栏左下角默认提醒 L4 Code 新版本，也可在「设置 → 关于」手动检查；正式版校验离线 Ed25519 签名清单与安装包摘要后即可一键更新重启。

> **模型请求**　AI 会话主题和自动更新标题默认开启，可能额外消耗额度，可在「设置 → 会话」关闭。提示词增强默认手动触发，开启自动模式后，停笔就可能发送尚未提交的草稿正文。[了解数据使用方式](PRIVACY.md)

## 三、让 Agent 帮你安装

把下面任一段提示词复制给能操作你电脑的 Agent。它会按[安装指南](INSTALL.md)选择安装包并验证启动。系统可能需要你亲自确认首次打开。

**1. 中文**

```text
请按 https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md 在这台电脑上安装 L4 Code 最新正式版。
从 linping404/l4code 的 GitHub Releases 选择适合本机的安装包，校验 SHA-256 后再安装。
保留已有会话和设置，不要强制退出或绕过系统安全提示。需要我授权时请暂停并说明。
完成后请启动应用，告诉我版本、安装位置和验证结果。
```

**2. English**

```text
Follow https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md to install the latest stable L4 Code release on this computer.
Choose the matching package from linping404/l4code on GitHub Releases and verify its SHA-256 before installing.
Keep existing threads and settings. Never force-quit the app or bypass security prompts. Pause if you need my approval.
Launch the app and report the version, installation path and verification result.
```

## 四、下载 L4 Code 0.2.3

| 平台 | 下载与校验 | 安装方式 |
| --- | --- | --- |
| Windows x64 | [zip](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-windows-x64.zip) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-windows-x64.zip.sha256) | 完整解压到固定独立目录（如 `%LOCALAPPDATA%\Programs\L4 Code\`），启动 `L4 Code.exe` |
| macOS · Apple Silicon | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-macos-arm64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-macos-arm64.dmg.sha256) | 打开磁盘映像，拖入「应用程序」 |
| macOS · Intel | [dmg](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-macos-x64.dmg) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-macos-x64.dmg.sha256) | 选择 x64 版本，拖入「应用程序」 |
| Linux x64 · AppImage | [AppImage](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-linux-x64.AppImage) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-linux-x64.AppImage.sha256) | 添加执行权限后运行，后续可原地一键升级 |
| Linux x64 · DEB | [deb](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-linux-x64.deb) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.3/L4-Code-0.2.3-linux-x64.deb.sha256) | 在 Ubuntu 24.04 上用系统安装器打开 |
