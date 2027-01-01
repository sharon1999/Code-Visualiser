import OpenAI from "openai";
import { describe, it, expect } from "vitest";
import {
  buildRequest,
  classifyError,
  createOpenAIAdapter,
  errorDetails,
  readResponse,
  type ResponsesClient,
} from "../openai.ts";
import { createExplainer } from "../provider.ts";
import { PROVIDER_SETTINGS } from "../settings.ts";

const SETTINGS = PROVIDER_SETTINGS.openai;
const PROMPT = { system: "Be a tutor.", user: "Explain line 2." };
const DATED_MODEL = `${SETTINGS.model}-2026-03-17`;

// Fakes for API responses. They hold only the fields this adapter reads.

function textOutput(...parts: Record<string, unknown>[]) {
  return [{ type: "message", role: "assistant", content: parts }];
}

function response(fields: Record<string, unknown> = {}): OpenAI.Responses.Response {
  const output =
    (fields.output as ReturnType<typeof textOutput>) ??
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
    usage: { input_tokens: 1000, output_tokens: 500 },
    ...fields,
    output,
    output_text,
  } as unknown as OpenAI.Responses.Response;
}

describe("buildRequest", () => {
  it("takes the model, limit and effort from settings, and doesn't store the request", () => {
    expect(buildRequest(PROMPT, SETTINGS, "visitor-123")).toEqual({
      model: SETTINGS.model,
      max_output_tokens: SETTINGS.maxOutputTokens,
      reasoning: { effort: SETTINGS.effort },
      store: false,
      safety_identifier: "visitor-123",
      instructions: "Be a tutor.",
      input: [{ role: "user", content: "Explain line 2." }],
    });
  });
});

describe("readResponse", () => {
  it("reads the text, the model and one attempt", () => {
    expect(readResponse(response())).toEqual({
      text: "It makes b one more than a.",
      stop: "done",
      model: DATED_MODEL,
      attempts: [{ model: DATED_MODEL, inputTokens: 1000, outputTokens: 500 }],
    });
  });

  it("flags an answer that ran out of tokens", () => {
    const incomplete = response({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } });
    expect(readResponse(incomplete).stop).toBe("truncated");
  });

  it("flags a refusal", () => {
    const refusal = response({ output: textOutput({ type: "refusal", refusal: "I can't help with that." }) });
    expect(readResponse(refusal).stop).toBe("refused");
  });

  it("flags an answer stopped by the content filter", () => {
    const filtered = response({ status: "incomplete", incomplete_details: { reason: "content_filter" } });
    expect(readResponse(filtered).stop).toBe("refused");
  });

  it("reports no attempts when the response has no usage", () => {
    expect(readResponse(response({ usage: undefined })).attempts).toEqual([]);
  });
});

describe("classifyError", () => {
  it.each([
    ["running out of credits", new OpenAI.RateLimitError(429, { code: "insufficient_quota" }, "quota", new Headers()), "out-of-credits"],
    ["a rate limit", new OpenAI.RateLimitError(429, { code: "rate_limit_exceeded" }, "slow down", new Headers()), "busy"],
    ["a server error", new OpenAI.InternalServerError(500, undefined, "oops", new Headers()), "busy"],
    ["a wrong API key", new OpenAI.AuthenticationError(401, undefined, "bad key", new Headers()), "not-set-up"],
    ["no network", new OpenAI.APIConnectionError({ message: "offline" }), "unreachable"],
    ["a bad request", new OpenAI.BadRequestError(400, undefined, "bad", new Headers()), "other"],
    ["anything else", new Error("boom"), "other"],
  ])("treats %s as %s", (_case, error, kind) => {
    expect(classifyError(error)).toBe(kind);
  });
});

describe("errorDetails", () => {
  it("gives the HTTP status and OpenAI's error code", () => {
    const error = new OpenAI.RateLimitError(429, { code: "insufficient_quota" }, "quota", new Headers());
    expect(errorDetails(error)).toMatchObject({ status: 429, code: "insufficient_quota" });
  });

  it("says where the key goes when it's wrong", () => {
    const error = new OpenAI.AuthenticationError(401, undefined, "bad key", new Headers());
    expect(errorDetails(error)?.hint).toContain("OPENAI_API_KEY");
  });

  it("knows nothing about errors from elsewhere", () => {
    expect(errorDetails(new Error("boom"))).toBeNull();
  });
});

/** A fake client: create() returns the response; stream() sends its text as delta events first. */
function fakeClient(pieces: string[] = ["It makes b ", "one more than a."]) {
  const streamCalls: { params: unknown; signal?: AbortSignal }[] = [];
  const client: ResponsesClient = {
    responses: {
      create: async () => response(),
      stream: (params, options) => {
        streamCalls.push({ params, signal: options?.signal });
        let listener: (event: { delta: string }) => void = () => {};
        return {
          on: (_event: "response.output_text.delta", fn: (event: { delta: string }) => void) => {
            listener = fn;
          },
          finalResponse: async () => {
            for (const delta of pieces) listener({ delta });
            return response();
          },
        };
      },
    },
  };
  return { client, streamCalls };
}

describe("stream", () => {
  it("passes each text delta on, sends the signal, and returns the whole response", async () => {
    const { client, streamCalls } = fakeClient();
    const pieces: string[] = [];
    const signal = new AbortController().signal;
    const request = buildRequest(PROMPT, SETTINGS, "visitor");
    const result = await createOpenAIAdapter(client).stream(request, (text) => pieces.push(text), signal);

    expect(pieces).toEqual(["It makes b ", "one more than a."]);
    expect(streamCalls).toEqual([{ params: request, signal }]);
    expect(result.output_text).toBe("It makes b one more than a.");
  });
});

describe("with the shared flow", () => {
  it("prices a real-shaped response under its dated model name", async () => {
    const { client } = fakeClient();
    const result = await createExplainer(SETTINGS, createOpenAIAdapter(client)).explain(
      { code: "let a = 1;", line: 1 },
      "visitor",
    );
    // 1,000 × $0.75 + 500 × $4.50, per million tokens
    expect(result.costUsd).toBeCloseTo(0.003);
  });
});
