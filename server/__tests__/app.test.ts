import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it, expect, vi, type Mock } from "vitest";
import { createApp } from "../app.ts";
import { ExplainError, type Explainer, type Explanation } from "../explainer.ts";
import { loadConfig } from "../config.ts";

const CODE = "let a = 1;\nlet b = a + 1;";

const ANSWER: Explanation = {
  text: "It makes b one more than a.",
  truncated: false,
  model: "claude-opus-5-5",
  inputTokens: 100,
  outputTokens: 50,
  costUsd: 0.0014,
};

/** A stand-in for the AI: no network, no cost. */
function fakeExplainer(
  explain: Mock<Explainer["explain"]> = vi.fn<Explainer["explain"]>(async () => ANSWER),
) {
  return {
    model: "fake-model",
    worstCaseCostUsd: () => 0.05,
    explain,
    describeError: (error: unknown) => String(error),
  } satisfies Explainer;
}

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

/** Starts the app on a free port. `env` holds settings, as in server/.env. */
async function start(options: { env?: Record<string, string>; explainer?: Explainer } = {}) {
  const log = vi.fn();
  const app = createApp({
    config: loadConfig(options.env ?? {}),
    explainer: options.explainer ?? fakeExplainer(),
    log,
  });
  const server = app.listen(0);
  servers.push(server);
  await once(server, "listening");

  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  return { base, post, log };
}

describe("GET /api/health", () => {
  it("says the server is up", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/api/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("POST /api/explain", () => {
  it("explains a line and says how many explanations are left today", async () => {
    const explainer = fakeExplainer();
    const { post, log } = await start({ explainer });
    const response = await post({ code: CODE, line: 2 });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      explanation: ANSWER.text,
      truncated: false,
      remainingToday: 19,
      usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.0014 },
    });
    expect(explainer.explain).toHaveBeenCalledWith({ code: CODE, line: 2 }, expect.any(String));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("cost=$0.0014"));
  });

  it("gives Claude an anonymous visitor ID, never the IP address", async () => {
    const explainer = fakeExplainer();
    const { post } = await start({ explainer });
    await post({ code: CODE, line: 1 });
    await post({ code: CODE, line: 2 });

    const [first, second] = explainer.explain.mock.calls.map((call) => call[1]);
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{32}$/);
  });

  it("passes the step's facts on to the explainer", async () => {
    const explainer = fakeExplainer();
    const { post } = await start({ explainer });
    const step = { callStack: ["<global>"], before: { a: "1" }, after: { a: "1", b: "2" }, console: [] };
    const response = await post({ code: CODE, line: 2, step });

    expect(response.status).toBe(200);
    expect(explainer.explain).toHaveBeenCalledWith({ code: CODE, line: 2, step }, expect.any(String));
  });

  const STEP = { callStack: [], before: null, after: {}, console: [] };
  it.each([
    ["a step that isn't an object", "step"],
    ["a call stack that isn't a list", { ...STEP, callStack: "main" }],
    ["a variable whose value isn't text", { ...STEP, after: { a: 1 } }],
    ["a value that's too long", { ...STEP, after: { a: "x".repeat(301) } }],
    ["too many variables", { ...STEP, after: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`v${i}`, "1"])) }],
    ["too much console output", { ...STEP, console: Array.from({ length: 21 }, () => "hi") }],
    ["no after", { ...STEP, after: undefined }],
  ])("refuses %s", async (_case, step) => {
    const explainer = fakeExplainer();
    const { post } = await start({ explainer });
    const response = await post({ code: CODE, line: 1, step });

    expect(response.status).toBe(400);
    expect(explainer.explain).not.toHaveBeenCalled();
  });

  it.each([
    ["no code", { line: 1 }],
    ["empty code", { code: "  ", line: 1 }],
    ["no line", { code: CODE }],
    ["a line past the end", { code: CODE, line: 3 }],
    ["a line that isn't a whole number", { code: CODE, line: 1.5 }],
    ["a list instead of an object", [CODE, 1]],
  ])("refuses a body with %s", async (_case, body) => {
    const explainer = fakeExplainer();
    const { post } = await start({ explainer });
    const response = await post(body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false });
    expect(explainer.explain).not.toHaveBeenCalled();
  });

  it("refuses code over the size limit", async () => {
    const { post } = await start({ env: { MAX_CODE_CHARS: "10" } });
    const response = await post({ code: CODE, line: 1 });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      ok: false,
      error: "code is too long. The limit is 10 characters.",
    });
  });

  it("refuses broken JSON, other content types and oversized bodies", async () => {
    const { base, post } = await start();

    const broken = await post("{not json");
    expect(broken.status).toBe(400);
    expect(await broken.json()).toMatchObject({ ok: false });

    const text = await fetch(`${base}/api/explain`, { method: "POST", body: CODE });
    expect(text.status).toBe(400);

    const huge = await post({ code: "x".repeat(70_000), line: 1 });
    expect(huge.status).toBe(413);
    expect(await huge.json()).toEqual({ ok: false, error: "That request is too big." });
  });

  it("limits each visitor per minute, and says when to try again", async () => {
    const explainer = fakeExplainer();
    const { post } = await start({ env: { LIMIT_PER_MINUTE: "2" }, explainer });

    expect((await post({ code: CODE, line: 1 })).status).toBe(200);
    expect((await post({ code: CODE, line: 1 })).status).toBe(200);
    const third = await post({ code: CODE, line: 1 });

    expect(third.status).toBe(429);
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(explainer.explain).toHaveBeenCalledTimes(2);
  });

  it("pauses when today's budget can't cover the most a call could cost", async () => {
    const explainer = fakeExplainer();
    const { post } = await start({ env: { DAILY_BUDGET_USD: "0.01" }, explainer });
    const response = await post({ code: CODE, line: 1 });

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).not.toBeNull();
    expect(await response.json()).toEqual({ ok: false, error: "AI help is paused until tomorrow." });
    expect(explainer.explain).not.toHaveBeenCalled();
  });

  it("passes on Claude's errors and gives the reserved money back", async () => {
    const explain = vi
      .fn<Explainer["explain"]>()
      .mockRejectedValueOnce(new ExplainError(503, "Claude is busy. Try again in a minute."))
      .mockResolvedValueOnce(ANSWER);
    // The budget fits one reservation of $0.05 at a time, not two.
    const { post, log } = await start({
      env: { DAILY_BUDGET_USD: "0.08" },
      explainer: fakeExplainer(explain),
    });

    const failed = await post({ code: CODE, line: 1 });
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ ok: false, error: "Claude is busy. Try again in a minute." });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("explain failed"));

    expect((await post({ code: CODE, line: 1 })).status).toBe(200);
  });

  it("hides the details of unexpected errors from the browser", async () => {
    const explain = vi.fn<Explainer["explain"]>(async () => {
      throw new Error("secret detail");
    });
    const { post } = await start({ explainer: fakeExplainer(explain) });
    const response = await post({ code: CODE, line: 1 });

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret detail");
  });
});

