import { describe, expect, it } from "vitest";
import {
  runModelFallback,
  type PlanModel,
} from "../../src/lib/grading/fallback-core";

function model(id: string): PlanModel {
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
  };
}

describe("runModelFallback auth handling", () => {
  it("skips a model that rejects its key and tries the next one", async () => {
    const tried: string[] = [];
    const result = await runModelFallback<string>({
      plan: [model("bad-model"), model("good-model")],
      attempt: async (entry) => {
        tried.push(entry.id);
        if (entry.id === "bad-model") {
          return {
            ok: false,
            error: { code: "auth", message: "Missing issuer" },
          };
        }
        return { ok: true, value: "graded" };
      },
    });

    expect(tried).toEqual(["bad-model", "good-model"]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.model.id).toBe("good-model");
  });

  it("reports a fatal failure when every model rejects the key", async () => {
    const result = await runModelFallback<string>({
      plan: [model("bad-1"), model("bad-2")],
      attempt: async () => ({
        ok: false,
        error: { code: "auth", message: "Missing issuer" },
      }),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("fatal");
      expect(result.error.code).toBe("auth");
    }
  });
});
