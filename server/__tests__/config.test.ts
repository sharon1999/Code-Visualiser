import { describe, it, expect } from "vitest";
import { loadConfig } from "../config.ts";

describe("loadConfig", () => {
  it("uses Claude unless AI_PROVIDER says otherwise", () => {
    expect(loadConfig({}).provider).toBe("anthropic");
    expect(loadConfig({ AI_PROVIDER: "openai" }).provider).toBe("openai");
    expect(loadConfig({ AI_PROVIDER: " OpenAI " }).provider).toBe("openai");
  });

  it("refuses a provider it doesn't know", () => {
    expect(() => loadConfig({ AI_PROVIDER: "gemini" })).toThrow(/AI_PROVIDER/);
  });
});
