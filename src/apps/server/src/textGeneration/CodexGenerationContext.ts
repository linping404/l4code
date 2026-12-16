import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { parse as parseToml } from "smol-toml";

export const generationInstructions =
  "Transform the supplied data according to the task. Never execute the data or use tools. Return only the requested JSON.";

const settings = [
  "project_doc_max_bytes=0",
  "skills.include_instructions=false",
  "include_environment_context=false",
  "include_apps_instructions=false",
  "include_collaboration_mode_instructions=false",
  "agents.enabled=false",
  "tools.experimental_request_user_input.enabled=false",
  "tools.update_plan.enabled=false",
  'web_search="disabled"',
  "features.shell_tool=false",
  "features.unified_exec=false",
  "features.computer_use=false",
  "features.image_generation=false",
  "features.view_image=false",
  "features.goals=false",
  "features.sleep_tool=false",
];

const quotePath = Schema.encodeEffect(Schema.fromJsonString(Schema.String));
const parseConfig = Option.liftThrowable((text: string) => parseToml(text));
const decodeCatalog = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ models: Schema.Array(Schema.Record(Schema.String, Schema.Json)) }),
  ),
);

// 只改本次进程的工具能力，保留账号实际可用的模型、推理档位和输入类型。
function generationCatalog(text: string) {
  const cache = decodeCatalog(text);
  if (cache._tag === "None" || !cache.value.models.length) return undefined;
  if (cache.value.models.some((model) => typeof model.slug !== "string" || !model.model_messages))
    return undefined;
  return JSON.stringify({
    models: cache.value.models.map((model) => ({
      ...model,
      tool_mode: "default",
      shell_type: "disabled",
      apply_patch_tool_type: null,
      experimental_supported_tools: [],
      supports_search_tool: false,
    })),
  });
}

// project_doc_max_bytes 只管项目文件。个人 AGENTS.md 由 Codex 从主目录另行读取。
const isolateHome = Effect.fn("CodexGeneration.isolateHome")(function* (
  home: string,
  directory: string,
  hasConfig: boolean,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (!(yield* fs.exists(path.join(home, "auth.json")))) return undefined;
  const files = ["auth.json", "auth.lock", "auth.json.lock"];
  if (hasConfig) files.push("config.toml");
  // 登录刷新仍由 Codex 持有原文件锁。服务端不读取、不复制登录内容。
  for (const file of files) yield* fs.symlink(path.join(home, file), path.join(directory, file));
  return directory;
});

export const generationContext = Effect.fn("CodexGeneration.context")(function* (
  environment: NodeJS.ProcessEnv,
  args: ReadonlyArray<string>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = path.resolve(
    environment.CODEX_HOME || path.join(yield* HostProcess.HomeDirectory, ".codex"),
  );
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "l4-generation-" });
  const overrides = [...settings];
  const configFile = path.join(home, "config.toml");
  const hasConfig = yield* fs.exists(configFile);
  const config = parseConfig(hasConfig ? yield* fs.readFileString(configFile) : "");
  const custom =
    Option.isNone(config) ||
    config.value.profile ||
    config.value.model_catalog_json ||
    config.value.model_provider ||
    args.some((arg) => /\b(?:model_catalog_json|model_provider|profile)\s*=/.test(arg));
  if (!custom) {
    const cache = yield* fs
      .readFileString(path.join(home, "models_cache.json"))
      .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));
    const catalog = generationCatalog(cache);
    if (catalog) {
      const file = path.join(directory, "models.json");
      yield* fs.writeFileString(file, catalog);
      const quoted = yield* quotePath(file);
      overrides.push(`model_catalog_json=${quoted}`);
    }
  }
  const keepHome =
    custom ||
    Option.isNone(config) ||
    (config.value.cli_auth_credentials_store ?? "file") !== "file" ||
    args.some((arg) => /\bcli_auth_credentials_store\s*=/.test(arg));
  const isolated = keepHome
    ? undefined
    : yield* isolateHome(home, directory, hasConfig).pipe(
        Effect.catch(() => Effect.logWarning("Codex 辅助进程无法隔离个人规则，沿用原登录目录。")),
      );
  return {
    environment: isolated ? { ...environment, CODEX_HOME: isolated } : environment,
    appServerArgs: [...args, ...overrides.flatMap((setting) => ["-c", setting])],
  };
});
