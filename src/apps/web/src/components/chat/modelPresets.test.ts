import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { describe, expect, it } from "vite-plus/test";
import { modelPresetFixture } from "../../../test/modelPresetFixture";
import {
  availableModelPresets,
  modelPresetDirection,
  presetModelSelection,
  stepModelPreset,
} from "./modelPresets";

const { first, second, model, low, high, third, input } = modelPresetFixture;

describe("model presets", () => {
  it("cycles both ways across instances and preserves same-model options without leaking them to another instance", () => {
    const steps = availableModelPresets(input);
    const initial: ModelSelection = {
      instanceId: first,
      model,
      options: [{ id: "fastMode", value: true }],
    };
    const up = stepModelPreset(steps, initial, 1)!;
    expect(up.preset).toEqual(high);
    const middle = presetModelSelection(up, initial);
    expect(middle.options).toEqual([...initial.options!, high.effort]);
    const next = stepModelPreset(steps, middle, 1)!;
    expect(next.preset).toEqual(third);
    const last = presetModelSelection(next, middle);
    expect(last.options).toEqual([third.effort]);
    expect(stepModelPreset(steps, last, 1)?.preset).toEqual(low);
    expect(stepModelPreset(steps, initial, -1)?.preset).toEqual(third);
  });

  it("skips expired reasoning levels, disabled entries, duplicates, and targets unsupported by the active thread", () => {
    const steps = availableModelPresets({
      ...input,
      presets: [
        low,
        { ...low, id: "duplicate" },
        { ...high, enabled: false },
        { ...high, effort: { id: "effort", value: "retired" } },
        third,
      ],
      disabledReason: (id) => (id === second ? "handoff unavailable" : null),
    });
    expect(steps.map((entry) => entry.preset)).toEqual([low]);
  });

  it("only handles the configured shortcut outside composition", () => {
    const key = {
      key: "ArrowRight",
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      isComposing: false,
      defaultPrevented: false,
    };
    expect(modelPresetDirection(key, "ctrl")).toBe(1);
    expect(modelPresetDirection(key, "off")).toBeNull();
    expect(modelPresetDirection({ ...key, isComposing: true }, "ctrl")).toBeNull();
    expect(modelPresetDirection({ ...key, shiftKey: true }, "ctrl")).toBeNull();
    expect(modelPresetDirection({ ...key, key: "ArrowLeft", altKey: true }, "ctrl-alt")).toBe(-1);
  });
});
