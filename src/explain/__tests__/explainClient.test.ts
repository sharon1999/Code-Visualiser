import { describe, it, expect, vi } from "vitest";
import { requestExplanation, serverUrl, type ExplainRequest } from "../explainClient";

const REQUEST: ExplainRequest = {
  code: "let a = 1;",
  line: 1,
  step: { callStack: ["<global>"], before: null, after: { a: "1" }, console: [] },
};

const OK = {
  ok: true,
  explanation: "It creates a and sets it to 1.",
  truncated: false,
  remainingToday: 19,
  usage: { inputTokens: 100, outputTokens: 20, costUsd: 0.0002 },
};

function fakeFetch(respond: () => Promise<Response>) {
  return vi.fn<typeof fetch>(respond);
}

describe("requestExplanation", () => {
  it("posts the request as JSON to /api/explain and returns the answer", async () => {
    const fetchFn = fakeFetch(async () => Response.json(OK));
    const result = await requestExplanation(REQUEST, { fetchFn, baseUrl: "https://ai.example" });

    expect(result).toEqual(OK);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://ai.example/api/explain");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual(REQUEST);
  });

  it("passes on the server's error message", async () => {
    const fetchFn = fakeFetch(async () =>
      Response.json({ ok: false, error: "You've used today's explanations." }, { status: 429 }),
    );
    expect(await requestExplanation(REQUEST, { fetchFn, baseUrl: "" })).toEqual({
      ok: false,
      error: "You've used today's explanations.",
    });
  });

  it("says the server can't be reached when the network fails", async () => {
    const fetchFn = fakeFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const result = await requestExplanation(REQUEST, { fetchFn, baseUrl: "" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Couldn't reach the AI server") });
  });

  it("says the server can't be reached when something else answers, like Vite's proxy", async () => {
    const fetchFn = fakeFetch(async () => new Response("", { status: 502 }));
    const result = await requestExplanation(REQUEST, { fetchFn, baseUrl: "" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Couldn't reach the AI server") });
  });

  it("throws when cancelled, so a cancelled request shows nothing", async () => {
    const controller = new AbortController();
    const fetchFn = fakeFetch(async () => {
      controller.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    await expect(
      requestExplanation(REQUEST, { fetchFn, baseUrl: "", signal: controller.signal }),
    ).rejects.toThrow("Aborted");
  });
});

describe("serverUrl", () => {
  it("is empty in development, so requests go through Vite's proxy", () => {
    expect(serverUrl({})).toBe("");
  });

  it("drops a trailing slash from the deployed address", () => {
    expect(serverUrl({ VITE_AI_SERVER_URL: "https://ai.example/ " })).toBe("https://ai.example");
  });
});
