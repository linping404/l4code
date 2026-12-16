export function cleanTopicText(text: string) {
  return text
    .replace(/<t3_context\b[^>]*>[\s\S]*?<\/t3_context>/giu, " ")
    .replace(/<assistant_citations>[\s\S]*?<\/assistant_citations>/giu, " ")
    .replace(
      /\[(?:assistant-quote-\d+|Image: [^\]]+|Attached image [^\]]+|Thread: [^\]]+)\]/giu,
      " ",
    )
    .replace(/```[\s\S]*?```/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

export const DEFAULT_THREAD_TOPIC_INSTRUCTIONS =
  "按用户想解决的具体问题或要交付的成果划分主题。排查原因、比较方案、补充条件、实施和验证同一个目标都归在一起。短追问和指代结合上下文理解，拿不准时优先沿用当前主题。回到早先的目标时复用原主题，即使中间隔了其他话题。只有独立的新目标才新建。用用户的语言写简短具体的标题，概括目标，不照抄提问；已有标题仍准确时保留。";
