import { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type OrchestrationV2RpcSchemas } from "@t3tools/contracts/orchestrationV2";
import { type TextGenerationFailureReason } from "@t3tools/contracts/git";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { IS_L4_PUBLIC_BUILD } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { splitPromptIntoComposerSegments } from "@t3tools/client-runtime/composer-editor/mentions";
import { useLocalStorage, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import {
  type DraftClarification,
  draftContext,
  isChineseDraft,
  shouldClarifyDraft,
  MAX_ENHANCEMENT_LENGTH,
} from "./promptClarification";

const LegacySelection = Schema.NullOr(ModelSelection);
const Preferences = Schema.Struct({
  mode: Schema.Literals(["off", "manual", "auto"]),
  delay: Schema.Int.check(Schema.isBetween({ minimum: 500, maximum: 10000 })),
  model: LegacySelection,
  customDelay: Schema.optional(Schema.Boolean),
  preferences: Schema.String.check(Schema.isMaxLength(800)),
});
export type EnhancementSettings = typeof Preferences.Type;

const legacyKey = (id: string) => "t3code:prompt-clarification:v2:" + id;
const preferencesKey = (id: string) => "t3code:prompt-enhancement:v3:" + id;

const defaultModel = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6.1-terra" };
const defaultEnhancement: EnhancementSettings = {
  mode: IS_L4_PUBLIC_BUILD ? "manual" : "auto",
  delay: 3000,
  model: IS_L4_PUBLIC_BUILD ? null : defaultModel,
  preferences: "",
};

export function initializeDiyEnhancement(environmentId: string) {
  const key = preferencesKey(environmentId);
  if (localStorage.getItem(key) !== null || localStorage.getItem(legacyKey(environmentId)) !== null)
    return;
  writeLocalStorageValue(key, defaultEnhancement, defaultEnhancement, Preferences);
}

export function useClarificationSettings(environmentId: EnvironmentId) {
  const [legacy] = useLocalStorage(legacyKey(environmentId), null, LegacySelection);
  const [saved, update] = useLocalStorage(
    preferencesKey(environmentId),
    legacy ? { ...defaultEnhancement, model: legacy } : defaultEnhancement,
    Preferences,
  );
  // 旧版首次引导会把 1.5 秒连同默认模型写入本地，和用户选择的档位共用同一字段。
  const previousDefault =
    !saved.customDelay &&
    saved.delay === 1500 &&
    saved.mode === "auto" &&
    saved.model?.instanceId === defaultModel.instanceId &&
    saved.model.model === defaultModel.model &&
    !saved.model.options?.length &&
    saved.preferences === "";
  return [previousDefault ? { ...saved, delay: defaultEnhancement.delay } : saved, update] as const;
}

const InlineText = Schema.NonEmptyString.check(
  Schema.isMaxLength(80),
  Schema.isPattern(/^[^\p{C}]+$/u),
);
const ClarificationPlan = Schema.Struct({
  rewrite: Schema.String.check(Schema.isMaxLength(6000)),
  suggestions: Schema.Array(Schema.NonEmptyString.check(Schema.isMaxLength(160))).check(
    Schema.isMaxLength(3),
  ),
  questions: Schema.Array(
    Schema.Struct({
      question: InlineText,
      multiple: Schema.Boolean,
      choices: Schema.Array(InlineText).check(Schema.isMinLength(2), Schema.isMaxLength(4)),
    }),
  ).check(Schema.isMaxLength(3)),
});
const validPlan = Schema.is(ClarificationPlan);

// 引用原文只留在本地。首尾引用直接保留，正文中的引用只用位置标记。
function draftText(prompt: string) {
  const parts = splitPromptIntoComposerSegments(prompt);
  const hasText = (part: (typeof parts)[number]) =>
    part.type === "text" && part.text.trim().length > 0;
  const first = parts.findIndex(hasText);
  const last = parts.findLastIndex(hasText);
  const original = (part: (typeof parts)[number]) =>
    part.type === "text" ? part.text : part.source;
  const refs: string[] = [];
  const body =
    first < 0
      ? ""
      : parts
          .slice(first, last + 1)
          .map((part) => {
            if (part.type === "text") return part.text;
            refs.push(part.source);
            return "⟦" + refs.length + "⟧";
          })
          .join("");
  const draft = body.trim();
  function restore(rewrite: string) {
    const prefix =
      parts.slice(0, first).map(original).join("") +
      body.slice(0, body.length - body.trimStart().length);
    const suffix =
      body.slice(body.trimEnd().length) +
      parts
        .slice(last + 1)
        .map(original)
        .join("");
    let count = 0;
    let mismatch = false;
    const text = refs.length
      ? rewrite.replace(/⟦(\d+)⟧/gu, (marker, id) => {
          if (Number(id) !== count + 1) {
            mismatch = true;
            return marker;
          }
          return refs[count++] ?? marker;
        })
      : rewrite;
    if (mismatch || count !== refs.length) return null;
    const next = prefix + text + suffix;
    const tokens = (segments: typeof parts) =>
      segments.flatMap((part) => (part.type === "text" ? [] : [part.source]));
    const before = tokens(parts);
    const after = tokens(splitPromptIntoComposerSegments(next));
    if (before.length !== after.length || before.some((value, i) => value !== after[i]))
      return null;
    return next;
  }
  return { draft, restore };
}

export function canPrewarmDraft(prompt: string) {
  return shouldClarifyDraft(draftText(prompt).draft);
}

export type Enhancement =
  | { kind: "rewrite"; text: string }
  | { kind: "suggestions"; items: readonly string[] }
  | { kind: "questions"; plan: DraftClarification }
  | TextGenerationFailureReason
  | "unavailable"
  | "skipped"
  | "command"
  | "noText"
  | "tooLong"
  | "clear"
  | null;

export async function analyzeDraft(input: {
  readonly draft: string;
  readonly history: readonly string[];
  readonly signal: AbortSignal;
  readonly manual?: boolean;
  readonly preferences?: string;
  readonly answers?: string;
  readonly regenerate?: boolean;
  readonly generate: (request: {
    draft: string;
    recentUserMessages: readonly string[];
    enhancement: { preferences: string; answers: string; regenerate: boolean };
  }) => Promise<typeof OrchestrationV2RpcSchemas.clarifyDraft.output.Type>;
}): Promise<Enhancement> {
  const { history, signal, manual, preferences = "", answers = "", regenerate = false } = input;
  if (signal.aborted || !input.draft.trim()) return null;
  const { draft, restore } = draftText(input.draft);
  if (!draft) return "noText";
  if (draft.startsWith("/")) return "command";
  if (draft.length > MAX_ENHANCEMENT_LENGTH) return "tooLong";
  if (!manual && !shouldClarifyDraft(draft)) return "skipped";
  const context = draftContext(
    draft,
    history.slice(-4).map((text) => draftText(text).draft),
  );
  const recentUserMessages = context.recent.filter(Boolean);
  const result = await input.generate({
    draft,
    recentUserMessages,
    enhancement: { preferences, answers, regenerate },
  });
  if (signal.aborted) return null;
  if (!result) return "unavailable";
  if ("failureReason" in result) return result.failureReason;
  if (!validPlan(result)) return "invalidOutput";
  const { questions, suggestions } = result;
  const rewrite = result.rewrite.trim();
  const invalid = (text: string) =>
    !text.trim() ||
    text.trimStart().startsWith("/") ||
    /[\uFFFC\u200B]/u.test(text) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(text);
  const unique = (items: readonly string[]) =>
    new Set(items.map((item) => item.trim())).size === items.length;
  if (
    Number(!!rewrite) + Number(!!suggestions.length) + Number(!!questions.length) > 1 ||
    (answers && !rewrite)
  )
    return "invalidOutput";
  if (rewrite) {
    if (
      invalid(rewrite) ||
      (isChineseDraft(draft) && !isChineseDraft(rewrite)) ||
      rewrite.length > Math.max(600, (draft.length + answers.length) * 4)
    )
      return "invalidOutput";
    if (rewrite === draft) return answers ? "invalidOutput" : "clear";
    const text = restore(rewrite);
    return text ? { kind: "rewrite", text } : "invalidOutput";
  }
  if (suggestions.length) {
    if (
      !unique(suggestions) ||
      suggestions.some(
        (item) =>
          invalid(item) ||
          splitPromptIntoComposerSegments(item).some((part) => part.type !== "text") ||
          (isChineseDraft(draft) && !isChineseDraft(item)),
      )
    )
      return "invalidOutput";
    return { kind: "suggestions", items: suggestions };
  }
  if (!questions.length) return "clear";
  if (
    !unique(questions.map((item) => item.question)) ||
    questions.some(
      (item) =>
        invalid(item.question) ||
        (isChineseDraft(draft) && !isChineseDraft(item.question)) ||
        item.choices.some(invalid) ||
        !unique(item.choices),
    )
  )
    return "invalidOutput";
  return { kind: "questions", plan: { questions, confirmed: context.confirmed } };
}
