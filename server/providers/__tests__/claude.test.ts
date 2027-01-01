import Anthropic from "@anthropic-ai/sdk";
import { describe, it, expect } from "vitest";
import {
  buildRequest,
  classifyError,
  createClaudeAdapter,
  errorDetails,
  readResponse,
  type MessagesClient,
} from "../claude.ts";
import { createExplainer } from "../provider.ts";
import { PROVIDER_SETTINGS } from "../settings.ts";

const SETTINGS = PROVIDER_SETTINGS.anthropic;
const PROMPT = { system: "Be a tutor.", user: "Explain line 2." };

// Fakes for API responses. They hold only the fields this adapter reads.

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
    model: SETTINGS.model,
    content: [{ type: "text", text: "It makes b one more than a." }],
    stop_reason: "end_turn",
    usage: usage({ input_tokens: 1000, output_tokens: 500 }),
    ...fields,
  } as unknown as Anthropic.Beta.BetaMessage;
}

describe("buildRequest", () => {
  it("takes the model, limit and effort from settings, and turns on the fallback", () => {
    expect(buildRequest(PROMPT, SETTINGS, "visitor-123")).toEqual({
      model: SETTINGS.model,
      max_tokens: SETTINGS.maxOutputTokens,
      output_config: { effort: SETTINGS.effort },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      metadata: { user_id: "visitor-123" },
      system: "Be a tutor.",
      messages: [{ role: "user", content: "Explain line 2." }],
    });
  });
});

describe("readResponse", () => {
  it("joins the text blocks and skips thinking", () => {
    const content = [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: "First part. " },
      { type: "text", text: "Second part." },
    ];
    expect(readResponse(message({ content })).text).toBe("First part. Second part.");
  });

  it.each([
    ["end_turn", "done"],
    ["max_tokens", "truncated"],
    ["refusal", "refused"],
  ])("reads stop_reason %s as %s", (stop_reason, stop) => {
    expect(readResponse(message({ stop_reason })).stop).toBe(stop);
  });

  it("reports one attempt for a normal call", () => {
    expect(readResponse(message()).attempts).toEqual([
      { model: SETTINGS.model, inputTokens: 1000, outputTokens: 500 },
    ]);
  });

  it("reports every attempt, each with its model, when a fallback ran", () => {
    const fallback = usage({
      input_tokens: 1000,
      output_tokens: 400,
      iterations: [
        { type: "message", model: SETTINGS.model, input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 1000, output_tokens: 400, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      ],
    });
    expect(readResponse(message({ usage: fallback })).attempts).toEqual([
      { model: SETTINGS.model, inputTokens: 1000, outputTokens: 100 },
      { model: "claude-opus-4-8", inputTokens: 1000, outputTokens: 400 },
    ]);
  });
});

describe("classifyError", () => {
  it.each([
    ["the tier's monthly spend cap", new Anthropic.EnforcedSpendLimitReachedError(429, undefined, "cap", new Headers()), "out-of-credits"],
    ["a rate limit", new Anthropic.RateLimitError(429, undefined, "slow down", new Headers()), "busy"],
    ["an overload", new Anthropic.OverloadedError(529, undefined, "overloaded", new Headers()), "busy"],
    ["missing credentials", new Anthropic.CredentialsError("no credentials"), "not-set-up"],
    ["a wrong API key", new Anthropic.AuthenticationError(401, undefined, "bad key", new Headers()), "not-set-up"],
    ["no network", new Anthropic.APIConnectionError({ message: "offline" }), "unreachable"],
    ["a spend limit set in the Console", new Anthropic.BadRequestError(400, undefined, "limit", new Headers()), "other"],
    ["anything else", new Error("boom"), "other"],
  ])("treats %s as %s", (_case, error, kind) => {
    expect(classifyError(error)).toBe(kind);
  });
});

describe("errorDetails", () => {
  it("gives the HTTP status", () => {
    const error = new Anthropic.RateLimitError(429, undefined, "slow down", new Headers());
    expect(errorDetails(error)).toMatchObject({ status: 429 });
  });

  it("says how to sign in when credentials are missing", () => {
    expect(errorDetails(new Anthropic.CredentialsError("no credentials"))?.hint).toContain("ant auth login");
  });

  it("knows nothing about errors from elsewhere", () => {
    expect(errorDetails(new Error("boom"))).toBeNull();
  });
});

/** A fake client: create() returns the message; stream() sends its text in pieces first. */
function fakeClient(pieces: string[] = ["It makes b ", "one more than a."]) {
  const streamCalls: { params: unknown; signal?: AbortSignal }[] = [];
  const client: MessagesClient = {
    beta: {
      messages: {
        create: async () => message(),
        stream: (params, options) => {
          streamCalls.push({ params, signal: options?.signal });
          let listener: (text: string) => void = () => {};
          return {
            on: (_event: "text", fn: (text: string) => void) => {
              listener = fn;
            },
            finalMessage: async () => {
              for (const piece of pieces) listener(piece);
              return message();
            },
          };
        },
      },
    },
  };
  return { client, streamCalls };
}

describe("stream", () => {
  it("passes each piece of text on, sends the signal, and returns the whole message", async () => {
    const { client, streamCalls } = fakeClient();
    const pieces: string[] = [];
    const signal = new AbortController().signal;
    const request = buildRequest(PROMPT, SETTINGS, "visitor");
    const response = await createClaudeAdapter(client).stream(request, (text) => pieces.push(text), signal);

    expect(pieces).toEqual(["It makes b ", "one more than a."]);
    expect(streamCalls).toEqual([{ params: request, signal }]);
    expect(response).toEqual(message());
  });
});

describe("with the shared flow", () => {
  it("prices a real-shaped response with Claude's prices", async () => {
    const { client } = fakeClient();
    const result = await createExplainer(SETTINGS, createClaudeAdapter(client)).explain(
      { code: "let a = 1;", line: 1 },
      "visitor",
    );
    // 1,000 × $4 + 500 × $20, per million tokens
    expect(result.costUsd).toBeCloseTo(0.014);
  });
});
