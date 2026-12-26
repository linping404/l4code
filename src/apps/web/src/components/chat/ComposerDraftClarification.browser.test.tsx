import "~/index.css";

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type OrchestrationV2RpcSchemas } from "@t3tools/contracts/orchestrationV2";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ComposerDraftClarification } from "./ComposerDraftClarification";

const environmentId = EnvironmentId.make("test-prompt-clarification");
const draft = "帮我精简一下";
const model = { instanceId: ProviderInstanceId.make("generator-fixture"), model: "test-model" };
const rewrite = "请精简工作地图，保留节点关系和版本记录。";
const empty = { rewrite: "", suggestions: [], questions: [] };
function setupModel() {
  return vi.fn(
    async (
      _env: EnvironmentId,
      request: typeof OrchestrationV2RpcSchemas.clarifyDraft.input.Type,
      _signal: AbortSignal,
    ): Promise<typeof OrchestrationV2RpcSchemas.clarifyDraft.output.Type> =>
      request.enhancement?.answers
        ? { ...empty, rewrite }
        : {
            ...empty,
            questions: [
              { question: "哪些要保留？", multiple: true, choices: ["节点关系", "分支顺序"] },
            ],
          },
  );
}

function Harness(props: {
  clarify: ReturnType<typeof setupModel>;
  manual?: boolean;
  onSubmit: () => void;
  initial?: string;
  recent?: readonly string[];
  fresh?: boolean;
  liveText?: string;
}) {
  const [buttonHost, setButtonHost] = useState<HTMLSpanElement | null>(null);
  const [text, setText] = useState(props.initial ?? draft);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <textarea
        aria-label="Draft under test"
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <span ref={setButtonHost} />
      <ComposerDraftClarification
        buttonHost={buttonHost}
        config={{ model, mode: props.manual ? "manual" : "auto", delay: 500, preferences: "简洁" }}
        clarify={props.clarify}
        environmentId={environmentId}
        projectId={ProjectId.make("fixture-project")}
        prompt={text}
        freshSession={props.fresh ?? false}
        edited={true}
        readPromptHistory={() => ({
          entries: (props.recent ?? []).map((prompt, index) => ({
            prompt,
            id: String(index),
            mentions: { environmentContexts: [], threadContexts: [] },
          })),
          earlier: null,
        })}
        readEditor={() => ({ value: props.liveText ?? text })}
        replace={(start, end, next, options) => {
          if (text.slice(start, end) !== options.expectedText) return false;
          setText(text.slice(0, start) + next + text.slice(end));
          return true;
        }}
      />
      <button type="submit">Send test message</button>
    </form>
  );
}

it("keeps the draft after a model timeout and lets the user retry", async () => {
  const clarify = setupModel().mockResolvedValueOnce({ failureReason: "timeout" });
  const submit = vi.fn();
  await using _screen = await render(<Harness manual clarify={clarify} onSubmit={submit} />, {
    router: false,
  });
  await page.getByRole("button", { name: "Enhance prompt", exact: true }).click();
  const enhance = page.getByRole("button", { name: "Enhance prompt" });
  await expect.element(enhance).toHaveTextContent("Check failed");
  await expect
    .element(enhance)
    .toHaveAttribute("aria-description", "The model request timed out. Try again.");
  await expect.element(page.getByRole("textbox", { name: "Draft under test" })).toHaveValue(draft);
  await enhance.click();
  await expect.element(page.getByRole("group", { name: "哪些要保留？" })).toBeVisible();
  expect(submit).not.toHaveBeenCalled();
});

it("asks unobtrusively, never submits an answer and restores without removing new typing", async () => {
  const clarify = setupModel();
  const submit = vi.fn();
  await using _screen = await render(
    <Harness clarify={clarify} onSubmit={submit} recent={["请看工作地图"]} />,
    {
      router: false,
    },
  );
  const editor = page.getByRole("textbox", { name: "Draft under test" });
  await editor.click();
  const choice = page.getByRole("button", { name: "节点关系" });
  await expect.element(choice).toBeVisible();
  await expect.element(editor).toHaveFocus();
  expect(clarify).toHaveBeenCalledWith(
    environmentId,
    {
      projectId: "fixture-project",
      modelSelection: model,
      enhancement: { answers: "", preferences: "简洁", regenerate: false },
      draft,
      recentUserMessages: ["请看工作地图"],
    },
    expect.any(AbortSignal),
  );
  await choice.click();
  const other = page.getByRole("textbox", { name: "Your own answer" });
  await other.fill("保存版本记录");
  await userEvent.keyboard("{Enter}");
  expect(submit).not.toHaveBeenCalled();
  await expect.element(editor).toHaveValue(draft);
  await page.getByRole("button", { name: "Generate rewrite" }).click();
  await expect.element(page.getByText(rewrite)).toBeVisible();
  expect(clarify.mock.calls[1]?.[1].enhancement?.answers).toBe(
    "哪些要保留？节点关系\n保存版本记录",
  );
  await expect.element(editor).toHaveValue(draft);
  await page.getByRole("button", { name: "Apply to draft" }).click();
  const result = rewrite;
  await expect.element(editor).toHaveValue(result);
  await editor.fill(result + "，还有配色");
  await page.getByRole("button", { name: "Restore original" }).click();
  await expect.element(editor).toHaveValue(draft + "，还有配色");
  expect(submit).not.toHaveBeenCalled();
});

