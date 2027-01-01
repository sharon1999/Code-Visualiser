// The HTTP side of the AI server: routes, input checks, limits and error replies.
// It never talks to an AI itself. It calls the Explainer it's given.

import { createHmac, randomBytes } from "node:crypto";
import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import {
  ExplainError,
  STEP_LIMITS,
  describeError,
  type ExplainInput,
  type Explainer,
  type Explanation,
  type StepContext,
} from "./explainer.ts";
import type { ServerConfig } from "./config.ts";
import { DailyBudget, VisitorLimits, secondsUntilNextDay } from "./limits.ts";

export interface AppOptions {
  config: ServerConfig;
  explainer: Explainer;
  /** The current time in milliseconds. Tests pass a fake clock. */
  now?: () => number;
  /** Writes one line to the server's log. */
  log?: (line: string) => void;
}

export function createApp({ config, explainer, now = Date.now, log = console.log }: AppOptions): Express {
  const app = express();
  const limits = new VisitorLimits({
    perMinute: config.limits.perMinute,
    perDay: config.limits.perDay,
    now,
  });
  const budget = new DailyBudget({ limitUsd: config.limits.dailyBudgetUsd, now });
  const visitorIdOf = createVisitorIds();

  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);
  app.use(cors(config.allowedOrigins));
  app.use(express.json({ limit: "64kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  /**
   * Steps 1–4, the same for both routes: check the input, the visitor's limits
   * and the budget. Answers the request itself and returns null when the call
   * can't go ahead.
   */
  function admit(req: Request, res: Response) {
    // 1. Check the input. The browser sends only data, never a prompt or a model.
    const parsed = parseExplainInput(req.body, config.limits.maxCodeChars);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return null;
    }
    const input = parsed.input;

    // 2. Who's asking? There are no accounts yet, so a visitor is an IP address.
    const visitorId = visitorIdOf(req);

    // 3. Is this visitor over their limit?
    const check = limits.tryConsume(visitorId);
    if (!check.allowed) {
      res.set("Retry-After", String(check.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error:
          check.reason === "per-day"
            ? "You've used today's explanations. Come back tomorrow."
            : "That's a lot of questions at once. Wait a minute and try again.",
      });
      return null;
    }

    // 4. Is there room in today's budget? Reserve the most this call could cost.
    const reservation = budget.tryReserve(explainer.worstCaseCostUsd(input, visitorId));
    if (!reservation) {
      res.set("Retry-After", String(secondsUntilNextDay(now())));
      res.status(503).json({ ok: false, error: "AI help is paused until tomorrow." });
      return null;
    }
    return { input, visitorId, reservation, remainingToday: check.remainingToday };
  }

  type Admitted = NonNullable<ReturnType<typeof admit>>;

  /** Step 6 after an answer: record what it cost, and say what to send back. */
  function succeeded({ visitorId, reservation, remainingToday }: Admitted, result: Explanation) {
    budget.settle(reservation, result.costUsd);
    const today = budget.today();
    log(
      `explain visitor=${visitorId.slice(0, 8)} model=${result.model}` +
        ` in=${result.inputTokens} out=${result.outputTokens} cost=${usd(result.costUsd)}` +
        ` today=${usd(today.spentUsd)} of ${usd(today.limitUsd)}`,
    );
    return {
      truncated: result.truncated,
      remainingToday,
      usage: {
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costUsd: result.costUsd,
      },
    };
  }

  /** Step 6 after a failure: record what it still cost, and log why. */
  function failed({ visitorId, reservation }: Admitted, error: unknown): ExplainError {
    const failure =
      error instanceof ExplainError
        ? error
        : new ExplainError(500, "Something went wrong.", { cause: error });
    budget.settle(reservation, failure.costUsd);
    log(
      `explain failed visitor=${visitorId.slice(0, 8)} status=${failure.status}` +
        ` cost=${usd(failure.costUsd)}: ${explainer.describeError(failure.cause ?? failure)}`,
    );
    return failure;
  }

  // The whole answer at once, as JSON. Handy for curl and for tests.
  app.post("/api/explain", async (req, res) => {
    const call = admit(req, res);
    if (!call) return;

    // 5. Ask the AI.
    try {
      const result = await explainer.explain(call.input, call.visitorId);
      res.json({ ok: true, explanation: result.text, ...succeeded(call, result) });
    } catch (error) {
      const failure = failed(call, error);
      res.status(failure.status).json({ ok: false, error: failure.message });
    }
  });

  // The answer as the model writes it, as Server-Sent Events: a `text` event for
  // each new piece, then one `done` or `error` event. Anything refused before the
  // model starts (bad input, limits, budget) is a normal JSON error instead.
  app.post("/api/explain/stream", async (req, res) => {
    const call = admit(req, res);
    if (!call) return;

    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      // Asks proxies in front of the server, such as a host's, not to hold the
      // events back until the answer is complete.
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    // If the visitor leaves (a new step, a closed tab), stop the model too, so
    // it doesn't keep writing, and billing, an answer nobody will read.
    const stop = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) stop.abort();
    });

    // 5. Ask the AI, passing each piece of text on as it arrives.
    try {
      const result = await explainer.explainStream(
        call.input,
        call.visitorId,
        (text) => send("text", { text }),
        stop.signal,
      );
      send("done", succeeded(call, result));
    } catch (error) {
      const failure = failed(call, error);
      if (!stop.signal.aborted) send("error", { error: failure.message });
    }
    res.end();
  });

  // Unknown /api paths get JSON too, not Express's HTML page.
  app.use("/api", (_req, res) => {
    res.status(404).json({ ok: false, error: "Not found." });
  });

  app.use(handleErrors(log));
  return app;
}

