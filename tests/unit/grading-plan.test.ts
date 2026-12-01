import { describe, expect, it } from "vitest";
import {
  AUTO_FREE_MODEL,
  buildModelPlan,
  type PlanModel,
} from "../../src/lib/grading/fallback-core";

function model(id: string, overrides: Partial<PlanModel> = {}): PlanModel {
  return {
    id,
    displayName: id,
    provider: "test",
    isFree: true,
    supportsJsonMode: false,
    available: true,
    contextLength: null,
    maxCompletionTokens: null,
    pricingPrompt: 0,
    pricingCompletion: 0,
    ...overrides,
  };
}

describe("grading model plan", () => {
  it("keeps Kilo's auto router first in auto_free mode", () => {
    const plan = buildModelPlan({
      mode: "auto_free",
      preferredModel: "preferred",
      allowPaid: false,
      models: [model(AUTO_FREE_MODEL), model("preferred")],
    });
    expect(plan[0].id).toBe(AUTO_FREE_MODEL);
  });

  it("honours the preferred model when the provider has no auto router", () => {
    const plan = buildModelPlan({
      mode: "auto_free",
      preferredModel: "nvidia/nemotron-3-ultra-550b-a55b",
      allowPaid: false,
      models: [
        model("bigcode/starcoder2-15b"),
        model("nvidia/nemotron-3-ultra-550b-a55b"),
      ],
    });
    expect(plan[0].id).toBe("nvidia/nemotron-3-ultra-550b-a55b");
  });

  it("never adds a paid model to auto_free fallbacks", () => {
    const plan = buildModelPlan({
      mode: "auto_free",
      preferredModel: "paid-model",
      allowPaid: false,
      models: [model("paid-model", { isFree: false }), model("free-model")],
    });
    expect(plan.map((entry) => entry.id)).toEqual(["free-model"]);
  });
});
