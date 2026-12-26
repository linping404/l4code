import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2RpcSchemas } from "@t3tools/contracts/orchestrationV2";
import { T, useGT, useMessages } from "gt-react";
import { textGenerationFailureMessage } from "./textGenerationFailureMessage";
import {
  CircleCheckIcon,
  CircleAlertIcon,
  MessageCircleQuestionIcon,
  PencilLineIcon,
  Undo2Icon,
  RefreshCwIcon,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAtomValue } from "@effect/atom-react";
import { serverEnvironment } from "../../state/server";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ComposerControl } from "./ComposerControl";
import { ComposerBanner } from "./ComposerBanner";
import type { ComposerPromptHistory } from "./composerPromptHistory";
import {
  type EnhancementSettings,
  type Enhancement,
  analyzeDraft,
  canPrewarmDraft,
  useClarificationSettings,
} from "./draftClarificationService";
import {
  type ClarificationAnswer,
  clarificationAnswers,
  type DraftClarification,
} from "./promptClarification";

export function useDraftClarificationRequest() {
  const view = useOwnerWindow();
  const generate = useAtomCommand(orchestrationEnvironment.v2.clarifyDraft, {
    reportFailure: false,
  });
  const prepare = useAtomCommand(orchestrationEnvironment.v2.prewarmDraft, {
    reportFailure: false,
  });
  const editing = useRef<{ key: string; since: number; sent?: number } | null>(null);
  const prewarm = (
    environmentId: EnvironmentId,
    input: typeof OrchestrationV2RpcSchemas.prewarmDraft.input.Type,
    signal: AbortSignal,
    eligible: () => boolean,
  ) => {
    // 第一次从开始编辑算起，不随按键重置。长时间输入后只在再次停顿时补一次。
    const key = JSON.stringify([environmentId, input]);
    const now = view.performance.now();
    if (editing.current?.key !== key) editing.current = { key, since: now };
    const intent = editing.current;
    if (intent.sent !== undefined && now - intent.sent < 5000) return;
    const wait = intent.sent === undefined ? Math.max(0, intent.since + 500 - now) : 500;
    const timer = view.setTimeout(() => {
      if (signal.aborted || editing.current !== intent) return;
      if (!eligible()) {
        editing.current = null;
        return;
      }
      intent.sent = view.performance.now();
      // 已发出的空会话准备与文字无关，由服务端限时回收。后续按键只取消尚未发出的计时。
      void prepare({ environmentId, input });
    }, wait);
    signal.addEventListener("abort", () => view.clearTimeout(timer), { once: true });
  };
  const clarify = async (
    environmentId: EnvironmentId,
    input: typeof OrchestrationV2RpcSchemas.clarifyDraft.input.Type,
    signal: AbortSignal,
  ): Promise<typeof OrchestrationV2RpcSchemas.clarifyDraft.output.Type> => {
    editing.current = null;
    const result = await generate({ environmentId, input }, { signal });
    return result._tag === "Success" ? result.value : null;
  };
  return { clarify, prewarm };
}

export function usePromptEnhancement(environmentId: EnvironmentId, defaultModel: ModelSelection) {
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const [settings] = useClarificationSettings(environmentId);
  if (
    !config?.environment.capabilities.promptEnhancement ||
    settings.mode === "off" ||
    (settings.mode === "auto" && !settings.model)
  )
    return null;
  const model = settings.model ?? defaultModel;
  const canPrewarm =
    config.environment.capabilities.draftPrewarm &&
    config.providers.some(
      (provider) => provider.instanceId === model.instanceId && provider.driver === "codex",
    );
  return { ...settings, model, canPrewarm };
}

type CheckStatus = Extract<Enhancement, string> | "loading" | "suggested";

