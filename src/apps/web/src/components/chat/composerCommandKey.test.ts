import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { describe, expect, it, vi } from "vite-plus/test";

import { DraftId } from "../../composerDraftStore";
import { composerCommandKeyHandler } from "./composerCommandKey";

function setup(prompt: string, composerRichTextEnabled: boolean) {
  const applyPromptReplacement = vi.fn(() => true);
  const submitComposer = vi.fn();
  const input: Parameters<typeof composerCommandKeyHandler>[0] = {
    keybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      previewOpen: false,
      isWeb: true,
      isDesktop: false,
    }),
    sendShortcut: "enter",
    composerRichTextEnabled,
    routeKind: "draft",
    phase: "ready",
    canSteer: true,
    followUpBehavior: "queue",
    isSoftwareKeyboardOpen: false,
    hasSoftwareKeyboard: false,
    isLiteralPendingAnswer: false,
    readPromptHistory: () => ({ entries: [], earlier: null }),
    canRecallPromptHistory: () => false,
    pendingPromptHistoryRef: { current: null },
    promptHistoryPositionRef: { current: null },
    composerDraftTarget: DraftId.make("draft"),
    promptRef: { current: prompt },
    composerEditorRef: {
      current: {
        focus: vi.fn(),
        focusAt: vi.fn(),
        focusAtEnd: vi.fn(),
        pasteAtCodeBlockEnd: () => false,
        readSelectionRange: () => ({ start: prompt.length, end: prompt.length }),
        captureAttachmentInsertion: () => undefined,
        waitForComposition: () => undefined,
        requestSelectionRange: vi.fn(),
        requestCitationComment: vi.fn(),
        readSnapshot: () => ({
          value: prompt,
          cursor: prompt.length,
          expandedCursor: prompt.length,
          contextIds: [],
        }),
        isCaretOnVisualEdge: () => false,
      },
    },
    composerMenuItemsRef: { current: [] },
    activeComposerMenuItemRef: { current: null },
    setComposerDraftPrompt: vi.fn(),
    setComposerDraftThreadContexts: vi.fn(),
    setComposerDraftEnvironmentContexts: vi.fn(),
    setComposerCursor: vi.fn(),
    setComposerTrigger: vi.fn(),
    setComposerHighlightedItemId: vi.fn(),
    dismissComposerTrigger: vi.fn(),
    nudgeComposerMenuHighlight: vi.fn(),
    onSelectComposerItem: vi.fn(),
    resolveActiveComposerTrigger: () => ({ trigger: null }),
    readComposerSnapshot: () => ({ value: prompt }),
    applyPromptReplacement,
    submitComposer,
    promptSuggestion: null,
    dismissPromptSuggestion: vi.fn(),
    enhancement: null,
  };
  return {
    input,
    onKey: composerCommandKeyHandler(input),
    applyPromptReplacement,
    submitComposer,
  };
}

function keyEvent(key: string, shiftKey: boolean) {
  return { key, shiftKey, ctrlKey: false, metaKey: false, altKey: false } as KeyboardEvent;
}