type ParsedInput = { ok: true; input: ExplainInput } | { ok: false; error: string };

/** Checks the request body before anything else happens. */
export function parseExplainInput(body: unknown, maxCodeChars: number): ParsedInput {
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Send a JSON body with code and line." };
  }
  const { code, line, step } = body as Record<string, unknown>;
  if (typeof code !== "string" || code.trim() === "") {
    return { ok: false, error: "code must be a non-empty string." };
  }
  if (code.length > maxCodeChars) {
    return { ok: false, error: `code is too long. The limit is ${maxCodeChars} characters.` };
  }
  const lineCount = code.split("\n").length;
  if (typeof line !== "number" || !Number.isInteger(line) || line < 1 || line > lineCount) {
    return { ok: false, error: `line must be a whole number from 1 to ${lineCount}.` };
  }
  if (step === undefined) return { ok: true, input: { code, line } };

  const parsedStep = parseStep(step);
  if (typeof parsedStep === "string") return { ok: false, error: parsedStep };
  return { ok: true, input: { code, line, step: parsedStep } };
}

/**
 * Checks the step's facts: the right shape, and nothing longer than STEP_LIMITS.
 * Returns the step, or an error message.
 */
function parseStep(step: unknown): StepContext | string {
  if (typeof step !== "object" || step === null) return "step must be an object.";
  const { callStack, before, after, console } = step as Record<string, unknown>;

  const isShortStrings = (value: unknown, maxItems: number, maxChars: number) =>
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((item) => typeof item === "string" && item.length <= maxChars);
  const isVariables = (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length <= STEP_LIMITS.variables &&
    Object.entries(value).every(
      ([name, text]) =>
        name.length <= STEP_LIMITS.nameChars &&
        typeof text === "string" &&
        text.length <= STEP_LIMITS.valueChars,
    );

  if (!isShortStrings(callStack, STEP_LIMITS.frames, STEP_LIMITS.nameChars)) {
    return `step.callStack must be at most ${STEP_LIMITS.frames} function names.`;
  }
  if (before !== null && !isVariables(before)) {
    return `step.before must be null or at most ${STEP_LIMITS.variables} variables, as short text.`;
  }
  if (!isVariables(after)) {
    return `step.after must be at most ${STEP_LIMITS.variables} variables, as short text.`;
  }
  if (!isShortStrings(console, STEP_LIMITS.consoleLines, STEP_LIMITS.valueChars)) {
    return `step.console must be at most ${STEP_LIMITS.consoleLines} short lines.`;
  }
  return {
    callStack: callStack as string[],
    before: before as Record<string, string> | null,
    after: after as Record<string, string>,
    console: console as string[],
  };
}

/**
 * Turns IP addresses into anonymous visitor IDs. It's an HMAC with a secret made
 * at startup, so nobody can work back from an ID to the IP address. The IDs change
 * when the server restarts, which is fine: so do the counts in limits.ts.
 */
function createVisitorIds(): (req: Request) => string {
  const secret = randomBytes(32);
  return (req) =>
    createHmac("sha256", secret)
      .update(req.ip ?? "unknown")
      .digest("hex")
      .slice(0, 32);
}

/**
 * CORS lets the websites you list call this server from a browser on another
 * domain. Only browsers obey it. Other programs, like curl, ignore it, which is
 * why the limits matter anyway.
 */
function cors(allowedOrigins: string[]): RequestHandler {
  return (req, res, next) => {
    res.vary("Origin");
    const origin = req.headers.origin;
    if (origin !== undefined && allowedOrigins.includes(origin)) {
      res.set({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
      });
    }
    // A preflight request only asks for permission, so answer it here.
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  };
}

/** Errors from before a route runs, such as a body that isn't JSON or is too big. */
function handleErrors(log: (line: string) => void): ErrorRequestHandler {
  // Express knows an error handler by its four parameters, so `_next` has to stay.
  return (error, _req, res, _next) => {
    // express.json() gives its errors a 4xx status: 400 for broken JSON, 413 for too big.
    const status =
      typeof error?.status === "number" && error.status >= 400 && error.status < 500
        ? error.status
        : 500;
    if (status === 500) log(`unexpected error: ${describeError(error)}`);

    const message =
      status === 413
        ? "That request is too big."
        : status === 500
          ? "Something went wrong."
          : "That request couldn't be read. Send JSON.";
    res.status(status).json({ ok: false, error: message });
  };
}

function usd(amount: number): string {
  return `$${amount.toFixed(4)}`;
}