function EnhancePromptIcon({ status }: { status?: CheckStatus | undefined }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={status === "loading" ? 1.8 : 2}
      className={
        status === "loading"
          ? "size-4 fill-current text-info-foreground motion-safe:animate-enhance-breathe"
          : status === "suggested"
            ? "fill-current text-info-foreground"
            : undefined
      }
    >
      <path d="M9.5 2.8a1 1 0 0 1 2 0l1.2 4.3a2 2 0 0 0 1.4 1.4l4.2 1.2a1 1 0 0 1 0 2l-4.2 1.2a2 2 0 0 0-1.4 1.4l-1.2 4.3a1 1 0 0 1-2 0l-1.2-4.3a2 2 0 0 0-1.4-1.4l-4.2-1.2a1 1 0 0 1 0-2l4.2-1.2a2 2 0 0 0 1.4-1.4Z" />
      <path d="M19 17v5m-2.5-2.5h5" strokeLinecap="round" />
    </svg>
  );
}

export function EnhancePromptButton({
  status,
  onClick,
  model,
  detail,
}: {
  status?: CheckStatus | undefined;
  onClick?: () => void;
  model: string;
  detail?: string | undefined;
}) {
  const gt = useGT();
  const loading = status === "loading";
  const clear = status === "clear";
  const quiet =
    !status ||
    status === "skipped" ||
    status === "command" ||
    status === "noText" ||
    status === "suggested";
  const label =
    quiet || loading
      ? null
      : clear
        ? gt`No suggestions`
        : status === "tooLong"
          ? gt`Content too long`
          : gt`Check failed`;
  const action = gt`Enhance prompt`;
  const disabled = !onClick || loading;
  return (
    <SharedTooltipTrigger
      label={[action, model, detail].filter(Boolean).join(" · ")}
      render={
        <ComposerControl
          size="xs"
          aria-label={action}
          aria-description={detail}
          aria-disabled={disabled}
          aria-busy={loading}
          className={disabled ? "cursor-default" : undefined}
          onPointerDown={(event) => event.preventDefault()}
          onClick={disabled ? undefined : onClick}
        />
      }
    >
      <span role="status" className="inline-flex items-center gap-1 text-xs">
        {label ? (
          <span className={clear ? "text-success-foreground" : "text-warning-foreground"}>
            {label}
          </span>
        ) : null}
        {clear ? (
          <CircleCheckIcon className="text-success-foreground" />
        ) : label ? (
          <CircleAlertIcon className="text-warning-foreground" />
        ) : (
          <EnhancePromptIcon status={status} />
        )}
        {loading ? <span className="sr-only">{gt`Checking…`}</span> : null}
      </span>
    </SharedTooltipTrigger>
  );
}

export interface DraftEnhancementActions {
  apply: () => boolean;
  dismiss: (event: KeyboardEvent) => boolean;
}

interface DraftProps {
  buttonHost: HTMLSpanElement | null;
  actionsRef?: Ref<DraftEnhancementActions>;
  config: EnhancementSettings & { model: ModelSelection };
  edited: boolean;
  localCommand?: boolean;
  renderPreview?: (prompt: string) => ReactNode;
  clarify: ReturnType<typeof useDraftClarificationRequest>["clarify"];
  prewarm?: ReturnType<typeof useDraftClarificationRequest>["prewarm"] | undefined;
  environmentId: EnvironmentId;
  projectId: ProjectId;
  prompt: string;
  readPromptHistory: () => ComposerPromptHistory;
  freshSession: boolean;
}

function KeepOriginalButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost-muted"
      aria-keyshortcuts="Escape"
      onClick={onClick}
    >
      <T>Keep original</T>
      <kbd aria-hidden="true" dir="ltr" className="font-sans opacity-80 pointer-coarse:hidden">
        Esc
      </kbd>
    </Button>
  );
}

