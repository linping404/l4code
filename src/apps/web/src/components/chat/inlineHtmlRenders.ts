import { htmlRenderMarker } from "@t3tools/shared/htmlRender";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import { markdownHtmlComments } from "../../markdown/wordsHast";
import type { ChatMessage } from "../../types";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import { REFERENCE_DEFINITION_PATTERN } from "@t3tools/shared/markdownStreamBlocks";

type VisualRow = Extract<MessagesTimelineRow, { kind: "html-render" }>;
type Marker = { start: number; end: number; value: string };
const markerCache = new WeakMap<ChatMessage, Marker[]>();

function markers(message: ChatMessage, text: string) {
  if (!text.includes("<!--t3-visual:")) return [];
  const cached = markerCache.get(message);
  if (cached && text === message.text) return cached;
  // 只认 Markdown 正文中独占一行的注释，代码示例仍按原文显示。
  const found: Marker[] = [];
  for (const { start, end } of markdownHtmlComments(text)) {
    const value = text.slice(start, end);
    if (
      /^<!--t3-visual:[\w.-]{1,12}-->$/.test(value) &&
      !text.slice(text.lastIndexOf("\n", start) + 1, start).trim() &&
      /^[ \t]*(?:\r?\n|$)/.test(text.slice(end))
    ) {
      found.push({ start, end, value });
    }
  }
  if (!message.streaming && text === message.text) markerCache.set(message, found);
  return found;
}

export function placeHtmlRenders(rows: MessagesTimelineRow[], pendingRunId: RunId | null) {
  const available = new Map<RunId, Map<string, VisualRow>>();
  const hidden = new Set<VisualRow>();
  for (const [index, row] of rows.entries()) {
    if (row.kind === "html-render" && row.runId != null) {
      const renders = available.get(row.runId) ?? new Map<string, VisualRow>();
      renders.set(htmlRenderMarker(row.htmlRender.attachmentId), row);
      available.set(row.runId, renders);
      // 模型还在生成时等待引用，避免图先出现在顶部又跳入正文。
      if (row.runId === pendingRunId) hidden.add(row);
    }
    if (row.kind !== "message" || row.message.role !== "assistant" || !row.message.runId) continue;
    const renders = available.get(row.message.runId);
    if (!renders?.size) continue;
    // 流式增量直接到达消息组件，不一定触发时间线重算。
    // 跨段链接和脚注需要整篇 Markdown 解析，保留独立图示。
    if (
      row.message.text.includes("<!--t3-visual:") &&
      REFERENCE_DEFINITION_PATTERN.test(row.message.text)
    )
      continue;
    const selected =
      row.message.streaming && row.message.runId === pendingRunId
        ? Array.from(renders.values())
        : markers(row.message, row.message.text).flatMap(({ value }) => {
            const render = renders.get(value);
            if (!render) return [];
            renders.delete(value);
            return [render];
          });
    if (selected.length === 0) continue;
    rows[index] = { ...row, inlineHtml: selected };
    for (const render of selected) hidden.add(render);
  }
  return hidden.size ? rows.filter((row) => row.kind !== "html-render" || !hidden.has(row)) : rows;
}

export function assistantBlocks(message: ChatMessage, text: string, visuals: readonly VisualRow[]) {
  const remaining = new Map(
    visuals.map((row) => [htmlRenderMarker(row.htmlRender.attachmentId), row]),
  );
  const blocks: (string | VisualRow)[] = [];
  let offset = 0;
  for (const { start, end, value } of markers(message, text)) {
    const visual = remaining.get(value);
    const before = text.slice(offset, start);
    if (before.trim()) blocks.push(before);
    if (visual) blocks.push(visual);
    remaining.delete(value);
    offset = end;
  }
  const after = text.slice(offset);
  if (after.trim()) blocks.push(after);
  return blocks;
}

export function assistantProse(message: ChatMessage) {
  const ranges = markers(message, message.text);
  if (!ranges.length) return message;
  let text = "";
  let offset = 0;
  for (const { start, end } of ranges) {
    text += message.text.slice(offset, start);
    offset = end;
  }
  return { ...message, text: (text + message.text.slice(offset)).trim() };
}
