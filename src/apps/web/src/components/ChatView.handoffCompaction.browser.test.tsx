import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  ORCHESTRATION_V2_WS_METHODS,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ThreadId,
  WS_METHODS,
  type OrchestrationV2ProviderThread,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import {
  formatComposerContextReference,
  threadContextRecord,
} from "@t3tools/shared/composerContextReferences";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import {
  DraftId,
  clearComposerDraftsEnvironment,
  readComposerDraftPrompt,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import {
  CLAUDE_PROVIDER,
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { serviceTierDescriptor } from "../../test/modelPresetFixture";
import { act, render } from "../../test/render";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const CLAUDE = ProviderInstanceId.make("claudeAgent");
const CLAUDE_DRIVER = ProviderDriverKind.make("claudeAgent");

/** A Claude thread whose 250k-token context went cold long ago, with its native thread kept for handoff. */
function coldClaudeThread(threadId = "thread-claude") {
  const thread = threadWithHistory(threadId, 3, {
    instanceId: CLAUDE,
    model: "claude-opus-4-6",
  });
  const at = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
  const providerThread: OrchestrationV2ProviderThread = {
    id: ProviderThreadId.make("provider-thread-claude"),
    driver: CLAUDE_DRIVER,
    providerInstanceId: CLAUDE,
    providerSessionId: null,
    appThreadId: thread.id,
    ownerNodeId: null,
    nativeThreadRef: { driver: CLAUDE_DRIVER, nativeId: "native-claude", strength: "strong" },
    nativeConversationHeadRef: null,
    status: "idle",
    firstRunOrdinal: 1,
    lastRunOrdinal: 3,
    handoffIds: [],
    forkedFrom: null,
    pendingBackgroundTasks: [],
    contextUsage: { usedTokens: 250_000, maxTokens: 1_000_000 },
    nativeMetadata: null,
    goal: null,
    createdAt: at,
    updatedAt: at,
  };
  return { ...thread, providerThreads: [providerThread] };
}

it("navigates across conversation topics and prepares an unsent, scoped handoff", async () => {
  await import("~/index.css");
  const history = threadWithHistory("handoff-context", 12);
  using _drafts = {
    [Symbol.dispose]() {
      clearComposerDraftsEnvironment(ENVIRONMENT_ID);
    },
  };
  const prompts = [
    "检查演示文稿导出速度",
    "导出速度有没有改善",
    "继续",
    "另外，调整封面字体",
    "封面字体请加粗",
    "继续调整封面字体",
    "继续",
    "再检查导出速度",
    "导出速度还能提升吗",
    "另外，修复标题日期",
    "可以",
    "另外，优化图片压缩",
  ];
  const thread = {
    ...history,
    title: "演示文稿导出优化",
    items: history.items.map((item, i) =>
      item.type === "user_message"
        ? { ...item, text: prompts[i / 2]! }
        : item.type === "assistant_message"
          ? { ...item, text: "第 " + (i + 1) / 2 + " 轮的结论。\n\n" + item.text }
          : item,
    ),
  };
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    threadTopics: true,
  });
  using _projectFile = answerRpc(WS_METHODS.projectsReadFile, () =>
    Effect.succeed({
      relativePath: "t3.json",
      contents: "",
      byteLength: 0,
      truncated: false,
      exists: false,
    }),
  );
  const ids = (...numbers: number[]) => numbers.map((n) => thread.runs[n - 1]!.id);
  const topics = [
    { title: "演示文稿导出性能", runIds: ids(1, 2, 3, 8, 9) },
    { title: "调整封面字体", runIds: ids(4, 5, 6, 7) },
    { title: "标题日期格式", runIds: ids(10, 11) },
  ];
  const complete = Promise.withResolvers<void>();
  using _topics = answerRpc(ORCHESTRATION_V2_WS_METHODS.subscribeThreadTopics, () =>
    Stream.concat(
      Stream.make({
        busy: false,
        failed: true,
        failureReason: "usageLimit",
        directory: { model: "fixture", failedRunId: thread.runs[11]!.id, topics },
      }),
      Stream.fromEffect(
        Effect.promise(async () => {
          await complete.promise;
          return {
            busy: false,
            failed: false,
            directory: {
              model: "fixture",
              failedRunId: null,
              topics: [...topics, { title: "图片压缩方案", runIds: ids(12) }],
            },
          };
        }),
      ),
    ).pipe(Stream.concat(Stream.never)),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1680, 960);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const ref = scopeThreadRef(ENVIRONMENT_ID, thread.id);
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("my saved text");
  act(() => useRightPanelStore.getState().setThreadPanelOpen(ref, "inline", true));
  await expect.element(page.getByText("另外，优化图片压缩")).toBeVisible();
  act(() => useRightPanelStore.getState().setThreadPanelOpen(ref, "popover", true));
  await expect
    .element(page.getByRole("button", { name: "Conversation topics" }), { timeout: 3500 })
    .toBeVisible();
  const list = page.getByRole("region", { name: "Conversation topics" });
  const first = list.getByRole("button", { name: /演示文稿导出性能/ });
  await expect.element(first).toBeVisible();
  await expect
    .element(list.getByRole("alert"))
    .toHaveTextContent("The selected model has reached its usage limit.");
  await expect.element(list.getByText(/优化图片压缩/)).not.toBeInTheDocument();
  const suggestion = list.getByRole("button", { name: "Start a new thread with context?" });
  await expect.element(suggestion).not.toBeInTheDocument();
  complete.resolve();
  await expect.element(suggestion).toBeVisible();
  await expect.element(list.getByRole("alert")).not.toBeInTheDocument();
  const lastTopic = list.getByRole("button", { name: /图片压缩方案/ });
  await expect.element(lastTopic).toHaveAttribute("aria-current", "location");
  const laterSegment = list.getByRole("button", { name: "Turns 8–9" });
  await userEvent.click(laterSegment);
  await expect.element(laterSegment).toHaveAttribute("aria-current", "location");
  await userEvent.click(first);
  await expect
    .element(list.getByRole("button", { name: "Turns 1–3" }))
    .toHaveAttribute("aria-current", "location");
  await expect.element(first).toHaveAttribute("aria-current", "location");
  await expect.element(suggestion).not.toBeInTheDocument();
  await expect.element(list.getByRole("button", { name: "Latest" })).not.toBeInTheDocument();
  await userEvent.click(lastTopic);
  await expect.element(suggestion).toBeVisible();
  await userEvent.click(list.getByRole("button", { name: "Dismiss topic suggestion" }));
  await expect.element(suggestion).not.toBeInTheDocument();
  await expect.element(list.getByText("Topic changed.")).not.toBeInTheDocument();

  const launch = vi.fn((_input: unknown) => Effect.never);
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, launch);
  await userEvent.hover(list.getByRole("button", { name: /调整封面字体/ }));
  await userEvent.click(
    list.getByRole("button", { name: "Continue discussing this topic in a new thread" }).nth(1),
  );
  const reference = threadContextRecord(ref, thread.title);
  const prompt = `Continue the discussion from turns 4–7 in ${formatComposerContextReference(reference)}.`;
  await vi.waitFor(() => expect(editor.element().textContent).toContain(thread.title));
  await vi.waitFor(() => expect(document.activeElement).toBe(editor.element()));
  expect(launch).not.toHaveBeenCalled();
  expect(readComposerDraftPrompt(ref)).toBe("my saved text");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(launch).toHaveBeenCalledTimes(1));
  expect(launch.mock.calls[0]?.[0]).toMatchObject({
    initialMessage: { text: prompt, context: { version: 1, records: [reference] } },
  });
});

