import * as NodePath from "@effect/platform-node/NodePath";
import { assert, it } from "@effect/vitest";
import * as CodexClient from "effect-codex-app-server/client";
import * as CodexReplay from "effect-codex-app-server/replay";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";

import { archiveCodexIfUnchanged } from "./CodexL4Archive.ts";

const codexHome = "C:\\synthetic-codex-home";
const threadId = "thread";
const lastTurnId = "last-turn";
const updatedAt = 1782622440;
const archivedAt = "2026-07-01T00:00:00.000Z";

it.effect.each([
  "ready",
  "different-home",
  "already-archived",
  "active",
  "external-update",
  "different-turn",
  "turn-in-progress",
  "reopened-l4",
  "writer-locked",
] as const)("archives only the unchanged and idle Codex thread (%s)", (scenario) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const entries: Array<CodexReplay.CodexAppServerReplayEntry> = [];
    if (scenario !== "different-home") {
      entries.push(
        {
          type: "expect_outbound",
          frame: {
            id: 1,
            method: "thread/read",
            params: { threadId, includeTurns: false },
          },
        },
        {
          type: "emit_inbound",
          frame: {
            id: 1,
            result: {
              thread: {
                id: threadId,
                sessionId: threadId,
                path: path.join(
                  codexHome,
                  scenario === "already-archived" ? "archived_sessions" : "sessions",
                  "rollout-test.jsonl",
                ),
                cwd: codexHome,
                preview: "",
                ephemeral: false,
                modelProvider: "openai",
                cliVersion: "0.177.4",
                source: "vscode",
                status:
                  scenario === "active"
                    ? { type: "active", activeFlags: ["waitingOnApproval"] }
                    : { type: "notLoaded" },
                createdAt: updatedAt,
                updatedAt,
                recencyAt: scenario === "external-update" ? updatedAt + 864_000 : updatedAt,
                projectId: null,
                turns: [],
              },
            },
          },
        },
      );
    }
    if (
      ["ready", "different-turn", "turn-in-progress", "reopened-l4", "writer-locked"].includes(
        scenario,
      )
    ) {
      entries.push(
        {
          type: "expect_outbound",
          frame: {
            id: 2,
            method: "thread/turns/list",
            params: { threadId, limit: 1, sortDirection: "desc", itemsView: "summary" },
          },
        },
        {
          type: "emit_inbound",
          frame: {
            id: 2,
            result: {
              data: [
                {
                  id: scenario === "different-turn" ? "newer-turn" : lastTurnId,
                  items: [],
                  status: scenario === "turn-in-progress" ? "inProgress" : "completed",
                  error: null,
                },
              ],
            },
          },
        },
      );
    }
    if (scenario === "ready" || scenario === "writer-locked") {
      entries.push(
        {
          type: "expect_outbound",
          frame: { id: 3, method: "thread/archive", params: { threadId } },
        },
        {
          type: "emit_inbound",
          frame:
            scenario === "ready"
              ? { id: 3, result: {} }
              : {
                  id: 3,
                  error: { code: -32600, message: "thread thread already has an active writer" },
                },
        },
      );
    }
    const driver = yield* CodexReplay.makeReplayDriver({
      provider: "codex",
      protocol: "codex.app-server",
      version: "test",
      scenario,
      entries,
    });
    const context = yield* Layer.build(CodexReplay.layerReplayWithDriver(driver));
    const client = yield* CodexClient.CodexAppServerClient.pipe(Effect.provide(context));
    const archive = archiveCodexIfUnchanged(
      client,
      {
        nativeId: threadId,
        actualHome: "\\\\?\\" + codexHome,
        expectedHome: scenario === "different-home" ? path.join(codexHome, "other") : codexHome,
        sharedHome: codexHome,
        lastTurnId,
        archivedAt,
      },
      Effect.succeed(scenario !== "reopened-l4"),
    );
    if (scenario === "writer-locked") {
      assert.include((yield* archive.pipe(Effect.flip)).message, "already has an active writer");
    } else {
      yield* archive;
    }
    assert.deepEqual(yield* Ref.get(driver.state), { cursor: entries.length, failure: null });
  }).pipe(Effect.scoped, Effect.provide(NodePath.layerWin32)),
);
