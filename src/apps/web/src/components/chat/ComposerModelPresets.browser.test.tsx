import "~/index.css";

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { createModelSelection } from "@t3tools/shared/model";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { modelPresetFixture } from "../../../test/modelPresetFixture";
import { render } from "../../../test/render";
import { useComposerDraftStore } from "../../composerDraftStore";
import { ModelPresetSettings } from "../settings/ModelPresetSettings";
import { useComposerModelPresets } from "./ComposerModelPresets";

const { first, second, model, entries, input, low, high, third } = modelPresetFixture;
const environmentId = EnvironmentId.make("test-presets");
const target = scopeThreadRef(environmentId, ThreadId.make("presets"));
const key = "t3code:model-presets:v1:" + environmentId;

function Harness({
  send,
  toggleFast = null,
}: {
  send: () => void;
  toggleFast?: (() => void) | null;
}) {
  const draft = useComposerDraftStore((store) => store.getComposerDraft(target));
  const selection =
    (draft?.activeProvider && draft.modelSelectionByProvider[draft.activeProvider]) ||
    createModelSelection(first, model);
  const controls = useComposerModelPresets({
    ...input,
    environmentId,
    target,
    selection,
    explicit: draft?.modelSelectionExplicit === true,
    canPick: true,
    canStep: true,
    pickerOpen: false,
    toggleFast,
    threadStarted: true,
    setPickerOpen: () => {},
  });
  return (
    <form
      onKeyDownCapture={controls.onKeyDownCapture}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {controls.notice}
      <input
        aria-label="Preset draft"
        data-testid="composer-editor"
        value={draft?.prompt ?? ""}
        onChange={(event) =>
          useComposerDraftStore.getState().setPrompt(target, event.currentTarget.value)
        }
      />
      {controls.menu}
    </form>
  );
}

it("toggles Fast once per press without presets and ignores composition and other modifiers", async () => {
  const toggleFast = vi.fn();
  const send = vi.fn();
  await using screen = await render(<Harness send={send} toggleFast={toggleFast} />);
  const editor = screen.getByRole("textbox", { name: "Preset draft" });
  await editor.click();
  await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
  expect(toggleFast).toHaveBeenCalledTimes(1);
  for (const flags of [
    { repeat: true },
    { isComposing: true },
    { shiftKey: true },
    { altKey: true },
  ]) {
    editor.element().dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowUp",
        ctrlKey: true,
        ...flags,
      }),
    );
  }
  expect(toggleFast).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});

it("cycles the real draft selection, warns on handoff and keeps non-empty input intact", async () => {
  localStorage.setItem(
    key,
    JSON.stringify({
      shortcut: "ctrl",
      activeGroupId: "group",
      groups: [{ id: "group", name: "", presets: [low, high, third] }],
    }),
  );
  const send = vi.fn();
  const current = () => useComposerDraftStore.getState().getComposerDraft(target);
  await using _screen = await render(<Harness send={send} />);
  const editor = page.getByRole("textbox", { name: "Preset draft" });
  await editor.click();
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  await expect.element(page.getByText(/Next message/)).toBeVisible();
  expect(current()?.modelSelectionByProvider[first]?.options).toEqual([high.effort]);
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  expect(current()?.activeProvider).toBe(second);
  await expect.element(page.getByText(/Some history may not transfer/)).toBeVisible();
  await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
  expect(current()?.activeProvider).toBe(first);
  expect(current()?.modelSelectionByProvider[first]?.options).toEqual([low.effort]);
  await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
  expect(current()?.activeProvider).toBe(second);
  await editor.fill("word movement");
  await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
  expect(current()?.activeProvider).toBe(first);
  expect(current()?.modelSelectionByProvider[first]?.options).toEqual([high.effort]);
  await expect.element(editor).toHaveFocus();
  await expect.element(editor).toHaveProperty("selectionStart", "word movement".length);
  await expect.element(editor).toHaveValue("word movement");
  expect(send).not.toHaveBeenCalled();
  localStorage.removeItem(key);
});

it("edits, reorders, disables and groups presets through the provider settings", async () => {
  const id = EnvironmentId.make("test-preset-settings");
  const storageKey = "t3code:model-presets:v1:" + id;
  const read = () => JSON.parse(localStorage.getItem(storageKey) ?? "{}");
  await using _screen = await render(
    <ModelPresetSettings
      environmentId={id}
      settings={{
        ...DEFAULT_UNIFIED_SETTINGS,
        providerInstances: Object.fromEntries(
          entries.map((entry) => [entry.instanceId, { driver: entry.driverKind, enabled: true }]),
        ),
      }}
      providers={entries.map((entry) => entry.snapshot)}
    />,
  );
  await page.getByRole("textbox", { name: "Group name" }).fill("Personal");
  await page.getByRole("button", { name: "Add preset" }).click();
  await page.getByRole("button", { name: "Add preset" }).click();
  await page.getByRole("combobox", { name: "Effort" }).nth(1).click();
  await page.getByRole("option", { name: "High" }).click();
  await page.getByRole("button", { name: "Move preset up" }).nth(1).click();
  await page.getByRole("switch", { name: "Enable preset 2" }).click();
  expect(read().groups[0]).toMatchObject({
    name: "Personal",
    presets: [{ effort: high.effort }, { enabled: false, effort: low.effort }],
  });
  await page.getByRole("button", { name: "Add group" }).click();
  expect(read().groups.length).toBe(2);
  expect(read().activeGroupId).toBe(read().groups[1].id);
  await page.getByRole("button", { name: "Delete empty group" }).click();
  expect(read().groups.length).toBe(1);
  await expect.element(page.getByRole("textbox", { name: "Group name" })).toHaveValue("Personal");
  localStorage.removeItem(storageKey);
});