function ClarificationQuestions(props: {
  draft: string;
  plan: DraftClarification;
  onAnswer: (answers: string) => void;
  onSkip: () => void;
  onRetry: () => void;
}) {
  const plan = props.plan;
  const gt = useGT();
  const inputForm = useId();
  const [answers, setAnswers] = useState<readonly (ClarificationAnswer | undefined)[]>([]);
  const [extra, setExtra] = useState("");
  const canApply =
    extra.trim().length > 0 ||
    answers.some((answer) => answer?.delegate || answer?.selected.length);
  function toggle(index: number, multiple: boolean, choice: string | null) {
    setAnswers((current) => {
      const answer = current[index];
      const next = [...current];
      const selected = answer?.selected ?? [];
      if (choice === null) {
        next[index] = { selected: [], delegate: !answer?.delegate };
      } else {
        next[index] = {
          selected: selected.includes(choice)
            ? selected.filter((item) => item !== choice)
            : multiple
              ? [...selected, choice]
              : [choice],
          delegate: false,
        };
      }
      return next;
    });
  }
  return (
    <ComposerBanner.Attachment>
      <ComposerBanner.Root density="comfortable" data-draft-clarification="model">
        <ComposerBanner.Row>
          <ComposerBanner.Icon>
            <MessageCircleQuestionIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content>
            <span className="font-medium">
              <T>Clarify the draft</T>
            </span>
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            <ComposerBanner.Dismiss
              type="button"
              aria-label={gt`Skip clarification`}
              onClick={props.onSkip}
            />
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
        <ComposerBanner.Body className="grid gap-2 pe-1.5 pb-1">
          <ComposerBanner.Scroll className="max-h-[min(15rem,28dvh)]">
            <div className="grid gap-2">
              {plan.confirmed.length ? (
                <div className="text-muted-foreground">{plan.confirmed.join(" · ")}</div>
              ) : null}
              {plan.questions.map((question, index) => (
                <div
                  key={question.question}
                  role="group"
                  aria-label={question.question}
                  className="flex flex-wrap items-center gap-1 wrap-anywhere"
                >
                  <span className="me-1">
                    {question.question}
                    {question.multiple ? (
                      <span className="ms-1 text-muted-foreground">
                        <T>Select any</T>
                      </span>
                    ) : null}
                  </span>
                  {question.choices.map((choice) => {
                    const active = answers[index]?.selected.includes(choice) ?? false;
                    return (
                      <Button
                        type="button"
                        size="xs-multiline"
                        key={choice}
                        aria-pressed={active}
                        variant={active ? "secondary" : "outline"}
                        onClick={() => toggle(index, question.multiple, choice)}
                      >
                        {active ? "✓ " : ""}
                        {choice}
                      </Button>
                    );
                  })}
                  <Button
                    type="button"
                    size="xs"
                    variant={answers[index]?.delegate ? "secondary" : "ghost-muted"}
                    aria-pressed={answers[index]?.delegate ?? false}
                    onClick={() => toggle(index, question.multiple, null)}
                  >
                    {answers[index]?.delegate ? "✓ " : ""}
                    <T>Let AI decide</T>
                  </Button>
                </div>
              ))}
            </div>
          </ComposerBanner.Scroll>
          <div className="flex flex-wrap items-center gap-1">
            {plan.questions.length ? (
              <div className="min-w-28 flex-1">
                <Input
                  size="compact"
                  form={inputForm}
                  aria-label={gt`Your own answer`}
                  placeholder={gt`Or type your own answer…`}
                  value={extra}
                  onValueChange={setExtra}
                  maxLength={600}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.stopPropagation();
                    }
                  }}
                />
              </div>
            ) : null}
            <Button type="button" size="xs" variant="ghost-muted" onClick={props.onRetry}>
              <T>Regenerate</T>
            </Button>
            <KeepOriginalButton onClick={props.onSkip} />
            <Button
              type="button"
              size="xs"
              disabled={!canApply}
              onClick={() =>
                props.onAnswer(clarificationAnswers(props.draft, plan, answers, extra))
              }
            >
              <T>Generate rewrite</T>
            </Button>
          </div>
        </ComposerBanner.Body>
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}

