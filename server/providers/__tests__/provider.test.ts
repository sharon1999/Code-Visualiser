import { describe, it, expect, vi } from "vitest";
import { ExplainError, SYSTEM_PROMPT } from "../../explainer.ts";
import {
  ERROR_MESSAGES,
  buildPrompt,
  costOfAttempts,
  createExplainer,
  describeError,
  priceOf,
  worstCaseCostUsd,
  type ProviderAdapter,
  type ProviderSettings,
  type Reply,
} from "../provider.ts";

const INPUT = { code: "let a = 1;\nlet b = a + 1;", line: 2 };

const SETTINGS: ProviderSettings = {
  label: "Test",
  model: "model-a",
  maxOutputTokens: 1000,
  effort: "low",
  maxBilledAttempts: 1,
  prices: {
    "model-a": { input: 1, output: 10 },
    "model-b": { input: 2, output: 20 },
  },
  pricesUrl: "https://example.com/prices",
};

const REPLY: Reply = {
  text: " It makes b one more than a. ",
  stop: "done",
  model: "model-a",
  attempts: [{ model: "model-a", inputTokens: 1000, outputTokens: 500 }],
};

/** A fake provider: the request is just the prompt, and the response is the reply. */
function fakeAdapter(result: Reply | Error = REPLY) {
  const adapter = {
    buildRequest: vi.fn((prompt: { system: string; user: string }) => prompt),
    send: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
    // Streams the reply's text in two pieces, as a real provider would in many.
    stream: vi.fn(async (_request: unknown, onText: (text: string) => void, signal?: AbortSignal) => {
      if (result instanceof Error) throw result;
      const half = Math.ceil(result.text.length / 2);
      onText(result.text.slice(0, half));
      if (signal?.aborted) throw new Error("aborted");
      onText(result.text.slice(half));
      return result;
    }),
    readResponse: (reply: Reply) => reply,
    classifyError: vi.fn(() => "busy" as const),
    errorDetails: () => null,
  } satisfies ProviderAdapter<{ system: string; user: string }, Reply>;
  return adapter;
}

describe("createExplainer", () => {
  it("sends the prompt, then returns the answer with its tokens and cost", async () => {
    const adapter = fakeAdapter();
    const result = await createExplainer(SETTINGS, adapter).explain(INPUT, "visitor-1");

    expect(adapter.buildRequest).toHaveBeenCalledWith(buildPrompt(INPUT), SETTINGS, "visitor-1");
    expect(buildPrompt(INPUT).system).toBe(SYSTEM_PROMPT);
    expect(result).toEqual({
      text: "It makes b one more than a.",
      truncated: false,
      model: "model-a",
      inputTokens: 1000,
      outputTokens: 500,
      // 1,000 × $1 + 500 × $10, per million tokens
      costUsd: expect.closeTo(0.006),
    });
  });

  it("flags an answer that ran out of tokens", async () => {
    const result = await createExplainer(SETTINGS, fakeAdapter({ ...REPLY, stop: "truncated" })).explain(
      INPUT,
      "visitor",
    );
    expect(result.truncated).toBe(true);
  });

  it("reports a refusal, with what it cost", async () => {
    const explainer = createExplainer(SETTINGS, fakeAdapter({ ...REPLY, stop: "refused", text: "" }));
    await expect(explainer.explain(INPUT, "visitor")).rejects.toMatchObject({
      status: 422,
      costUsd: expect.closeTo(0.006),
    });
  });

  it("reports an answer with no text", async () => {
    const explainer = createExplainer(SETTINGS, fakeAdapter({ ...REPLY, text: "  " }));
    await expect(explainer.explain(INPUT, "visitor")).rejects.toMatchObject({ status: 502 });
  });

  it("turns an SDK error into a 503 with the message for its kind", async () => {
    const error = new Error("slow down");
    const adapter = fakeAdapter(error);
    const failure = await createExplainer(SETTINGS, adapter)
      .explain(INPUT, "visitor")
      .catch((thrown: unknown) => thrown);

    expect(adapter.classifyError).toHaveBeenCalledWith(error);
    expect(failure).toBeInstanceOf(ExplainError);
    expect(failure).toMatchObject({ status: 503, message: ERROR_MESSAGES.busy, costUsd: 0 });
    expect((failure as ExplainError).cause).toBe(error);
  });

  it("asks for the model in its settings", () => {
    expect(createExplainer(SETTINGS, fakeAdapter()).model).toBe("model-a");
  });
});