it("sends a Codex follow-up on a cold Claude thread without compacting first", async () => {
  const thread = coldClaudeThread();
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    providers: [CLAUDE_PROVIDER, CODEX_PROVIDER],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Answer 2 for ${thread.id}.`)).toBeVisible();
  const compactAndSend = page.getByRole("button", { name: "Compact and send" });
  await expect.element(compactAndSend).toBeVisible();

  await page.getByRole("button", { name: "Claude Opus 4.6", exact: true }).click();
  // The picker lists only the active provider's models until you search.
  await userEvent.type(page.getByPlaceholder("Search models..."), "GPT-5.4");
  await page.getByRole("option", { name: "GPT-5.4", exact: false }).click();
  await expect.element(page.getByRole("button", { name: "GPT-5.4", exact: true })).toBeVisible();
  await expect.element(compactAndSend).not.toBeInTheDocument();
  // Picking a model leaves the composer's settings menu open.
  await userEvent.keyboard("{Escape}");

  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.type(editor, "keep going");
  await userEvent.keyboard("{Enter}");

  const messages = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "message.dispatch"
        ? [{ text: command.text, instanceId: command.modelSelection?.instanceId }]
        : [],
    );
  const sent = { text: "keep going", instanceId: CODEX_PROVIDER.instanceId };
  await vi.waitFor(() => expect(messages()).toContainEqual(sent));
  expect(messages()).toEqual([sent]);
});

it("预热只提交项目和模型，继续编辑只在停笔后提交最新草稿", async () => {
  await import("~/index.css");
  const thread = threadWithHistory("draft-prewarm", 2);
  const model = { instanceId: CODEX_PROVIDER.instanceId, model: "gpt-5.4" };
  const prepare = vi.fn((_input: unknown) => Effect.void);
  const analyze = vi.fn((_input: unknown) =>
    Effect.succeed({ rewrite: "", suggestions: [], questions: [] }),
  );
  using _prewarm = answerRpc(ORCHESTRATION_V2_WS_METHODS.prewarmDraft, prepare);
  using _clarify = answerRpc(ORCHESTRATION_V2_WS_METHODS.clarifyDraft, analyze);
  using _env = installFakeEnvironment([thread], { promptEnhancement: true, draftPrewarm: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const key = "t3code:prompt-enhancement:v3:" + ENVIRONMENT_ID;
  using _cleanup = {
    [Symbol.dispose]() {
      localStorage.removeItem(key);
      clearComposerDraftsEnvironment(ENVIRONMENT_ID);
    },
  };
  localStorage.setItem(
    key,
    JSON.stringify({ mode: "auto", model, delay: 1600, preferences: "保持简洁" }),
  );
  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/" + ENVIRONMENT_ID + "/" + thread.id] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  await editor.click();
  await cdp().send("Input.insertText", { text: "收到" });
  const button = page.getByRole("button", { name: "Enhance prompt" });
  await expect
    .element(button)
    .toHaveAttribute(
      "aria-description",
      "Short acknowledgments are skipped. Click to check manually.",
    );
  expect(prepare).not.toHaveBeenCalled();
  expect(analyze).not.toHaveBeenCalled();
  await cdp().send("Input.insertText", { text: "请帮我精简" });
  await expect.poll(() => prepare.mock.calls.length).toBe(1);
  expect(prepare.mock.calls[0]?.[0]).toEqual({ projectId: PROJECT_ID, modelSelection: model });
  expect(analyze).not.toHaveBeenCalled();
  await cdp().send("Input.insertText", { text: "周末活动通知" });
  await expect.element(button).toHaveTextContent("No suggestions");
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(analyze).toHaveBeenCalledTimes(1);
  expect(analyze.mock.calls[0]?.[0]).toMatchObject({
    draft: "收到请帮我精简周末活动通知",
    enhancement: { preferences: "保持简洁" },
  });
});

it("keeps model changes in the draft, lets clarification be undone and sends only the chosen configuration", async () => {
  await import("~/index.css");
  await page.viewport(1680, 960);
  const thread = coldClaudeThread("preset-assistance");
  const rewrite = "请精简内容，保留现有功能。";
  using _analysis = answerRpc(ORCHESTRATION_V2_WS_METHODS.clarifyDraft, () =>
    Effect.succeed({ rewrite, suggestions: [], questions: [] }),
  );
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    promptEnhancement: true,
    providers: [
      {
        ...CODEX_PROVIDER,
        models: CODEX_PROVIDER.models.map((model) => ({
          ...model,
          capabilities: { optionDescriptors: [serviceTierDescriptor] },
        })),
      },
      CLAUDE_PROVIDER,
    ],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const initial = {
    id: "first",
    enabled: true,
    instanceId: CLAUDE_PROVIDER.instanceId,
    model: "claude-opus-4-6",
    effort: null,
  };
  const presets = [
    initial,
    { ...initial, id: "second", instanceId: CODEX_PROVIDER.instanceId, model: "gpt-5.4" },
    { ...initial, id: "third", instanceId: CODEX_PROVIDER.instanceId, model: "gpt-5.5" },
  ];
  const key = "t3code:model-presets:v1:" + ENVIRONMENT_ID;
  const enhancementKey = "t3code:prompt-enhancement:v3:" + ENVIRONMENT_ID;
  using _cleanup = {
    [Symbol.dispose]() {
      localStorage.removeItem(key);
      localStorage.removeItem(enhancementKey);
    },
  };
  localStorage.setItem(
    enhancementKey,
    JSON.stringify({
      mode: "manual",
      delay: 1500,
      preferences: "",
      model: { instanceId: CODEX_PROVIDER.instanceId, model: "gpt-5.4" },
    }),
  );
  localStorage.setItem(
    key,
    JSON.stringify({
      shortcut: "ctrl",
      activeGroupId: "work",
      groups: [{ id: "work", name: "Work", presets }],
    }),
  );
  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/" + ENVIRONMENT_ID + "/" + thread.id] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText(`Answer 2 for ${thread.id}.`)).toBeVisible();
  const editor = page.getByTestId("composer-editor");
  await expect
    .element(page.getByRole("button", { name: "Claude Opus 4.6", exact: true }))
    .toBeVisible();
  await editor.click();
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  await expect.element(page.getByRole("button", { name: /GPT-5\.4/ })).toBeVisible();
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  await expect.element(page.getByText(/Some history may not transfer/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: /GPT-5\.5/ })).toBeVisible();
  const ref = scopeThreadRef(ENVIRONMENT_ID, thread.id);
  const tier = () => {
    const draft = useComposerDraftStore.getState().getComposerDraft(ref);
    return draft?.activeProvider
      ? draft.modelSelectionByProvider[draft.activeProvider]?.options?.find(
          (option) => option.id === "serviceTier",
        )?.value
      : undefined;
  };
  await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
  expect(tier()).toBe("priority");
  const dispatches = () =>
    dispatchedCommands().filter(
      (command) =>
        command.type === "message.dispatch" || command.type === "thread.model-selection.set",
    );
  expect(dispatches()).toHaveLength(0);
  const original = "帮我精简一下";
  await cdp().send("Input.insertText", { text: original });
  await expect.element(editor).toHaveFocus();
  const enhance = page.getByRole("button", { name: "Enhance prompt", exact: true });
  const apply = page.getByRole("button", { name: "Apply to draft" });
  await enhance.click();
  await expect.element(apply).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(apply).not.toBeInTheDocument();
  await expect.element(editor).toHaveTextContent(original);
  await expect.element(editor).toHaveFocus();
  expect(dispatches()).toHaveLength(0);
  await enhance.click();
  await expect.element(apply).toBeVisible();
  await expect.element(editor).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(editor).toHaveTextContent(rewrite);
  await expect.element(editor).toHaveFocus();
  expect(dispatches()).toHaveLength(0);
  const restore = page.getByRole("button", { name: "Restore original" });
  await expect.element(restore).toHaveAttribute("aria-keyshortcuts", "Escape");
  await userEvent.keyboard("{Escape}");
  await expect.element(restore).not.toBeInTheDocument();
  await expect.element(editor).toHaveTextContent(original);
  await expect.element(editor).toHaveFocus();
  await editor.click();
  await userEvent.keyboard("{End}{Shift>}{ArrowLeft}{ArrowLeft}{/Shift}");
  expect(window.getSelection()?.toString()).toBe("一下");
  await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
  await expect.element(page.getByRole("button", { name: /GPT-5\.4/ })).toBeVisible();
  expect(window.getSelection()?.toString()).toBe("一下");
  await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
  expect(tier()).toBe("priority");
  expect(window.getSelection()?.toString()).toBe("一下");
  await expect.element(editor).toHaveTextContent(original);
  expect(dispatches()).toHaveLength(0);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(dispatches()).toEqual([
      expect.objectContaining({
        type: "message.dispatch",
        text: original,
        modelSelection: expect.objectContaining({
          instanceId: CODEX_PROVIDER.instanceId,
          model: "gpt-5.4",
          options: expect.arrayContaining([{ id: "serviceTier", value: "priority" }]),
        }),
      }),
    ]),
  );
});

it("keeps preset shortcuts working after manually switching Fast to Standard", async () => {
  const insertText = (text: string) => cdp().send("Input.insertText", { text });
  const key = `t3code:model-presets:v1:${ENVIRONMENT_ID}`;
  const initialDrafts = useComposerDraftStore.getState();
  using _cleanup = {
    [Symbol.dispose]() {
      localStorage.removeItem(key);
      useComposerDraftStore.setState(initialDrafts, true);
    },
  };
  const instanceId = ProviderInstanceId.make(CODEX_PROVIDER.instanceId);
  const model = "gpt-5.4";
  const levels = ["low", "high"];
  const presets = levels.map((id) => ({
    id,
    enabled: true,
    instanceId,
    model,
    effort: { id: "reasoningEffort", value: id },
  }));
  localStorage.setItem(
    key,
    JSON.stringify({
      shortcut: "ctrl",
      activeGroupId: "group",
      groups: [{ id: "group", name: "", presets }],
    }),
  );
  using _environment = installFakeEnvironment([], {
    providers: [
      {
        ...CODEX_PROVIDER,
        models: [
          {
            slug: model,
            name: "GPT-5.4",
            isCustom: false,
            capabilities: {
              optionDescriptors: [
                {
                  id: "reasoningEffort",
                  label: "Reasoning",
                  type: "select",
                  currentValue: "low",
                  options: levels.map((id) => ({ id, label: id, isDefault: id === "low" })),
                },
                serviceTierDescriptor,
              ],
            },
          },
        ],
      },
    ],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-speed");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-speed"),
    });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  const trigger = page.getByRole("button", { name: /GPT-5\.4/i }).first();
  await expect.element(trigger).toBeEnabled();
  await editor.click();
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  const options = () =>
    useComposerDraftStore.getState().getComposerDraft(draftId)?.modelSelectionByProvider[instanceId]
      ?.options;
  expect(options()).toContainEqual(presets[1]!.effort);
  await trigger.click();
  await page.getByRole("radio", { name: "Fast", exact: true }).click();
  await page.getByRole("radio", { name: "Standard", exact: true }).click();
  await trigger.click();
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
  expect(options()).toContainEqual(presets[0]!.effort);
  const tier = () => options()?.find(({ id }) => id === "serviceTier")?.value;
  expect(tier()).toBe("default");
  await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
  expect(tier()).toBe("priority");
  await editor.click();
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  expect(options()).toContainEqual(presets[1]!.effort);
  expect(tier()).toBe("priority");
  await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
  expect(tier()).toBe("default");
  await trigger.click();
  await page.getByRole("radio", { name: "Fast", exact: true }).click();
  await page.getByRole("radio", { name: "Standard", exact: true }).click();
  await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
  expect(options()).toContainEqual(presets[0]!.effort);
  expect(tier()).toBe("default");
  await expect.element(editor).toHaveFocus();
  await insertText("keep this draft");
  await expect.element(editor).toHaveTextContent("keep this draft");
  await userEvent.keyboard("{Home}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
  expect(window.getSelection()?.focusOffset).toBe(4);
  await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
  expect(tier()).toBe("priority");
  expect(window.getSelection()?.focusOffset).toBe(4);
  await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
  expect(options()).toContainEqual(presets[1]!.effort);
  expect(window.getSelection()?.focusOffset).toBe(4);
  await insertText(" editing");
  await expect.element(editor).toHaveTextContent("keep editing this draft");
  await userEvent.keyboard(
    "{ArrowRight}{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}",
  );
  expect(window.getSelection()?.toString()).toBe("this");
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  expect(options()).toContainEqual(presets[0]!.effort);
  expect(window.getSelection()?.toString()).toBe("this");
  await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
  expect(tier()).toBe("default");
  expect(window.getSelection()?.toString()).toBe("this");
  await insertText("my");
  await expect.element(editor).toHaveTextContent("keep editing my draft");
});