type Request = { answers: string; regenerate: boolean };
function DraftAnalysis(
  props: DraftProps & { onApply: (text: string) => boolean; restore: (() => void) | null },
) {
  const gt = useGT();
  const resolve = useMessages();
  const view = useOwnerWindow();
  const [request, setRequest] = useState<Request | "dismissed" | null>(null);
  const [result, setResult] = useState<Enhancement | "loading">(null);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const canApply =
    !!result &&
    typeof result !== "string" &&
    (result.kind === "rewrite" || (result.kind === "suggestions" && selected.length > 0));
  function apply() {
    if (!canApply) return false;
    return props.onApply(
      result.kind === "rewrite"
        ? result.text
        : props.prompt + "\n\n" + result.items.filter((item) => selected.includes(item)).join("\n"),
    );
  }
  function start(answers = "", regenerate = false) {
    setSelected([]);
    setResult("loading");
    setRequest({ answers, regenerate });
  }
  const analyze = useEffectEvent(async (signal: AbortSignal, action: Request | null) => {
    const history = props.freshSession
      ? []
      : props
          .readPromptHistory()
          .entries.slice(-4)
          .map((entry) => entry.prompt);
    const next = await analyzeDraft({
      draft: props.prompt,
      history,
      signal,
      manual: action !== null,
      preferences: props.config.preferences,
      answers: action?.answers ?? "",
      regenerate: action?.regenerate ?? false,
      generate: (payload) => {
        setResult("loading");
        return props.clarify(
          props.environmentId,
          { ...payload, projectId: props.projectId, modelSelection: props.config.model },
          signal,
        );
      },
    });
    if (!signal.aborted) setResult(next);
  });
  const automatic =
    !props.localCommand && props.edited && props.config.mode === "auto" && !props.restore;
  const delay = props.config.delay;
  const prepare = useEffectEvent((signal: AbortSignal) => {
    props.prewarm?.(
      props.environmentId,
      { projectId: props.projectId, modelSelection: props.config.model },
      signal,
      () => canPrewarmDraft(props.prompt),
    );
  });
  const prewarm = !!props.prewarm && delay >= 1000;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 编辑、切换会话、关闭或手动触发时取消上一次计时和请求。
  useEffect(() => {
    if (request === "dismissed" || (!request && !automatic)) return;
    const controller = new AbortController();
    if (prewarm && !request) prepare(controller.signal);
    const timer = view.setTimeout(
      () => void analyze(controller.signal, request),
      request ? 0 : delay,
    );
    return () => {
      view.clearTimeout(timer);
      controller.abort();
    };
  }, [view, request, automatic, delay, prewarm]);
  const ignore = () => {
    setRequest("dismissed");
    setResult(null);
  };
  useImperativeHandle(props.actionsRef, () => ({
    apply,
    dismiss(event) {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.shiftKey ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return false;
      if (result && typeof result !== "string") ignore();
      else if (props.restore) props.restore();
      else return false;
      return true;
    },
  }));
  const retry = () => start(request && request !== "dismissed" ? request.answers : "", true);
  const status = props.localCommand
    ? "command"
    : typeof result === "string"
      ? result
      : result
        ? "suggested"
        : undefined;
  const detail =
    status === "loading"
      ? gt`Enhancing prompt…`
      : status === "clear"
        ? gt`The model checked this draft and suggested no changes.`
        : status === "skipped"
          ? gt`Short acknowledgments are skipped. Click to check manually.`
          : status === "command"
            ? gt`Commands cannot be enhanced.`
            : status === "noText"
              ? gt`Add some text to enhance this draft.`
              : status === "tooLong"
                ? gt`Drafts over 4,000 characters cannot be enhanced.`
                : status && status !== "suggested"
                  ? textGenerationFailureMessage(
                      resolve,
                      status === "unavailable" ? undefined : status,
                      gt`Could not enhance this draft. You can still send it.`,
                    )
                  : undefined;
  const button =
    props.buttonHost &&
    createPortal(
      <EnhancePromptButton
        model={props.config.model.model}
        status={status}
        detail={detail}
        {...(status === "command" || status === "noText" || status === "tooLong"
          ? {}
          : {
              onClick:
                request && request !== "dismissed" && typeof result === "string"
                  ? retry
                  : () => start(),
            })}
      />,
      props.buttonHost,
    );
  if (!result || typeof result === "string")
    return (
      <>
        {button}
        {props.restore && <RestoreDraftBanner onRestore={props.restore} />}
      </>
    );
  if (result.kind === "questions") {
    return (
      <>
        {button}
        <ClarificationQuestions
          draft={props.prompt}
          plan={result.plan}
          onAnswer={(answers) => start(answers)}
          onRetry={retry}
          onSkip={ignore}
        />
      </>
    );
  }
  const title = result.kind === "rewrite" ? gt`Suggested rewrite` : gt`Choose additions`;
  return (
    <>
      {button}
      <ComposerBanner.Attachment>
        <ComposerBanner.Root density="comfortable" data-draft-clarification="model">
          <ComposerBanner.Row>
            <ComposerBanner.Icon>
              <EnhancePromptIcon />
            </ComposerBanner.Icon>
            <ComposerBanner.Content>
              <span className="font-medium">{title}</span>
            </ComposerBanner.Content>
            <ComposerBanner.Actions>
              <Button type="button" size="xs" variant="ghost-muted" onClick={retry}>
                <RefreshCwIcon />
                <T>Regenerate</T>
              </Button>
              <ComposerBanner.Dismiss type="button" aria-label={gt`Dismiss`} onClick={ignore} />
            </ComposerBanner.Actions>
          </ComposerBanner.Row>
          <ComposerBanner.Body className="grid gap-2 pb-1">
            <ComposerBanner.Scroll className="max-h-[min(15rem,28dvh)]">
              {result.kind === "rewrite" ? (
                <div className="whitespace-pre-wrap wrap-anywhere select-text">
                  {props.renderPreview?.(result.text) ?? result.text}
                </div>
              ) : (
                <div className="grid justify-items-start gap-1.5">
                  {result.items.map((item) => {
                    const active = selected.includes(item);
                    return (
                      <Button
                        type="button"
                        key={item}
                        size="xs-multiline"
                        aria-pressed={active}
                        variant={active ? "secondary" : "outline"}
                        onClick={() =>
                          setSelected(
                            active ? selected.filter((text) => text !== item) : [...selected, item],
                          )
                        }
                      >
                        {active ? "✓ " : ""}
                        {item}
                      </Button>
                    );
                  })}
                </div>
              )}
            </ComposerBanner.Scroll>
            <div className="flex justify-end gap-1">
              <KeepOriginalButton onClick={ignore} />
              <Button
                type="button"
                size="xs"
                disabled={!canApply}
                aria-keyshortcuts={canApply ? "Tab" : undefined}
                onClick={apply}
              >
                <T>Apply to draft</T>
                {canApply ? (
                  <kbd
                    aria-hidden="true"
                    dir="ltr"
                    className="font-sans opacity-80 pointer-coarse:hidden"
                  >
                    ⇥ Tab
                  </kbd>
                ) : null}
              </Button>
            </div>
          </ComposerBanner.Body>
        </ComposerBanner.Root>
      </ComposerBanner.Attachment>
    </>
  );
}

