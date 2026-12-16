// oxlint-disable effecttsgo/node-builtin-import -- 验证 DSH 的压缩文件布局。
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as FileSystem from "effect/FileSystem";
import * as NodePath from "node:path";

import * as NodeZlib from "node:zlib";
import * as Effect from "effect/Effect";
import { it, expect } from "@effect/vitest";
import { beginDshTiming, dshOutputTiming } from "./dshTiming.ts";

const cwd = NodePath.resolve(NodePath.parse(process.cwd()).root, "studio");
const event = (type: string, time: number, step: number, data: Record<string, unknown> = {}) => ({
  type,
  time,
  data: { turn: 2, step, ...data },
});
const message = {
  usage: { outputTokens: 210 },
  stream: [{ type: "reasoning-chunks", time0: 3000, dt: [500], texts: ["", "思考"] }],
};
const log = [
  { id: "session-test", cwd, delegationDepth: 0 },
  event("step/start", 1, 0),
  event("assistant/message", 1001, 0, {
    ...message,
    stream: [{ type: "chunk", time: 50, chunk: { type: "text-delta", text: "旧" } }],
  }),
  event("step/start", 1200, 1),
  event("assistant/message", 6500, 1, message),
  event("step/start", 12000, 2),
  event("assistant/message", 14000, 2, {
    ...message,
    stream: [{ type: "chunk", time: 13000, chunk: { type: "text-delta", text: "新" } }],
  }),
]
  .map((x) => JSON.stringify(x))
  .join("\n");

it("checks session, cwd, step and turn boundaries before using DSH stream time", () => {
  expect(dshOutputTiming(log, "other", cwd, 1100, 15000)).toBeUndefined();
  expect(dshOutputTiming(log, "session-test", "other", 1100, 15000)).toBeUndefined();
  expect(dshOutputTiming(log, "session-test", cwd, 1201, 11999)).toBeUndefined();
  expect(dshOutputTiming(log, "session-test", cwd, 1100, 15000)).toEqual({
    outputTokens: 420,
    durationMs: 4000,
    estimated: false,
  });
});

it.effect("reads one compressed DSH session and skips corrupt logs", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "dsh-timing-" });
    const folder = NodePath.join(
      home,
      "sessions",
      "--" + cwd.replace(/[\\/:]+/g, "-").replace(/^-+/, "") + "--",
      "session-test",
    );
    yield* fs.makeDirectory(folder, { recursive: true });
    const filename = NodePath.join(folder, "session.v4.jsonl.zstd");
    yield* fs.writeFile(filename, NodeZlib.zstdCompressSync(log));
    const read = yield* beginDshTiming(home)({ sessionId: "session-test", cwd, startedAtMs: 1100 });
    if (!read) throw new Error("missing reader");
    const usage = {
      usageScope: "main_agent",
      usageStatus: "unavailable",
      hasSubagents: false,
    } as const;
    expect(yield* read(usage, 15000)).toEqual({
      outputTokens: 420,
      durationMs: 4000,
      estimated: false,
    });
    yield* fs.writeFileString(filename, "broken");
    expect(yield* read(usage, 15000)).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);