it("uses an explicit earlier constraint, drops pending results and blocks stale replacement", async () => {
  const clarify = setupModel();
  const submit = vi.fn();
  const prior = ["请保留节点关系。"];
  await using screen = await render(
    <Harness clarify={clarify} onSubmit={submit} recent={prior} liveText="modified" />,
    { router: false },
  );
  const editor = page.getByRole("textbox", { name: "Draft under test" });
  await expect.element(page.getByText("请保留节点关系")).toBeVisible();
  await page.getByRole("button", { name: "分支顺序" }).click();
  await page.getByRole("button", { name: "Generate rewrite" }).click();
  await page.getByRole("button", { name: "Apply to draft" }).click();
  await expect.element(editor).toHaveValue(draft);
  await screen.rerender(<Harness clarify={clarify} onSubmit={submit} recent={prior} fresh />);
  await expect.element(page.getByText("哪些要保留？", { exact: false })).toBeVisible();
  await editor.fill("把标题字号改成 16");
  await expect
    .element(page.getByRole("button", { name: "Apply to draft" }))
    .not.toBeInTheDocument();
  await page.getByRole("button", { name: "Send test message" }).click();
  expect(submit).toHaveBeenCalledTimes(1);
});

it("only appends selected suggestions and lets the author retry without changing the editor", async () => {
  const clarify = setupModel();
  clarify
    .mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ ...empty, suggestions: ["保留数据。", "附上示例。"] });
  const submit = vi.fn();
  await using _screen = await render(<Harness manual clarify={clarify} onSubmit={submit} />, {
    router: false,
  });
  const editor = page.getByRole("textbox", { name: "Draft under test" });
  await page.getByRole("button", { name: "Enhance prompt", exact: true }).click();
  const enhance = page.getByRole("button", { name: "Enhance prompt" });
  await expect.element(enhance).toHaveTextContent("No suggestions");
  await enhance.click();
  await page.getByRole("button", { name: "附上示例。" }).click();
  await expect.element(editor).toHaveValue(draft);
  await page.getByRole("button", { name: "Apply to draft" }).click();
  await expect.element(editor).toHaveValue(draft + "\n\n附上示例。");
  expect(clarify.mock.calls[1]?.[1].enhancement?.regenerate).toBe(true);
  expect(submit).not.toHaveBeenCalled();
});

it("distinguishes skipped drafts, model checks and failures without applying or submitting", async () => {
  const pending = Promise.withResolvers<typeof empty>();
  const clarify = setupModel()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ failureReason: "timeout" })
    .mockResolvedValueOnce(empty);
  const submit = vi.fn();
  await using _screen = await render(
    <Harness initial="收到" clarify={clarify} onSubmit={submit} />,
    { router: false },
  );
  const editor = page.getByRole("textbox", { name: "Draft under test" });
  const enhance = page.getByRole("button", { name: "Enhance prompt" });
  await expect
    .element(enhance)
    .toHaveAttribute(
      "aria-description",
      "Short acknowledgments are skipped. Click to check manually.",
    );
  expect(clarify).not.toHaveBeenCalled();
  await enhance.click();
  await expect.element(enhance).toHaveTextContent("Checking…");
  await expect.element(enhance).toHaveAttribute("aria-disabled", "true");
  await expect.poll(() => clarify.mock.calls.length).toBe(1);
  await editor.fill(draft);
  expect(clarify.mock.calls[0]?.[2].aborted).toBe(true);
  pending.resolve(empty);
  await expect.element(enhance).toHaveTextContent("Check failed");
  await expect
    .element(enhance)
    .toHaveAttribute("aria-description", "The model request timed out. Try again.");
  await expect.element(editor).toHaveFocus();
  await enhance.click();
  await expect.element(enhance).toHaveTextContent("No suggestions");
  await expect.element(editor).toHaveValue(draft);
  expect(clarify).toHaveBeenCalledTimes(3);
  expect(submit).not.toHaveBeenCalled();
});

it("shows a quiet confirmation for an automatic check only after a valid reply", async () => {
  const pending = Promise.withResolvers<typeof empty>();
  const clarify = setupModel().mockReturnValueOnce(pending.promise);
  await using _screen = await render(<Harness clarify={clarify} onSubmit={vi.fn()} />, {
    router: false,
  });
  const enhance = page.getByRole("button", { name: "Enhance prompt" });
  await expect.element(enhance).toHaveTextContent("Checking…");
  pending.resolve(empty);
  await expect.element(enhance).toHaveTextContent("No suggestions");
  await expect.element(page.getByRole("button", { name: "Regenerate" })).not.toBeInTheDocument();
  await page.getByRole("textbox", { name: "Draft under test" }).fill("/help");
  await expect.element(enhance).toHaveAttribute("aria-description", "Commands cannot be enhanced.");
  await page.getByRole("textbox", { name: "Draft under test" }).fill("字".repeat(4001));
  await expect.element(enhance).toHaveTextContent("Content too long");
  await expect.element(enhance).toHaveAttribute("aria-disabled", "true");
  expect(clarify).toHaveBeenCalledTimes(1);
});

it("keeps an attached context when applying and restoring a rewrite", async () => {
  const attachment = "[file.txt](t3-context://v1/file/file_fixture) ";
  const original = "帮我改进密码输入框的说明？";
  const clarify = setupModel().mockResolvedValueOnce({ ...empty, rewrite });
  await using _screen = await render(
    <Harness initial={attachment + original} clarify={clarify} onSubmit={vi.fn()} />,
    { router: false },
  );
  const editor = page.getByRole("textbox", { name: "Draft under test" });
  await page.getByRole("button", { name: "Apply to draft" }).click();
  expect(clarify.mock.calls[0]?.[1].draft).toBe(original);
  await expect.element(editor).toHaveValue(attachment + rewrite);
  await page.getByRole("button", { name: "Restore original" }).click();
  await expect.element(editor).toHaveValue(attachment + original);
  expect(clarify).toHaveBeenCalledTimes(1);
});