describe("createExplainer, streaming", () => {
  it("passes each piece of text on, then returns the same answer as explain", async () => {
    const pieces: string[] = [];
    const explainer = createExplainer(SETTINGS, fakeAdapter());
    const streamed = await explainer.explainStream(INPUT, "visitor", (text) => pieces.push(text));

    expect(pieces.join("")).toBe(REPLY.text);
    expect(streamed).toEqual(await explainer.explain(INPUT, "visitor"));
  });

  it("counts the most a call could cost when the visitor leaves partway", async () => {
    const stop = new AbortController();
    const explainer = createExplainer(SETTINGS, fakeAdapter());
    const failure = explainer.explainStream(INPUT, "visitor", () => stop.abort(), stop.signal);

    await expect(failure).rejects.toMatchObject({
      status: 499,
      costUsd: worstCaseCostUsd(buildPrompt(INPUT), SETTINGS),
    });
  });

  it("turns an SDK error into a 503, as explain does", async () => {
    const explainer = createExplainer(SETTINGS, fakeAdapter(new Error("slow down")));
    await expect(explainer.explainStream(INPUT, "visitor", () => {})).rejects.toMatchObject({
      status: 503,
      message: ERROR_MESSAGES.busy,
    });
  });
});

describe("priceOf", () => {
  it("finds a model under its dated name", () => {
    expect(priceOf("model-a-2026-03-17", SETTINGS.prices)).toEqual({ input: 1, output: 10 });
    expect(priceOf("model-b-20260317", SETTINGS.prices)).toEqual({ input: 2, output: 20 });
  });

  it("assumes the highest price for a model it doesn't know", () => {
    expect(priceOf("model-z", SETTINGS.prices)).toEqual({ input: 2, output: 20 });
  });
});

describe("costOfAttempts", () => {
  it("adds up every attempt, each at its own model's price", () => {
    const attempts = [
      { model: "model-a", inputTokens: 1000, outputTokens: 100 },
      { model: "model-b", inputTokens: 1000, outputTokens: 400 },
    ];
    // $0.002 on model-a, then $0.010 on model-b
    expect(costOfAttempts(attempts, SETTINGS)).toBeCloseTo(0.012);
  });
});

describe("worstCaseCostUsd", () => {
  it("is more than a typical answer costs, and grows with the code", () => {
    const typical = costOfAttempts(REPLY.attempts, SETTINGS);
    const small = worstCaseCostUsd(buildPrompt(INPUT), SETTINGS);
    const large = worstCaseCostUsd(buildPrompt({ ...INPUT, code: INPUT.code.repeat(200) }), SETTINGS);

    expect(small).toBeGreaterThan(typical);
    expect(large).toBeGreaterThan(small);
  });

  it("covers every attempt a call can be billed for", () => {
    const prompt = buildPrompt(INPUT);
    const once = worstCaseCostUsd(prompt, SETTINGS);
    expect(worstCaseCostUsd(prompt, { ...SETTINGS, maxBilledAttempts: 2 })).toBeCloseTo(2 * once);
  });
});

describe("describeError", () => {
  it("lists the details an SDK gives", () => {
    const line = describeError(new Error("x"), {
      status: 429,
      code: "rate_limit",
      requestId: "req_1",
      message: "slow down",
      hint: "wait",
    });
    expect(line).toBe("Error status=429 code=rate_limit request=req_1: slow down (wait)");
  });

  it("names any other error and its message", () => {
    expect(describeError(new TypeError("boom"), null)).toBe("TypeError: boom");
  });
});