describe.each([false, true])("prompt suggestion keys (rich text: %s)", (richText) => {
  it.each(["Tab", "ArrowRight"])("accepts the suggestion with plain %s", (key) => {
    const { input, applyPromptReplacement, submitComposer } = setup("", richText);
    const onKey = composerCommandKeyHandler({ ...input, promptSuggestion: "Run the checks" });

    expect(onKey(key, keyEvent(key, false))).toBe(true);
    expect(applyPromptReplacement).toHaveBeenCalledWith(0, 0, "Run the checks");
    expect(submitComposer).not.toHaveBeenCalled();
  });

  it("leaves right arrow navigation and composition to the editor", () => {
    const { input, applyPromptReplacement } = setup("", richText);
    const onKey = composerCommandKeyHandler({ ...input, promptSuggestion: "Run the checks" });
    for (const modifier of ["shiftKey", "ctrlKey", "altKey", "metaKey", "isComposing"]) {
      expect(onKey("ArrowRight", { ...keyEvent("ArrowRight", false), [modifier]: true })).toBe(
        false,
      );
    }
    expect(onKey("ArrowRight", { ...keyEvent("ArrowRight", false), keyCode: 229 })).toBe(false);
    expect(input.onSelectComposerItem).not.toHaveBeenCalled();
    expect(applyPromptReplacement).not.toHaveBeenCalled();

    for (const overrides of [
      { promptSuggestion: null },
      { promptRef: { current: "my draft" } },
      {
        resolveActiveComposerTrigger: () => ({
          trigger: { kind: "slash-command" as const, query: "", rangeStart: 0, rangeEnd: 1 },
        }),
      },
    ]) {
      const guarded = composerCommandKeyHandler({
        ...input,
        promptSuggestion: "Run the checks",
        ...overrides,
      });
      expect(guarded("ArrowRight", keyEvent("ArrowRight", false))).toBe(false);
    }
    expect(applyPromptReplacement).not.toHaveBeenCalled();
  });
});

describe("提示词增强与列表缩进", () => {
  it("有可用建议时 Tab 先采纳，否则正常缩进", () => {
    const { input, applyPromptReplacement, submitComposer } = setup("- 第一项\n- 第二项", true);
    const apply = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const onKey = composerCommandKeyHandler({ ...input, enhancement: { apply, dismiss: vi.fn() } });
    expect(onKey("Tab", keyEvent("Tab", false))).toBe(true);
    expect(apply).toHaveBeenCalledOnce();
    expect(applyPromptReplacement).not.toHaveBeenCalled();
    expect(onKey("Tab", keyEvent("Tab", false))).toBe(true);
    expect(applyPromptReplacement).toHaveBeenCalledOnce();
    expect(submitComposer).not.toHaveBeenCalled();
  });

  it("组词、组合键、长按、已处理的按键和选区不采纳增强", () => {
    const { input } = setup("编辑草稿", true);
    const apply = vi.fn(() => true);
    const onKey = composerCommandKeyHandler({ ...input, enhancement: { apply, dismiss: vi.fn() } });
    for (const flag of [
      "isComposing",
      "shiftKey",
      "ctrlKey",
      "altKey",
      "metaKey",
      "repeat",
      "defaultPrevented",
    ]) {
      onKey("Tab", { ...keyEvent("Tab", false), [flag]: true });
    }
    onKey("Tab", { ...keyEvent("Tab", false), keyCode: 229 });
    vi.spyOn(input.composerEditorRef.current!, "readSelectionRange").mockReturnValue({
      start: 0,
      end: 2,
    });
    onKey("Tab", keyEvent("Tab", false));
    expect(apply).not.toHaveBeenCalled();
  });
});

describe.each([false, true])("composer list keys (rich text: %s)", (richText) => {
  it.each([{ prompt: "1. item", key: "Enter", shift: true }])(
    "edits lists only in rich text for $key on $prompt",
    ({ prompt, key, shift }) => {
      const { onKey, applyPromptReplacement, submitComposer } = setup(prompt, richText);
      onKey(key, keyEvent(key, shift));
      expect(applyPromptReplacement).toHaveBeenCalledTimes(richText ? 1 : 0);
      expect(submitComposer).not.toHaveBeenCalled();
    },
  );
});

it.each([
  ["README.md", true],
  ["README.md an", false],
])("Escape for an @%s search without results is taken: %s", (query, taken) => {
  const { input } = setup(`@${query}`, true);
  const onKey = composerCommandKeyHandler({
    ...input,
    resolveActiveComposerTrigger: () => ({
      trigger: { kind: "path", query, rangeStart: 0, rangeEnd: query.length + 1 },
    }),
  });
  expect(onKey("Escape", keyEvent("Escape", false))).toBe(taken);
});

