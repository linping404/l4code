<p align="center"><img src="src/assets/diy/l4code.svg" width="82" height="82" alt="L4 Code"></p>

# L4 Code

**Let AI take on more work. Make your day a little easier.**

[简体中文](README.md) · [Features](#2-what-changes-in-l4-code) · [Download for Windows](https://github.com/linping404/l4code/releases/latest) · [Install with an agent](#3-install-with-an-agent) · [Privacy](PRIVACY.md) · [Issues](https://github.com/linping404/l4code/issues)

L4 Code is an open-source, cross-platform desktop app for managing AI coding sessions across projects. This unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) brings Codex, Claude Code and other coding agents together in one window.

[Download the Windows x64 ZIP](https://github.com/linping404/l4code/releases/latest) for v0.2.6. On macOS and Linux, [build from source](#macos-and-linux).

When several tasks are running in parallel, hover over another thread to preview it and reply without leaving your current conversation. Pin threads across projects, browse AI-generated topic summaries and keep project notes to pick up where you left off.

![Recent Threads, Pinned and Projects alongside a mobile layout review and its thread details](screenshots/workspace-en.png)

> [linping404](https://github.com/linping404) maintains L4 Code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## 1. Why L4 Code exists — human attention has become the bottleneck in the agent loop

Why is it so hard for one person to keep up with several agents working in parallel? Four concepts from cognitive psychology help explain where that effort goes and how to reduce it.

1. **Working memory.** Working memory lets us briefly hold and process information as we think. Its capacity is limited. In [*The Magical Number 4 in Short-Term Memory*](https://www.cambridge.org/core/journals/behavioral-and-brain-sciences/article/magical-number-4-in-shortterm-memory/44023F1147D4A1D44BDC0AD226838496), Cowan found evidence for a short-term memory capacity of three to five chunks of information under experimental conditions that limit strategies such as rehearsal.

2. **Switch cost.** Switching tasks takes extra time and effort as we adjust to a new set of goals and rules. In experiments reviewed by [Monsell (2003)](https://pubmed.ncbi.nlm.nih.gov/12639695/), people responded more slowly and usually made more errors immediately after switching tasks.

3. **Attention residue.** After a switch, some of our attention can linger on the previous task. [Leroy (2009)](https://www.sciencedirect.com/science/article/pii/S0749597809000399) found that an unfinished task can hold your attention and affect your performance on the next one.

4. **Cognitive offloading.** In their review, [Risko and Gilbert (2016)](https://pubmed.ncbi.nlm.nih.gov/27542527/) describe how people use tools or their surroundings to reduce mental effort. In experiments by [Gilbert (2015)](https://pubmed.ncbi.nlm.nih.gov/25404057/), participants who could set external reminders carried out planned actions more accurately than those who had to rely on memory alone.

As AI grows more capable, agents can take on more tasks at once. That leaves one person with more decisions to make and more results to review. Increasingly, the pace of work depends on how much time and attention that person can give it.

**L4 Code aims to reduce the effort of tracking progress and finding context across threads, leaving more attention for reviewing results and making decisions.**

## 2. What changes in L4 Code

<img src="screenshots/new.png" width="33" height="16" alt="NEW"> New features · <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> Enhanced features · Screenshots use sample projects, threads and usage data.

### 1. Projects and parallel threads

<table>
  <tr>
    <td width="53%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>Recent Threads</strong><br><br>Threads across projects are sorted by the time of the last user message. Active tasks, unread replies and requests for approval or input stay visible. After a user reads a thread and leaves it, the thread stays on the list for a configurable period, eight hours by default. Use <kbd>Ctrl+Tab</kbd> and <kbd>Ctrl+Shift+Tab</kbd> to cycle through Recent Threads only.<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>Cross-project pins</strong><br><br>Threads from different projects can be pinned together. Sending a message moves that thread to the top. Agent replies do not affect the order.<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>Number shortcuts</strong><br><br>Hold <code>Ctrl</code> to see shortcuts, then press <code>1</code> through <code>9</code>. A thread has the same shortcut in every section, such as <code>Ctrl + 2</code> for “A11y tests”.
    </td>
    <td width="47%" align="center" valign="middle">
      <a href="screenshots/thread-shortcuts-en.png"><img src="screenshots/thread-shortcuts-en.png" width="280" alt="A11y tests has the same Ctrl+2 shortcut in Recent Threads and Pinned"></a>
    </td>
  </tr>
  <tr>
    <td width="53%" valign="middle">
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>Project groups</strong><br><br>Each project shows up to six rows by default. Scroll within the group or expand it to see every thread.<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>Compact sidebar and project icons</strong><br><br>Compact mode reduces row spacing while preserving the font size. Projects without a custom icon are assigned an animal emoji.<br><br>
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>Automatic thread titles</strong><br><br>Titles start with the creation date and hour in Beijing time, as in <code>12/17-19-Mobile UI</code>. The default prompt asks for a topic of up to 12 characters. AI can revise it without changing the timestamp. Manually named threads keep their titles.
    </td>
    <td width="47%" align="center" valign="middle">
      <a href="screenshots/project-groups-en.png"><img src="screenshots/project-groups-en.png" width="280" alt="Compact project groups with distinct icons and dated thread titles"></a>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>Project notes</strong><br><br>
      Project notes store checklists and other reminders across all threads in a project. Notes stay on the local device and are never sent to a model.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/project-notes-en.png"><img src="screenshots/project-notes-en.png" width="100%" alt="Studio Atlas checklist with the small-screen review still to do"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>Hover preview and quick reply</strong><br><br>
      Hover over a thread in the sidebar to preview the latest completed reply and send a message from the popover. The current thread and its draft stay open.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/quick-reply-en.png"><img src="screenshots/quick-reply-en.png" width="100%" alt="Following up on keyboard navigation from the sidebar"></a>
    </td>
  </tr>
</table>

<img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> **Side chats** Select “Open side chat” in the thread details to discuss a related question in the right panel. The main draft stays intact. Select “Add to chat” to bring the discussion back into the main thread.

<a href="screenshots/side-chat-en.png"><img src="screenshots/side-chat-en.png" width="100%" alt="A regression test draft on the left and a side chat about keyboard focus on the right"></a>

<table>
  <tr>
    <td width="48%" valign="middle">
      <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> <strong>Task progress</strong><br><br>Follow the main thread and side chats in the sidebar. Expand Task progress for tool calls, elapsed time and individual steps.<br><br>Here, the agent is testing three screen widths. Two of four steps are complete, so the progress bar reads 50%.
    </td>
    <td width="52%" align="center" valign="middle">
      <a href="screenshots/task-progress-en.png"><img src="screenshots/task-progress-en.png" width="305" alt="Two steps done, responsive tests running and screenshots still pending"></a>
    </td>
  </tr>
  <tr>
    <td width="48%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>Commit reminders</strong><br><br>
      When edits span several topics or touch many files or lines, “Consider committing” appears beside Changes. Review the diff to decide how to split your commits.
    </td>
    <td width="52%" align="center" valign="middle">
      <a href="screenshots/commit-en.png"><img src="screenshots/commit-en.png" width="320" alt="Commit reminder beside the change counts"></a>
    </td>
  </tr>
</table>

### 2. AI assistance and model selection

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>AI conversation topics</strong><br><br>
      The topic index groups related turns even when they occur at different points in a conversation. “Filter panel and tags” covers turns 1–3 and 5. Select a range to jump to the original exchange.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/topics-en.png"><img src="screenshots/topics-en.png" width="292" alt="Color-coded topics with turn 4 selected and an arrow to start a new thread"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>Continue in a new thread</strong><br><br>
      Click the arrow beside a topic to start a new draft with a link to the original thread and the relevant turn numbers. The original thread and its draft remain unchanged.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/topic-continue-en.png"><img src="screenshots/topic-continue-en.png" width="100%" alt="A draft references turn 4 of Mobile UI and asks where focus goes after Esc"></a>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>Prompt enhancement</strong><br><br>
      Click the stars in the composer to refine a draft. The model can ask about missing details, such as which interactions to check and what to deliver.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/prompt-questions-en.png"><img src="screenshots/prompt-questions-en.png" width="100%" alt="The clarification card with tag wrapping and landscape buttons selected"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <strong>Review the suggested rewrite</strong><br><br>
      The model can also suggest a rewrite directly. The example specifies three screen widths, a check for overlapping controls and a screenshot at each width.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/prompt-en.png"><img src="screenshots/prompt-en.png" width="100%" alt="The original draft below a suggestion with specific screen widths"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <strong>Accept or undo</strong><br><br>
      Press <code>Tab</code> to apply the suggestion. You can edit the draft before sending. Press <code>Esc</code> to dismiss a suggestion or undo a change you just accepted.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/prompt-applied-en.png"><img src="screenshots/prompt-applied-en.png" width="100%" alt="The revised text is still a draft, with Restore original available"></a>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="38%" valign="middle">
      <img src="screenshots/new.png" width="33" height="16" alt="NEW"> <strong>Model presets across providers</strong><br><br>
      Group models and reasoning levels into presets. With the composer focused, use <code>Ctrl + ←</code> or <code>Ctrl + →</code> to cycle through them. On supported models, <code>Ctrl + ↑</code> toggles Fast mode.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/model-presets-en.png"><img src="screenshots/model-presets-en.png" width="100%" alt="Two Codex presets and a Claude preset in the same group"></a>
    </td>
  </tr>
  <tr>
    <td width="38%" valign="middle">
      <strong>Switch models for the next message</strong><br><br>
      Switching to Claude keeps your draft and cursor in place. The handoff happens when you send the message. Some conversation history may not transfer.
    </td>
    <td width="62%" align="center" valign="middle">
      <a href="screenshots/model-switch-en.png"><img src="screenshots/model-switch-en.png" width="100%" alt="The next message will use Claude and the regression test draft is intact"></a>
    </td>
  </tr>
</table>

### 3. Quota, usage and timing

<img src="screenshots/new.png" width="33" height="16" alt="NEW"> **Quota and time left** The colored outline around the composer shows your remaining quota. Hover over the border for balances and reset times.

<table>
  <tr>
    <td width="33%" valign="middle">
      <strong>Plan quota</strong><br><br>Here, 68% of the five-hour quota remains. The green line covers 68% of the border.
    </td>
    <td width="67%" align="center" valign="middle">
      <a href="screenshots/quota-en.png"><img src="screenshots/quota-en.png" width="100%" alt="Five-hour and weekly limits above the green composer outline"></a>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="middle">
      <strong>Codex credits</strong><br><br>When credits take over, the outline turns purple. At the spending rate over the past 24 hours, this balance should last about 10.1 hours.
    </td>
    <td width="67%" align="center" valign="middle">
      <a href="screenshots/credits-en.png"><img src="screenshots/credits-en.png" width="100%" alt="Credit balance, average spending and time left on the purple composer"></a>
    </td>
  </tr>
</table>

<img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> **Usage and costs** Use the two indicators at the bottom left of the composer. Cost estimates cover the main agent and exclude subagents. Check your provider’s bill for actual charges.

<table>
  <tr>
    <td width="54%" valign="middle">
      <strong>Context window</strong><br><br>Click the ring to see tokens used, window size and the percentage left.
    </td>
    <td width="46%" align="center" valign="middle">
      <a href="screenshots/context-en.png"><img src="screenshots/context-en.png" width="256" alt="30.3% of the context window used and 69.7% left"></a>
    </td>
  </tr>
  <tr>
    <td width="54%" valign="middle">
      <strong>Session statistics</strong><br><br>Click the speed indicator for token totals, estimated cost and cache hit rate. The blue line tracks generation speed and the green line tracks cache hits.
    </td>
    <td width="46%" align="center" valign="middle">
      <a href="screenshots/speed-en.png"><img src="screenshots/speed-en.png" width="288" alt="Usage, speed and cache hits over ten turns"></a>
    </td>
  </tr>
</table>

<img src="screenshots/new.png" width="33" height="16" alt="NEW"> **One-minute prediction** Starting with your first message, L4 Code uses gradient boosting regression trees (GBRT) and ridge regression on your device to predict whether a task will finish within a minute of sending. When confidence is high, “Expected to finish within 1 minute” appears above the composer.

<a href="screenshots/minute-en.png"><img src="screenshots/minute-en.png" width="722" alt="Expected to finish within 1 minute above the composer"></a>

**Timing breakdown** Click the clock under a reply for a breakdown. In this 14-second turn, the model spent 10 seconds writing and the other 4 seconds were wait time.

<a href="screenshots/timing-en.png"><img src="screenshots/timing-en.png" width="722" alt="Time and token breakdown for one turn"></a>

### 4. More features

- <img src="screenshots/new.png" width="33" height="16" alt="NEW"> **Automatic archiving** Settled threads move to the archive after a delay you choose. Reactivating a thread cancels the countdown. Archived threads can be restored.
- <img src="screenshots/plus-plus.png" width="27" height="16" alt="++"> **Local HTML previews** Click a local HTML link to preview it in the app, hold `Ctrl` while clicking to open it in your browser, or right-click to open it in your editor.
- <img src="screenshots/new.png" width="33" height="16" alt="NEW"> **IP reputation** Check manually from the sidebar or schedule periodic checks. Codex and Claude Code check their service domains. Gemini estimates use ChatGPT and Claude as references. Checks run in parallel across four services. The sidebar shows the mean of valid scores and a breakdown by service.
- <img src="screenshots/new.png" width="33" height="16" alt="NEW"> **Break reminders** Get a silent reminder after 45 minutes of computer use. Five minutes away resets the timer.

Star a thread in the sidebar or search results to add it to Favorites. Open archived threads in read-only mode to search and copy messages without restoring them.

Find these options in Settings → L4 Code enhancements. New L4 Code releases appear in the bottom-left sidebar by default and can also be checked in Settings → About; official builds verify an offline Ed25519-signed manifest and SHA-256 before updating in place.

> **Model requests** Topic organization and automatic titles are on by default. They can use additional quota. Turn either off in Settings → Threads. Prompt enhancement starts in manual mode. Automatic mode can send unsent draft text when you pause. [Read the privacy notice](PRIVACY.md)

## 3. Install with an agent

Copy either prompt into an agent that can run commands on your computer. It will follow the [installation guide](INSTALL.md#english) and check that the app opens. Your system may ask you to approve the first launch.

**1. English**

```text
Follow https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md to install the latest stable L4 Code release on this computer.
On Windows x64, download the ZIP from GitHub Releases. On macOS and Linux, build from source. Verify SHA-256 before installing.
Keep existing threads and settings. Never force-quit the app or bypass security prompts. Pause if you need my approval.
Launch the app and report the version, installation path and verification result.
```

**2. 中文**

```text
请按 https://raw.githubusercontent.com/linping404/l4code/main/INSTALL.md 在这台电脑上安装 L4 Code 最新正式版。
Windows x64 请从 GitHub Releases 下载 ZIP，macOS 和 Linux 请从源码构建。安装前校验 SHA-256。
保留已有会话和设置，不要强制退出或绕过系统安全提示。需要我授权时请暂停并说明。
完成后请启动应用，告诉我版本、安装位置和验证结果。
```

## 4. Download L4 Code 0.2.6

Before upgrading, finish active tasks, quit the app and back up `%LOCALAPPDATA%\L4 Code`. Allow time for the database upgrade on first launch. On Windows, closing the window keeps the app running in the system tray by default. Quit from the tray menu or disable this behavior in Settings → Labs.

| Platform | Download and verify | Installation |
| --- | --- | --- |
| Windows x64 | [zip](https://github.com/linping404/l4code/releases/download/v0.2.6/L4-Code-0.2.6-windows-x64.zip) · [SHA-256](https://github.com/linping404/l4code/releases/download/v0.2.6/L4-Code-0.2.6-windows-x64.zip.sha256) | Extract the archive into a dedicated folder (e.g. `%LOCALAPPDATA%\Programs\L4 Code\`) and run `L4 Code.exe` |

### macOS and Linux

**The v0.2.6 source build has not been tested on macOS or Linux.**

To build on the target host, install Git, PowerShell 7.2+, Node.js 26.14.0, pnpm 12.26.0, Rust with Cargo and native build tools. See the [desktop workflow](.github/workflows/desktop.yml) for Linux dependencies. Run the following in a fresh directory. [Build.ps1](Build.ps1) downloads the pinned upstream source, applies the L4 Code files and writes packages and SHA-256 files to `out/`.

```sh
git clone --branch v0.2.6 --depth 1 https://github.com/linping404/l4code.git
cd l4code
pwsh -File ./Build.ps1
```