function RestoreDraftBanner({ onRestore }: { onRestore: () => void }) {
  return (
    <ComposerBanner.Attachment>
      <ComposerBanner.Root data-draft-clarification="restore">
        <ComposerBanner.Row>
          <ComposerBanner.Icon>
            <PencilLineIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content>
            <T>Draft updated. Review before sending.</T>
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-keyshortcuts="Escape"
              onClick={onRestore}
            >
              <Undo2Icon />
              <T>Restore original</T>
              <kbd
                aria-hidden="true"
                dir="ltr"
                className="font-sans opacity-80 pointer-coarse:hidden"
              >
                Esc
              </kbd>
            </Button>
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}

export function ComposerDraftClarification(
  props: DraftProps & {
    readEditor: () => { value: string };
    replace: (
      start: number,
      end: number,
      text: string,
      options: { expectedText: string },
    ) => boolean;
  },
) {
  const [applied, setApplied] = useState<{ original: string; text: string } | null>(null);
  const [dismissed, dismiss] = useState<string | null>(null);
  const { prompt } = props;
  const swap = (text: string) =>
    props.readEditor().value === prompt &&
    props.replace(0, prompt.length, text, { expectedText: prompt });
  const restore =
    applied && prompt.startsWith(applied.text)
      ? () => {
          const original = applied.original + prompt.slice(applied.text.length);
          if (swap(original)) {
            dismiss(original);
            setApplied(null);
          }
        }
      : null;
  return (
    <DraftAnalysis
      {...props}
      key={JSON.stringify([
        props.environmentId,
        props.projectId,
        prompt,
        props.config,
        props.freshSession,
        props.localCommand,
      ])}
      edited={props.edited && prompt !== dismissed}
      restore={restore}
      onApply={(text) => {
        if (text === prompt || !swap(text)) return false;
        setApplied({ original: prompt, text });
        return true;
      }}
    />
  );
}
