import { describe, expect, it, vi } from "vite-plus/test";
import { analyzeDraft } from "./draftClarificationService";
import { clarificationAnswers, draftContext, shouldClarifyDraft } from "./promptClarification";

const draft = "帮我精简一下";
const question = { question: "需要多长？", multiple: false, choices: ["一句话", "一段话"] };

describe("draft clarification", () => {
  it("only keeps requirements explicitly confirmed by the user", () => {
    expect(draftContext(draft, ["请保留节点关系。"]).confirmed).toEqual(["请保留节点关系"]);
    expect(draftContext(draft, ["不要删除节点关系"]).confirmed).toEqual(["不要删除节点关系"]);
  });

  it("excludes tentative, rejected and out-of-scope decisions", () => {
    for (const history of [
      ["假设要保留节点关系。"],
      ["能否保留节点关系？"],
      ["保留节点关系", "不用保留节点关系"],
      ["保留节点关系", "新任务，调整文案"],
      ["保留节点关系", "A", "B", "C", "D"],
    ]) {
      expect(draftContext(draft, history).confirmed).toEqual([]);
    }
    expect(draftContext("请精简文案", ["请保留节点关系"]).confirmed).toEqual([]);
    expect(draftContext(draft, ["请保留节点关系", "这段文案比较长"]).confirmed).toEqual([]);
    expect(draftContext(draft, ["不要保留节点关系。"]).confirmed).toEqual([]);
    expect(draftContext(draft, ["请保留节点关系", "你觉得呢？"]).confirmed).toEqual([
      "请保留节点关系",
    ]);
  });

  it("passes history through without inventing execution limits in clarification answers", async () => {
    for (const [previous, current, confirmed] of [
      ["先分析原因，然后修复", "按这个来", []],
      ["不要改其他文件", "优化一下", ["不要改其他文件"]],
      ["先讨论方案", "按这个来", []],
      ["只讨论方案，暂不实施", "再详细一点", []],
    ] as const) {
      const generate = vi.fn(async () => ({ rewrite: "", questions: [question], suggestions: [] }));
      const result = await analyzeDraft({
        draft: current,
        history: [previous],
        signal: new AbortController().signal,
        generate,
      });
      expect(generate).toHaveBeenCalledWith(
        expect.objectContaining({ draft: current, recentUserMessages: [previous] }),
      );
      if (!result || typeof result === "string" || result.kind !== "questions") {
        throw new Error("预期返回追问");
      }
      expect(result.plan.confirmed).toEqual(confirmed);
      expect(clarificationAnswers(current, result.plan, [], "一段话")).toBe(
        [...confirmed, "一段话"].join("\n"),
      );
    }
  });

  it("checks substantive drafts and skips commands and acknowledgments", () => {
    for (const text of [
      "先讨论怎么简化",
      "你觉得怎么样",
      "怎么做？",
      "请分析密码字段和 https://example.test",
      "请描述这段代码：\nconst a = {x: 1};",
      "精简到 200 字以内",
      "请保留关键结论",
      "优化启动时间",
      "improve performance",
      "keep all details",
      "test\nmore",
      "x".repeat(4000),
    ]) {
      expect(shouldClarifyDraft(text), text).toBe(true);
    }
    for (const text of [" ", "收到", "好的！", "继续", "/help", "x".repeat(4001)]) {
      expect(shouldClarifyDraft(text), text).toBe(false);
    }
  });

  it("writes only selected choices and leaves open issues unresolved", () => {
    const plan = {
      questions: [
        question,
        { question: "保留哪些？", multiple: true, choices: ["节点关系", "分支顺序"] },
      ],
      confirmed: [],
    };
    expect(plan.questions.map((item) => item.multiple)).toEqual([false, true]);
    const first = plan.questions[0]!;
    const second = plan.questions[1]!;
    const choices = second.choices.slice(0, 2);
    const partial = clarificationAnswers(
      "优化一下",
      plan,
      [undefined, { selected: [...choices, "unoffered"], delegate: false }],
      "保留图例",
    );
    expect(partial).toContain(choices.join("、"));
    expect(partial).toContain("尚未确认：" + first.question);
    expect(partial).toContain("保留图例");
    expect(partial).not.toContain("unoffered");
    expect(partial).not.toContain(first.choices[0]);
    expect(
      clarificationAnswers("优化一下", plan, [{ selected: [], delegate: true }], ""),
    ).toContain("由你判断");
    const english = draftContext("Please simplify it", ["Keep the public API"]);
    expect(english.confirmed).toEqual(["Keep the public API"]);
  });

  it("skips commands and acknowledgments and sends bounded text without references", async () => {
    const generate = vi.fn(async () => ({ rewrite: "", suggestions: [], questions: [question] }));
    const signal = new AbortController().signal;
    for (const [text, reason] of [
      ["/help", "command"],
      ["@readme ", "noText"],
      ["继续", "skipped"],
      ["问".repeat(4001), "tooLong"],
    ] as const) {
      expect(await analyzeDraft({ draft: text, history: [], generate, signal })).toBe(reason);
    }
    expect(generate).not.toHaveBeenCalled();
    const result = await analyzeDraft({
      draft,
      history: ["old", "x".repeat(450), "@readme ", "recent", "latest"],
      generate,
      signal,
    });
    expect(generate).toHaveBeenCalledWith({
      draft,
      recentUserMessages: ["x".repeat(320), "recent", "latest"],
      enhancement: { answers: "", preferences: "", regenerate: false },
    });
    expect(result).toEqual({ kind: "questions", plan: { questions: [question], confirmed: [] } });
  });

  it("discards stale answers, never falls back on failure, and allows no questions", async () => {
    const pending = new AbortController();
    const request = { draft, history: [], signal: pending.signal };
    expect(
      await analyzeDraft({
        ...request,
        generate: async () => ({ rewrite: "", suggestions: [], questions: [] }),
      }),
    ).toBe("clear");
    expect(
      await analyzeDraft({
        ...request,
        generate: async () => ({ rewrite: draft, suggestions: [], questions: [] }),
      }),
    ).toBe("clear");
    expect(await analyzeDraft({ ...request, generate: async () => null })).toBe("unavailable");
    expect(
      await analyzeDraft({ ...request, generate: async () => ({ failureReason: "usageLimit" }) }),
    ).toBe("usageLimit");
    expect(
      await analyzeDraft({
        ...request,
        generate: async () => ({
          rewrite: "",
          suggestions: [],
          questions: [{ ...question, choices: ["重复", "重复"] }],
        }),
      }),
    ).toBe("invalidOutput");
    expect(
      await analyzeDraft({
        ...request,
        generate: async () => {
          pending.abort();
          return { rewrite: "", suggestions: [], questions: [question] };
        },
      }),
    ).toBeNull();
  });

  it("checks text only, preserves references and refuses missing or invented chips", async () => {
    const attachment = "[image.png](t3-context://v1/image/image_example)";
    const input = {
      draft: attachment + " 请比较 @file.ts 和原来的实现？",
      history: [attachment + " 请阅读这段说明"],
      signal: new AbortController().signal,
    };
    const reply = (rewrite: string) => ({ rewrite, questions: [], suggestions: [] });
    const generate = vi.fn(async () => reply("请对比 ⟦1⟧ 和旧实现。"));
    expect(await analyzeDraft({ ...input, generate })).toEqual({
      kind: "rewrite",
      text: attachment + " 请对比 @file.ts 和旧实现。",
    });
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: "请比较 ⟦1⟧ 和原来的实现？",
        recentUserMessages: ["请阅读这段说明"],
      }),
    );
    for (const rewrite of [
      "请对比新旧实现。",
      "请对比 ⟦1⟧ 和 @other.ts 文件。",
      "请对比 ⟦1⟧ ⟦1⟧ 两个文件。",
    ]) {
      expect(await analyzeDraft({ ...input, generate: async () => reply(rewrite) })).toBe(
        "invalidOutput",
      );
    }
  });

  it("accepts questions, code, links and sensitive words in automatic mode", async () => {
    const text =
      "能否优化密码输入框？保留 3 个按钮。\nhttps://example.test\nconst token = { label: '密码' };";
    const generate = vi.fn(async () => ({ rewrite: text, questions: [], suggestions: [] }));
    expect(
      await analyzeDraft({
        draft: text,
        history: [],
        signal: new AbortController().signal,
        generate,
      }),
    ).toBe("clear");
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ draft: text }));
  });

  it("handles long questions and rejects mixed outcomes", async () => {
    const request = {
      draft: "帮我分析一下这份文档？".repeat(20),
      history: [],
      manual: true,
      signal: new AbortController().signal,
    };
    const rewrite = "请分析文档的组织结构，指出读者可能不理解的段落。";
    const response = { rewrite, suggestions: [], questions: [] };
    const generate = vi.fn(async () => response);
    expect(await analyzeDraft({ ...request, draft: "问".repeat(4001), generate })).toBe("tooLong");
    expect(generate).not.toHaveBeenCalled();
    expect(await analyzeDraft({ ...request, generate })).toEqual({
      kind: "rewrite",
      text: rewrite,
    });
    expect(
      await analyzeDraft({
        ...request,
        generate: async () => ({ ...response, questions: [question] }),
      }),
    ).toBe("invalidOutput");
    expect(
      await analyzeDraft({ ...request, generate: async () => ({ ...response, rewrite: "" }) }),
    ).toBe("clear");
  });
});
