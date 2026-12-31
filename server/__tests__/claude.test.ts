import Anthropic from "@anthropic-ai/sdk";
import { describe, it, expect } from "vitest";
import { ExplainError } from "../explainer.ts";
import {
  MAX_OUTPUT_TOKENS,
  MODEL,
  buildExplainRequest,
  costOfUsage,
  createClaudeExplainer,
  describeError,
  worstCaseCostUsd,
  type MessagesClient,
} from "../claude.ts";

const CODE = "let a = 1;\nlet b = a + 1;";
const INPUT = { code: CODE, line: 2 };

// Fakes for API responses. They hold only the fields this server reads.

function usage(counts: Record<string, unknown>): Anthropic.Beta.BetaUsage {
  return {
    input_tokens: 0,
    output_tokens: 0,
    cache_creation_input_tokens: null,
    cache_read_input_tokens: null,
    iterations: null,
    ...counts,
  } as unknown as Anthropic.Beta.BetaUsage;
}

function message(fields: Record<string, unknown> = {}): Anthropic.Beta.BetaMessage {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: MODEL,
    content: [{ type: "text", text: "It makes b one more than a." }],
    stop_reason: "end_turn",
    usage: usage({ input_tokens: 1000, output_tokens: 500 }),
    ...fields,
  } as unknown as Anthropic.Beta.BetaMessage;
}

function fakeClient(result: Anthropic.Beta.BetaMessage | Error) {
  const requests: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  const client: MessagesClient = {
    beta: {
      messages: {
        create: async (params) => {
          requests.push(params);
          if (result instanceof Error) throw result;
          return result;
        },
      },
    },
  };
  return { client, requests };
}

describe("buildExplainRequest", () => {
  it("fixes the model and limits on the server, and sends only the code and line", () => {
    const request = buildExplainRequest(INPUT, "visitor-123");

    expect(request.model).toBe(MODEL);
    expect(request.max_tokens).toBe(MAX_OUTPUT_TOKENS);
    expect(request.output_config).toEqual({ effort: "medium" });
    expect(request.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(request.fallbacks).toBe("default");
    expect(request.metadata).toEqual({ user_id: "visitor-123" });
    expect(request.messages).toEqual([
      {
        role: "user",
        content: "<code>\n1: let a = 1;\n2: let b = a + 1;\n</code>\n\nExplain line 2.",
      },
    ]);
  });
});

describe("costOfUsage", () => {
  it("prices input and output tokens", () => {
    // 1,000 × $4 + 500 × $20, per million tokens
    expect(costOfUsage(usage({ input_tokens: 1000, output_tokens: 500 }), MODEL)).toBeCloseTo(0.014);
  });

  it("adds up every attempt, each at its own model's price, when a fallback ran", () => {
    const attempts = usage({
      input_tokens: 1000,
      output_tokens: 400,
      iterations: [
        { type: "message", model: MODEL, input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 1000, output_tokens: 400, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      ],
    });
    // $0.006 on Claude Opus 5.5, then $0.015 on Claude Opus 4.8
    expect(costOfUsage(attempts, MODEL)).toBeCloseTo(0.021);
  });

  it("assumes the highest known price for a model it doesn't know", () => {
    const counts = usage({ input_tokens: 1000, output_tokens: 500 });
    expect(costOfUsage(counts, "claude-unknown")).toBeCloseTo(0.0175);
  });
});

describe("worstCaseCostUsd", () => {
  it("is more than a typical answer costs, and grows with the code", () => {
    const typical = costOfUsage(usage({ input_tokens: 1000, output_tokens: 500 }), MODEL);
    const small = worstCaseCostUsd(INPUT, "visitor");
    const large = worstCaseCostUsd({ code: CODE.repeat(200), line: 2 }, "visitor");

    expect(small).toBeGreaterThan(typical);
    expect(large).toBeGreaterThan(small);
  });
});

describe("createClaudeExplainer", () => {
  it("returns the explanation with its model, tokens and cost", async () => {
    const { client, requests } = fakeClient(message());
    const result = await createClaudeExplainer(client).explain(INPUT, "visitor-123");

    expect(result).toEqual({
      text: "It makes b one more than a.",
      truncated: false,
      model: MODEL,
      inputTokens: 1000,
      outputTokens: 500,
      costUsd: expect.closeTo(0.014),
    });
    expect(requests).toEqual([buildExplainRequest(INPUT, "visitor-123")]);
  });

  it("joins the text blocks and skips thinking", async () => {
    const content = [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: "First part. " },
      { type: "text", text: "Second part." },
    ];
    const { client } = fakeClient(message({ content }));
    const result = await createClaudeExplainer(client).explain(INPUT, "visitor");

    expect(result.text).toBe("First part. Second part.");
  });

  it("flags an answer that ran out of tokens", async () => {
    const { client } = fakeClient(message({ stop_reason: "max_tokens" }));
    const result = await createClaudeExplainer(client).explain(INPUT, "visitor");

    expect(result.truncated).toBe(true);
  });

  it("reports a refusal, with what it cost", async () => {
    const { client } = fakeClient(message({ stop_reason: "refusal", content: [] }));

    await expect(createClaudeExplainer(client).explain(INPUT, "visitor")).rejects.toMatchObject({
      status: 422,
      message: "Claude declined to explain this code.",
      costUsd: expect.closeTo(0.014),
    });
  });

  it("reports an answer with no text", async () => {
    const { client } = fakeClient(message({ content: [] }));

    await expect(createClaudeExplainer(client).explain(INPUT, "visitor")).rejects.toMatchObject({
      status: 502,
    });
  });

  it.each([
    ["the tier's monthly spend cap", new Anthropic.EnforcedSpendLimitReachedError(429, undefined, "cap", new Headers()), "AI help is paused until next month."],
    ["a rate limit", new Anthropic.RateLimitError(429, undefined, "slow down", new Headers()), "Claude is busy. Try again in a minute."],
    ["an overload", new Anthropic.OverloadedError(529, undefined, "overloaded", new Headers()), "Claude is busy. Try again in a minute."],
    ["missing credentials", new Anthropic.CredentialsError("no credentials"), "AI help isn't set up on this server yet."],
    ["a wrong API key", new Anthropic.AuthenticationError(401, undefined, "bad key", new Headers()), "AI help isn't set up on this server yet."],
    ["no network", new Anthropic.APIConnectionError({ message: "offline" }), "Couldn't reach Claude. Try again."],
    ["a spend limit set in the Console", new Anthropic.BadRequestError(400, undefined, "limit", new Headers()), "AI help isn't available right now."],
    ["anything else", new Error("boom"), "AI help isn't available right now."],
  ])("turns %s into a 503 with a short message", async (_case, error, message) => {
    const { client } = fakeClient(error);
    const failure = await createClaudeExplainer(client)
      .explain(INPUT, "visitor")
      .catch((thrown: unknown) => thrown);

    expect(failure).toBeInstanceOf(ExplainError);
    expect(failure).toMatchObject({ status: 503, message, costUsd: 0 });
    expect((failure as ExplainError).cause).toBe(error);
  });
});

describe("describeError", () => {
  it("names the error and its HTTP status", () => {
    const error = new Anthropic.RateLimitError(429, undefined, "slow down", new Headers());
    expect(describeError(error)).toMatch(/^RateLimitError status=429: /);
  });

  it("says how to sign in when credentials are missing", () => {
    expect(describeError(new Anthropic.CredentialsError("no credentials"))).toContain("ant auth login");
  });
});
