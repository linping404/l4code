// 推理强度可能叠在路由名之后。只对查价名依次去掉这两层，保留实际执行的模型名。
export function antigravityRateModel(model: string): string {
  if (model === "gemini-3-flash-b") return "gemini-3.5-flash";
  const name = model.startsWith("gemini-") ? model.replace(/-(?:h|b)$/, "") : model;
  const route = name.replace(/-(?:extra-low|low|medium|high|xhigh)$/, "");
  if (/^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/.test(route)) return "gemini-3.5-flash";
  if (route === "gemini-3.7-flash-safety-le") return "gemini-3.7-flash";
  if (route === "gemini-pro-orchestrator-neon") return "gemini-4-neon";
  if (route === "gemini-pro-orchestrator-argon" || route === "gemini-pro-orchestrator-g1-pro")
    return "gemini-4-argon";
  if (route === "gemini-pro-orchestrator") return "gemini-4-carbon";
  const base = route.replace(/-(?:tiered|control|thinking|agent|orchestrator|trial|n|r)$/, "");
  return base === "gemini-3-flash" ? "gemini-3-flash-preview" : base;
}