describe("composer menu arrows", () => {
  function setupOpenMenu(overrides: Partial<Parameters<typeof composerCommandKeyHandler>[0]> = {}) {
    const { input, submitComposer } = setup("/\nSecond paragraph", true);
    const nudgeComposerMenuHighlight = vi.fn();
    const onKey = composerCommandKeyHandler({
      ...input,
      ...overrides,
      composerMenuItemsRef: {
        current: [
          {
            id: "model",
            type: "slash-command",
            command: "model",
            label: "/model",
            description: "",
          },
        ],
      },
      resolveActiveComposerTrigger: () => ({
        trigger: { kind: "slash-command", query: "", rangeStart: 0, rangeEnd: 1 },
      }),
      nudgeComposerMenuHighlight,
    });
    return {
      onKey,
      nudgeComposerMenuHighlight,
      onSelectComposerItem: input.onSelectComposerItem,
      submitComposer,
    };
  }

  it("补全菜单优先处理 Tab 和 Esc", () => {
    const enhancement = { apply: vi.fn(() => true), dismiss: vi.fn(() => true) };
    const { onKey, onSelectComposerItem } = setupOpenMenu({ enhancement });
    expect(onKey("Tab", keyEvent("Tab", false))).toBe(true);
    expect(onSelectComposerItem).toHaveBeenCalledOnce();
    expect(onKey("Escape", keyEvent("Escape", false))).toBe(true);
    expect(enhancement.apply).not.toHaveBeenCalled();
    expect(enhancement.dismiss).not.toHaveBeenCalled();
  });
  it.each(["ctrlKey", "metaKey", "altKey"] as const)(
    "leaves %s Tab shortcuts out of menu selection and list indentation",
    (modifier) => {
      const { onKey, onSelectComposerItem } = setupOpenMenu();
      for (const shift of [false, true]) {
        const event = { ...keyEvent("Tab", shift), [modifier]: true };
        expect(onKey("Tab", event)).toBe(false);
        const list = setup("  - item", true);
        expect(list.onKey("Tab", event)).toBe(false);
        expect(list.applyPromptReplacement).not.toHaveBeenCalled();
      }
      expect(onSelectComposerItem).not.toHaveBeenCalled();
      expect(onKey("Tab", keyEvent("Tab", false))).toBe(true);
      expect(onSelectComposerItem).toHaveBeenCalledOnce();
    },
  );

  it("moves the highlight on a plain arrow", () => {
    const { onKey, nudgeComposerMenuHighlight } = setupOpenMenu();
    expect(onKey("ArrowDown", keyEvent("ArrowDown", false))).toBe(true);
    expect(nudgeComposerMenuHighlight).toHaveBeenCalledWith("ArrowDown");
  });

  it.each(["ctrlKey", "altKey", "metaKey"] as const)(
    "leaves a %s arrow to the editor",
    (modifier) => {
      const { onKey, nudgeComposerMenuHighlight } = setupOpenMenu();
      for (const key of ["ArrowDown", "ArrowUp"]) {
        expect(onKey(key, { ...keyEvent(key, false), [modifier]: true })).toBe(false);
      }
      expect(nudgeComposerMenuHighlight).not.toHaveBeenCalled();
    },
  );

  it.each(["ctrlKey", "metaKey"] as const)(
    "sends on a %s Enter instead of picking the item when sending needs the modifier",
    (modifier) => {
      const { onKey, onSelectComposerItem, submitComposer } = setupOpenMenu({
        sendShortcut: "mod-enter",
        routeKind: "server",
      });
      expect(onKey("Enter", { ...keyEvent("Enter", false), [modifier]: true })).toBe(true);
      expect(onSelectComposerItem).not.toHaveBeenCalled();
      expect(submitComposer).toHaveBeenCalledWith(undefined, "auto", "foreground");

      expect(onKey("Enter", keyEvent("Enter", false))).toBe(true);
      expect(onSelectComposerItem).toHaveBeenCalledTimes(1);
    },
  );
});