describe("visitor IP addresses", () => {
  it("ignores X-Forwarded-For unless told to trust a proxy, so visitors can't fake it", async () => {
    const { post } = await start({ env: { LIMIT_PER_MINUTE: "1" } });

    expect((await post({ code: CODE, line: 1 }, { "X-Forwarded-For": "203.0.113.1" })).status).toBe(200);
    expect((await post({ code: CODE, line: 1 }, { "X-Forwarded-For": "203.0.113.2" })).status).toBe(429);
  });

  it("reads the visitor's IP address from the proxy when TRUST_PROXY is set", async () => {
    const { post } = await start({ env: { LIMIT_PER_MINUTE: "1", TRUST_PROXY: "1" } });
    const from = (ip: string) => post({ code: CODE, line: 1 }, { "X-Forwarded-For": ip });

    expect((await from("203.0.113.1")).status).toBe(200);
    expect((await from("203.0.113.2")).status).toBe(200);
    expect((await from("203.0.113.1")).status).toBe(429);
  });
});

describe("CORS", () => {
  it("lets the listed websites call the server from a browser", async () => {
    const { base } = await start({ env: { ALLOWED_ORIGINS: "https://example.app/" } });
    const preflight = await fetch(`${base}/api/explain`, {
      method: "OPTIONS",
      headers: { Origin: "https://example.app", "Access-Control-Request-Method": "POST" },
    });

    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://example.app");
  });

  it("gives other websites no permission", async () => {
    const { post } = await start({ env: { ALLOWED_ORIGINS: "https://example.app" } });
    const response = await post({ code: CODE, line: 1 }, { Origin: "https://elsewhere.example" });

    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("unknown paths", () => {
  it("answers with JSON", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/api/nothing-here`);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: "Not found." });
  });
});
