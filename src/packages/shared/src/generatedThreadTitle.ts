const timeRule =
  "标题格式为 MM/DD-HH-主题。使用会话创建时的北京时间，月、日、小时均为两位数，小时用 24 小时制。时间只写一次，不计入主题字数。";

export const DEFAULT_THREAD_TITLE_INSTRUCTIONS = `${timeRule}
用用户的语言概括会话的核心问题或目标。主题尽量控制在 12 字以内，保留关键对象、症状或决策点，方便在侧栏快速辨认。`;

const subjectRule = "请提炼当前会话的核心主题，确保几个月后在窄侧边栏里扫一眼仍能立刻认出对话内容";
const legacyOpening = `${subjectRule}（日期时间由程序自动拼接，主题中不必另附）：`;

export function resolveThreadTitleInstructions(value: string): string {
  const instructions = value.trim();
  // 只替换旧模板中已失效的时间说明，保留其余规则和示例。
  if (instructions.startsWith(legacyOpening)) {
    return `${timeRule}\n${subjectRule}：${instructions.slice(legacyOpening.length)}`;
  }
  return instructions || DEFAULT_THREAD_TITLE_INSTRUCTIONS;
}
