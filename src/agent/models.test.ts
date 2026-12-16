import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultAiModel, lowAllowanceNotice, modelForTurn, resolveAiModel } from "./models";

afterEach(() => vi.unstubAllEnvs());

describe("assistant model choice", () => {
  it("uses the business's choice, else ONE_AI_MODEL, else Best", () => {
    expect(resolveAiModel("claude-haiku-5-5")).toBe("claude-haiku-5-5");
    expect(resolveAiModel(null)).toBe("claude-opus-5-5");
    vi.stubEnv("ONE_AI_MODEL", "claude-sonnet-5-5");
    expect(defaultAiModel()).toBe("claude-sonnet-5-5");
    expect(resolveAiModel(undefined)).toBe("claude-sonnet-5-5");
  });
  it("ignores unknown or empty values", () => {
    vi.stubEnv("ONE_AI_MODEL", "");
    expect(defaultAiModel()).toBe("claude-opus-5-5");
    vi.stubEnv("ONE_AI_MODEL", "gpt-something");
    expect(defaultAiModel()).toBe("claude-opus-5-5");
    expect(resolveAiModel("claude-opus-4-1")).toBe("claude-opus-5-5");
  });
});

describe("low AI credit warning", () => {
  it("warns below a fifth of the allowance (at least 50 cents), once per allowance total", () => {
    expect(lowAllowanceNotice({ total: 5, left: 1.2 })).toBeNull();
    const n = lowAllowanceNotice({ total: 5, left: 0.8 })!;
    expect(n.key).toBe("ai-low:5.00");
    expect(n.message).toMatch(/\$0\.80 of \$5\.00 left/);
    // Same total, lower still: same key, so the notification isn't repeated.
    expect(lowAllowanceNotice({ total: 5, left: 0.1 })!.key).toBe(n.key);
    // More credit bought: a new total warns again when it runs low.
    expect(lowAllowanceNotice({ total: 25, left: 3 })!.key).toBe("ai-low:25.00");
    // Small allowances still warn at 50 cents.
    expect(lowAllowanceNotice({ total: 1, left: 0.4 })).not.toBeNull();
    expect(lowAllowanceNotice({ total: 0, left: 0 })).toBeNull();
  });
});

describe("model for a new app's first build", () => {
  const now = new Date("2026-12-14T18:00:00Z");
  it("uses Balanced instead of Fast on the business's first day", () => {
    vi.stubEnv("ONE_AI_MODEL", "claude-haiku-5-5");
    expect(modelForTurn(null, "2026-12-14T17:00:00Z", now)).toBe("claude-sonnet-5-5");
    expect(modelForTurn(undefined, "2026-12-13T18:30:00Z", now)).toBe("claude-sonnet-5-5");
  });
  it("goes back to the default after the first day, or when the age is unknown", () => {
    vi.stubEnv("ONE_AI_MODEL", "claude-haiku-5-5");
    expect(modelForTurn(null, "2026-12-13T17:00:00Z", now)).toBe("claude-haiku-5-5");
    expect(modelForTurn(null, null, now)).toBe("claude-haiku-5-5");
    expect(modelForTurn(null, "not a date", now)).toBe("claude-haiku-5-5");
  });
  it("never lowers a stronger default or overrides the business's own choice", () => {
    vi.stubEnv("ONE_AI_MODEL", "claude-opus-5-5");
    expect(modelForTurn(null, "2026-12-14T17:00:00Z", now)).toBe("claude-opus-5-5");
    vi.stubEnv("ONE_AI_MODEL", "claude-haiku-5-5");
    expect(modelForTurn("claude-haiku-5-5", "2026-12-14T17:00:00Z", now)).toBe("claude-haiku-5-5");
  });
});
