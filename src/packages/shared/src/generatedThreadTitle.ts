const timeRule =
  "标题格式为 MM/DD-HH-主题。使用会话创建时的北京时间，月、日、小时均为两位数，小时用 24 小时制。时间只写一次，不计入主题字数。";

const subjectRule = "请提炼当前会话的核心主题，确保几个月后在窄侧边栏里扫一眼仍能立刻认出对话内容";
const legacyOpening = `${subjectRule}（日期时间由程序自动拼接，主题中不必另附）：`;

export const DEFAULT_THREAD_TITLE_INSTRUCTIONS = `${timeRule}
${subjectRule}：

1. 精炼可读：最多 12 字，适配窄侧边栏显示，避免过长被截断。
2. 信息具体：保留核心技术术语、具体对象、症状或决策点，去掉没有信息增量的泛化表述与客套话。
3. 表达自然：按对话真实意图选择最顺口的句式，不强求动宾结构，也不刻意回避动作词。描述状态、症状或概念疑问时直接点出主题；对比选型时点出比较对象；涉及开发、修改或排障时自然保留动作。

参考示例（括号内为场景说明）：
- 早起眼睛模糊（生活问题）
- MySQL 索引失效原因（技术疑问）
- Bun 与 Node 对比（方案比较）
- 排查内存泄漏（实施任务）`;

export function resolveThreadTitleInstructions(value: string): string {
  const instructions = value.trim();
  // 只替换旧模板中已失效的时间说明，保留其余规则和示例。
  if (instructions.startsWith(legacyOpening)) {
    return `${timeRule}\n${subjectRule}：${instructions.slice(legacyOpening.length)}`;
  }
  return instructions || DEFAULT_THREAD_TITLE_INSTRUCTIONS;
}
