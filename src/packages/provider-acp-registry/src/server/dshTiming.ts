// oxlint-disable effecttsgo/node-builtin-import -- DSH 在本机按会话写入 Zstandard 压缩的事件日志。
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeUtil from "node:util";
import * as NodeZlib from "node:zlib";
import * as Effect from "effect/Effect";
import type { AcpAdapterV2Flavor } from "@t3tools/provider-acp/server/adapter";
import { requestTiming, sumOutputTimings, type OutputTiming } from "@t3tools/shared/outputTiming";

const decompress = NodeUtil.promisify(NodeZlib.zstdDecompress);
const MAX_BYTES = 32 * 1024 * 1024;
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

// DSH 的首个增量可能是思考、文字或工具参数。压缩块用 time0 和相邻时间差编码。
function firstToken(stream: readonly unknown[]) {
  for (const record of stream) {
    if (!object(record)) return undefined;
    if (record.type === "chunk") {
      const chunk = record.chunk;
      if (!object(chunk) || !integer(record.time)) return undefined;
      if (
        ((chunk.type === "text-delta" || chunk.type === "reasoning-delta") && chunk.text) ||
        (chunk.type === "tool-call-delta" && (chunk.argumentsDelta || chunk.name !== undefined))
      )
        return record.time;
      continue;
    }
    const tool = record.type === "tool-call-chunks";
    if (!tool && record.type !== "text-chunks" && record.type !== "reasoning-chunks") continue;
    const parts = tool ? record.args : record.texts;
    if (!integer(record.time0) || !Array.isArray(parts) || !Array.isArray(record.dt))
      return undefined;
    if (tool && record.name !== undefined) return record.time0;
    let time = record.time0;
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        const delta: unknown = record.dt[i - 1];
        if (!integer(delta)) return undefined;
        time += delta;
      }
      if (typeof parts[i] === "string" && parts[i].length) return time;
    }
  }
  return undefined;
}

export function dshOutputTiming(
  log: string,
  sessionId: string,
  cwd: string,
  start: number,
  end: number,
) {
  const lines = log.trimEnd().split("\n");
  const header: unknown = JSON.parse(lines[0] ?? "");
  if (
    !object(header) ||
    header.id !== sessionId ||
    header.cwd !== cwd ||
    header.delegationDepth !== 0
  )
    return undefined;
  const samples: OutputTiming[] = [];
  let step: { turn: number; step: number; at: number } | undefined;
  let lastTurn = -1,
    lastStep = -1;
  for (const line of lines.slice(1)) {
    if (
      !line.includes('"step/start"') &&
      !line.includes('"assistant/message"') &&
      !line.includes('"assistant/attempt"')
    )
      continue;
    const event: unknown = JSON.parse(line);
    if (
      !object(event) ||
      !integer(event.time) ||
      event.time < start ||
      event.time > end ||
      !object(event.data)
    )
      continue;
    const data = event.data;
    if (!integer(data.turn) || !integer(data.step)) continue;
    if (event.type === "step/start") {
      if (data.turn < lastTurn || (data.turn === lastTurn && data.step <= lastStep))
        return undefined;
      lastTurn = data.turn;
      lastStep = data.step;
      step = { turn: data.turn, step: data.step, at: event.time };
    } else if (step && data.turn === step.turn && data.step === step.step) {
      if (event.type === "assistant/attempt") {
        step = undefined;
        continue;
      }
      if (event.type !== "assistant/message") continue;
      const first = Array.isArray(data.stream) ? firstToken(data.stream) : undefined;
      if (
        first !== undefined &&
        first >= step.at &&
        object(data.usage) &&
        integer(data.usage.outputTokens)
      ) {
        const sample = requestTiming(data.usage.outputTokens, event.time - first, false);
        if (sample) samples.push(sample);
      }
      step = undefined;
    }
  }
  return sumOutputTimings(samples);
}

async function readLog(home: string, sessionId: string, cwd: string) {
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId) ||
    !NodePath.isAbsolute(home) ||
    !NodePath.isAbsolute(cwd)
  )
    return undefined;
  // 按 DSH 的 projectKey 定位，避免扫描其他项目和会话。
  const slug =
    cwd
      .replace(/[\\/:]+/g, "-")
      .replace(
        /[^A-Za-z0-9._-]/g,
        (c) => "~" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0"),
      )
      .replace(/^-+/, "") || "root";
  const root = await NodeFSP.realpath(NodePath.join(home, "sessions"));
  const dir = NodePath.join(root, "--" + slug.slice(0, 251) + "--", sessionId);
  if ((await NodeFSP.realpath(dir)) !== dir) return undefined;
  const names = (await NodeFSP.readdir(dir)).filter((name) =>
    /^session\.v\d+\.jsonl(?:\.zstd)?$/.test(name),
  );
  if (names.length !== 1) return undefined;
  const filename = NodePath.join(dir, names[0]!);
  const stat = await NodeFSP.lstat(filename);
  if (!stat.isFile() || stat.size > MAX_BYTES || (await NodeFSP.realpath(filename)) !== filename)
    return undefined;
  const bytes = await NodeFSP.readFile(filename);
  return (
    filename.endsWith(".zstd") ? await decompress(bytes, { maxOutputLength: MAX_BYTES }) : bytes
  ).toString("utf8");
}

export const beginDshTiming =
  (
    home = NodePath.join(NodeOS.homedir(), ".dsh"),
  ): NonNullable<AcpAdapterV2Flavor["beginOutputTiming"]> =>
  ({ sessionId, cwd, startedAtMs }) =>
    Effect.succeed((_usage, end: number) =>
      Effect.tryPromise({
        try: async () => {
          const log = await readLog(home, sessionId, cwd);
          return log ? dshOutputTiming(log, sessionId, cwd, startedAtMs, end) : undefined;
        },
        catch: () => "DshTimingUnavailable" as const,
      }).pipe(Effect.orElseSucceed(() => undefined)),
    );
