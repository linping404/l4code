export interface ClarificationQuestion {
  readonly question: string;
  readonly multiple: boolean;
  readonly choices: readonly string[];
}

export interface DraftClarification {
  readonly questions: readonly ClarificationQuestion[];
  /** 只能取自用户明确写过的原文，不能从模型返回的建议补入。 */
  readonly confirmed: readonly string[];
}

export interface ClarificationAnswer {
  readonly selected: readonly string[];
  readonly delegate: boolean;
}

export function isChineseDraft(text: string) {
  return /\p{Script=Han}/u.test(text);
}

const TOPIC_CHANGE =
  /(?:新任务|另一件事|换个话题|另一个问题|另外一个|改做|之前的.*作废)|\b(?:new task|change of topic|start over)\b/i;

function trimHistory(history: readonly string[]) {
  const recent = history.slice(-4).map((text) => text.trim().slice(-320));
  const changedAt = recent.findLastIndex((text) => TOPIC_CHANGE.test(text));
  return changedAt < 0 ? recent : recent.slice(changedAt);
}

export const MAX_ENHANCEMENT_LENGTH = 4000;

export function shouldClarifyDraft(draft: string) {
  const text = draft.trim();
  return (
    text.length > 0 &&
    text.length <= MAX_ENHANCEMENT_LENGTH &&
    !text.startsWith("/") &&
    !/^(?:继续|好的?|可以|谢谢|确认|同意|明白了|没问题|收到|对的?|ok(?:ay)?|yes|thanks?|continue|go ahead)[。.!！\s]*$/i.test(
      text,
    )
  );
}

const REJECTED =
  /(?:不(?:用|再|必|要|需要|想)|无需|别)(?:继续|再)?(?:保留|沿用|维持)|(?:删除|去掉|移除|放弃|取消)|\b(?:don't keep|do not keep|remove|discard|drop)\b/i;
const RETAIN =
  /^(?:(?:请|要|需要|一定要|仍然要|希望|必须|务必|还是|记得|只需|想|继续|先|我们|我|想要|尽量|也|还要)\s*)*(?:保留|保持|别动|不要(?:改动?|删除|去掉|移除)|不能(?:删|去掉|移除)|维持|沿用)(.{1,48})$|^(?:please\s+)?(?:keep|preserve|retain|leave unchanged)\s+(.{1,64})$/i;

function retainedConstraint(recent: readonly string[]): string | undefined {
  for (const text of recent.toReversed()) {
    if (
      /[?？]/u.test(text) ||
      /(?:比如|例如|假设|如果|建议是|提议是|暂时不确定|是否|能否|要不要|可以考虑|也许|maybe|perhaps|example)/i.test(
        text,
      )
    )
      continue;
    const clauses = text
      .split(/[，,。！!；;\r\n]/u)
      .map((part) => part.trim())
      .toReversed();
    for (const clause of clauses) {
      // “不要删除……”是保留要求，不能与“删除……”按同一意图处理。
      if (REJECTED.test(clause) && !/(?:不要|不能)(?:删除|去掉|移除)/u.test(clause))
        return undefined;
      const match = RETAIN.exec(clause);
      if (
        match &&
        !/[<>{}\x60@/\\]|(?:方案|做法|之前的|现状|原样|其他|其它|一切|以上|这些|这个|那个|所有|everything|the rest)$|^(?:原样|之前的|全部|它|这个|哪些|什么|什么都|this|that)$/i.test(
          (match[1] ?? match[2] ?? "").trim(),
        )
      ) {
        return clause;
      }
    }
  }
  return undefined;
}

type Domain = "map" | "slides" | "writing" | "code" | "ui";
function domainFor(text: string): Domain | null {
  if (/节点|工作地图|分支图|流程图|关系图|路线图|\b(?:nodes?|graph|tree|roadmap)\b/i.test(text))
    return "map";
  if (/演示稿|演示文稿|幻灯片|封面|导出|ppt|slides?|presentation/i.test(text)) return "slides";
  if (
    /文案|文章|介绍|文字|文档|说明|段落|标题|\b(?:copy|content|article|text|paragraph|documentation)\b/i.test(
      text,
    )
  )
    return "writing";
  if (
    /界面|页面|侧栏|对话框|组件|卡片|按钮|布局|\b(?:ui|panel|layout|sidebar|interface)\b/i.test(
      text,
    )
  )
    return "ui";
  if (
    /代码|函数|脚本|架构|重构|接口|模块|\b(?:code|script|function|architecture|api|refactor)\b/i.test(
      text,
    )
  )
    return "code";
  return null;
}

export function draftContext(draft: string, history: readonly string[]) {
  const target = domainFor(draft);
  const recent = TOPIC_CHANGE.test(draft) ? [] : trimHistory(history);
  const previousDomain = recent
    .toReversed()
    .map(domainFor)
    .find((domain) => domain !== null);
  // 新请求没写对象时沿用最近的话题，在上一次话题变化处截止。
  const domain = target ?? previousDomain;
  const changedAt = recent.findLastIndex((text) => {
    const previous = domainFor(text);
    return previous !== null && previous !== domain;
  });
  const relevant =
    target && previousDomain && target !== previousDomain ? [] : recent.slice(changedAt + 1);
  const keep = retainedConstraint(relevant);
  return { recent: relevant, confirmed: keep ? [keep] : [] };
}

export function clarificationAnswers(
  original: string,
  plan: DraftClarification,
  answers: readonly (ClarificationAnswer | undefined)[],
  extra: string,
): string {
  const zh = isChineseDraft(original);
  const separator = zh ? "、" : ", ";
  const lines = [...plan.confirmed];
  const unresolved: string[] = [];
  for (const [index, question] of plan.questions.entries()) {
    const answer = answers[index];
    const selected = answer?.selected.filter((choice) => question.choices.includes(choice)) ?? [];
    if (answer?.delegate) {
      lines.push(question.question + (zh ? "由你判断。" : " Use your judgment."));
    } else if (selected.length) {
      lines.push(question.question + (zh ? "" : " ") + selected.join(separator));
    } else {
      unresolved.push(question.question);
    }
  }
  if (extra.trim()) lines.push(extra.trim());
  if (unresolved.length && (!extra.trim() || plan.questions.length > 1)) {
    lines.push((zh ? "尚未确认：" : "Still open: ") + unresolved.join(" "));
  }
  return lines.join("\n");
}
