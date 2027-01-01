import { describe, it, expect, vi } from "vitest";
import { readEvents, requestExplanation, serverUrl, type ExplainRequest } from "../explainClient";

const REQUEST: ExplainRequest = {
  code: "let a = 1;",
  line: 1,
  step: { callStack: ["<global>"], before: null, after: { a: "1" }, console: [] },
};

const USAGE = { inputTokens: 100, outputTokens: 20, costUsd: 0.0002 };

function event(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A streamed response whose body arrives in exactly these chunks. */
function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}

const ANSWER = [
  event("text", { text: "It creates " }),
  event("text", { text: "a and sets it to 1." }),
  event("done", { truncated: false, remainingToday: 19, usage: USAGE }),
];

function fakeFetch(respond: () => Promise<Response>) {
  return vi.fn<typeof fetch>(respond);
}

describe("requestExplanation", () => {
  it("posts the request to /api/explain/stream, passes each piece on, and returns the answer", async () => {
    const fetchFn = fakeFetch(async () => streamResponse(ANSWER));
    const pieces: string[] = [];
    const result = await requestExplanation(REQUEST, {
      fetchFn,
      baseUrl: "https://ai.example",
      onText: (text) => pieces.push(text),
    });

    expect(pieces).toEqual(["It creates ", "a and sets it to 1."]);
    expect(result).toEqual({
      ok: true,
      explanation: "It creates a and sets it to 1.",
      truncated: false,
      remainingToday: 19,
      usage: USAGE,
    });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://ai.example/api/explain/stream");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual(REQUEST);
  });

  it("copes with events split across chunks, however the network cuts them", async () => {
    const whole = ANSWER.join("");
    const chunks = whole.match(/[\s\S]{1,7}/g)!;
    const result = await requestExplanation(REQUEST, {
      fetchFn: fakeFetch(async () => streamResponse(chunks)),
      baseUrl: "",
    });
    expect(result).toMatchObject({ ok: true, explanation: "It creates a and sets it to 1." });
  });

  it("shows the server's message when the AI fails partway", async () => {
    const chunks = [event("text", { text: "It" }), event("error", { error: "The AI declined." })];
    const result = await requestExplanation(REQUEST, {
      fetchFn: fakeFetch(async () => streamResponse(chunks)),
      baseUrl: "",
    });
    expect(result).toEqual({ ok: false, error: "The AI declined." });
  });

  it("says the answer was cut off when the stream ends without finishing", async () => {
    const result = await requestExplanation(REQUEST, {
      fetchFn: fakeFetch(async () => streamResponse([event("text", { text: "It" })])),
      baseUrl: "",
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("cut off") });
  });

  it("passes on a JSON error the server sends before streaming, such as a limit", async () => {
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

describe("readEvents", () => {
  it("reads each event's name and JSON data, keeping characters split between chunks", async () => {
    // "é" is two bytes in UTF-8; split them across chunks.
    const bytes = new TextEncoder().encode(event("text", { text: "café" }));
    const cut = bytes.indexOf(0xc3) + 1;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });
    const events = [];
    for await (const item of readEvents(body)) events.push(item);
    expect(events).toEqual([{ event: "text", data: { text: "café" } }]);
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
