import OpenAI from "openai";
import { describe, it, expect } from "vitest";
import { ExplainError } from "../explainer.ts";
import {
  MAX_OUTPUT_TOKENS,
  MODEL,
  buildExplainRequest,
  costOfUsage,
  createOpenAIExplainer,
  describeError,
  worstCaseCostUsd,
  type ResponsesClient,
} from "../openai.ts";

const CODE = "let a = 1;\nlet b = a + 1;";
const INPUT = { code: CODE, line: 2 };
const DATED_MODEL = `${MODEL}-2026-03-17`;

// Fakes for API responses. They hold only the fields this server reads.

function usage(input_tokens: number, output_tokens: number): OpenAI.Responses.ResponseUsage {
  return { input_tokens, output_tokens } as unknown as OpenAI.Responses.ResponseUsage;
}

function textOutput(...parts: Record<string, unknown>[]) {
  return [{ type: "message", role: "assistant", content: parts }];
}

function response(fields: Record<string, unknown> = {}): OpenAI.Responses.Response {
  const output = (fields.output as ReturnType<typeof textOutput>) ??
    textOutput({ type: "output_text", text: "It makes b one more than a." });
  // The SDK adds `output_text` by joining the text parts, so the fake does too.
  const output_text = output
    .flatMap((item) => item.content)
    .flatMap((part) => (part.type === "output_text" ? [part.text as string] : []))
    .join("");
  return {
    id: "resp_test",
    object: "response",
    model: DATED_MODEL,
    status: "completed",
    incomplete_details: null,
    usage: usage(1000, 500),
    ...fields,
    output,
    output_text,
  } as unknown as OpenAI.Responses.Response;
}

function fakeClient(result: OpenAI.Responses.Response | Error) {
  const requests: OpenAI.Responses.ResponseCreateParamsNonStreaming[] = [];
  const client: ResponsesClient = {
    responses: {
      create: async (params) => {
        requests.push(params);
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
  return { client, requests };
}

describe("buildExplainRequest", () => {
  it("fixes the model and limits on the server, and sends only the code and line", () => {
    const request = buildExplainRequest(INPUT, "visitor-123");

    expect(request.model).toBe(MODEL);
    expect(request.max_output_tokens).toBe(MAX_OUTPUT_TOKENS);
    expect(request.reasoning).toEqual({ effort: "low" });
    expect(request.store).toBe(false);
    expect(request.safety_identifier).toBe("visitor-123");
    expect(request.input).toEqual([
      {
        role: "user",
        content: "<code>\n1: let a = 1;\n2: let b = a + 1;\n</code>\n\nExplain line 2.",
      },
    ]);
  });
});

describe("costOfUsage", () => {
  it("prices input and output tokens, under the dated model name OpenAI reports", () => {
    // 1,000 × $0.75 + 500 × $4.50, per million tokens
    expect(costOfUsage(usage(1000, 500), DATED_MODEL)).toBeCloseTo(0.003);
    expect(costOfUsage(usage(1000, 500), MODEL)).toBeCloseTo(0.003);
  });

  it("assumes four times the highest known price for a model it doesn't know", () => {
    expect(costOfUsage(usage(1000, 500), "gpt-unknown")).toBeCloseTo(0.012);
  });

  it("is zero when the response reports no usage", () => {
    expect(costOfUsage(undefined, MODEL)).toBe(0);
  });
});

describe("worstCaseCostUsd", () => {
  it("is more than a typical answer costs, and grows with the code", () => {
    const typical = costOfUsage(usage(1000, 500), MODEL);
    const small = worstCaseCostUsd(INPUT, "visitor");
    const large = worstCaseCostUsd({ code: CODE.repeat(200), line: 2 }, "visitor");

    expect(small).toBeGreaterThan(typical);
    expect(large).toBeGreaterThan(small);
  });
});

describe("createOpenAIExplainer", () => {
  it("returns the explanation with its model, tokens and cost", async () => {
    const { client, requests } = fakeClient(response());
    const result = await createOpenAIExplainer(client).explain(INPUT, "visitor-123");

    expect(result).toEqual({
      text: "It makes b one more than a.",
      truncated: false,
      model: DATED_MODEL,
      inputTokens: 1000,
      outputTokens: 500,
      costUsd: expect.closeTo(0.003),
    });
    expect(requests).toEqual([buildExplainRequest(INPUT, "visitor-123")]);
  });

  it("flags an answer that ran out of tokens", async () => {
    const { client } = fakeClient(
      response({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }),
    );
    const result = await createOpenAIExplainer(client).explain(INPUT, "visitor");

    expect(result.truncated).toBe(true);
  });

  it("reports a refusal, with what it cost", async () => {
    const { client } = fakeClient(
      response({ output: textOutput({ type: "refusal", refusal: "I can't help with that." }) }),
    );

    await expect(createOpenAIExplainer(client).explain(INPUT, "visitor")).rejects.toMatchObject({
      status: 422,
      costUsd: expect.closeTo(0.003),
    });
  });

  it("reports an answer stopped by the content filter", async () => {
    const { client } = fakeClient(
      response({ status: "incomplete", incomplete_details: { reason: "content_filter" } }),
    );

    await expect(createOpenAIExplainer(client).explain(INPUT, "visitor")).rejects.toMatchObject({
      status: 422,
    });
  });

  it("reports an answer with no text, such as one that used every token on reasoning", async () => {
    const { client } = fakeClient(
      response({
        output: [],
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
      }),
    );

    await expect(createOpenAIExplainer(client).explain(INPUT, "visitor")).rejects.toMatchObject({
      status: 502,
    });
  });

  it.each([
    ["running out of credits", new OpenAI.RateLimitError(429, { code: "insufficient_quota" }, "quota", new Headers()), "AI help is paused for now."],
    ["a rate limit", new OpenAI.RateLimitError(429, { code: "rate_limit_exceeded" }, "slow down", new Headers()), "The AI is busy. Try again in a minute."],
    ["a server error", new OpenAI.InternalServerError(500, undefined, "oops", new Headers()), "The AI is busy. Try again in a minute."],
    ["a wrong API key", new OpenAI.AuthenticationError(401, undefined, "bad key", new Headers()), "AI help isn't set up on this server yet."],
    ["no network", new OpenAI.APIConnectionError({ message: "offline" }), "Couldn't reach the AI. Try again."],
    ["a bad request", new OpenAI.BadRequestError(400, undefined, "bad", new Headers()), "AI help isn't available right now."],
    ["anything else", new Error("boom"), "AI help isn't available right now."],
  ])("turns %s into a 503 with a short message", async (_case, error, message) => {
    const { client } = fakeClient(error);
    const failure = await createOpenAIExplainer(client)
      .explain(INPUT, "visitor")
      .catch((thrown: unknown) => thrown);

    expect(failure).toBeInstanceOf(ExplainError);
    expect(failure).toMatchObject({ status: 503, message, costUsd: 0 });
    expect((failure as ExplainError).cause).toBe(error);
  });
});

describe("describeError", () => {
  it("names the error, its HTTP status and its code", () => {
    const error = new OpenAI.RateLimitError(429, { code: "insufficient_quota" }, "quota", new Headers());
    expect(describeError(error)).toMatch(/^RateLimitError status=429 code=insufficient_quota: /);
  });

  it("says where the key goes when it's wrong", () => {
    const error = new OpenAI.AuthenticationError(401, undefined, "bad key", new Headers());
    expect(describeError(error)).toContain("OPENAI_API_KEY");
  });
});
