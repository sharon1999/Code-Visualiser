// The part of calling an AI that's the same for every provider, written once:
// build the prompt, reserve the most a call could cost, call the provider,
// price the tokens it reports, check for refusals and empty answers, and turn
// errors into short messages for visitors.
//
// What differs between companies lives in an adapter (claude.ts, openai.ts):
// how to shape the request, send it, read the response, and recognise errors.
// The numbers, such as the model and prices, come from settings.ts. To add a
// provider, write an adapter and add its settings; nothing here changes.

import {
  ExplainError,
  SYSTEM_PROMPT,
  buildUserMessage,
  type ExplainInput,
  type Explainer,
  type Explanation,
} from "../explainer.ts";

// ─── Settings ─────────────────────────────────────────────────────────────────

export interface Price {
  /** US dollars per million input tokens. */
  input: number;
  /** US dollars per million output tokens. */
  output: number;
}

/** How hard the model thinks before it answers. Every provider here supports these three. */
export type Effort = "low" | "medium" | "high";

/** The values that make one provider's explainer. See settings.ts. */
export interface ProviderSettings {
  /** The company's name, for logs. */
  label: string;
  /** The model the server asks for. The browser can't choose it. */
  model: string;
  /** The most tokens the model may write per answer, thinking included. */
  maxOutputTokens: number;
  effort: Effort;
  /**
   * How many attempts one call can be billed for. Usually 1; more when the
   * provider can retry on another model inside the same call.
   */
  maxBilledAttempts: number;
  /**
   * Prices per model, by the model's name without a date. A model that isn't
   * listed is priced at the highest price here, so the budget errs on the safe side.
   */
  prices: Record<string, Price>;
  /** Where the prices come from, to check them when you change the model. */
  pricesUrl: string;
}

// ─── Adapters ─────────────────────────────────────────────────────────────────

/** What every provider is sent: the server's instructions and the user's message. */
export interface Prompt {
  system: string;
  user: string;
}

/** One billed attempt within a call: which model ran, and the tokens it used. */
export interface Attempt {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** A provider's response, in the same shape for every provider. */
export interface Reply {
  text: string;
  /** Why the model stopped: it finished, ran out of tokens, or declined. */
  stop: "done" | "truncated" | "refused";
  /** The model that wrote the answer. */
  model: string;
  /** Every billed attempt. Usually one. */
  attempts: Attempt[];
}

/** The kinds of failure a visitor needs to tell apart. */
export type ErrorKind = "out-of-credits" | "busy" | "not-set-up" | "unreachable" | "other";

/** Facts about an SDK error, for the server's log. */
export interface ErrorDetails {
  status?: number;
  type?: string;
  code?: string;
  requestId?: string;
  message: string;
  /** What to do about it, such as where the key goes. */
  hint?: string;
}

/** What one provider's SDK needs to do. `Request` and `Response` are the SDK's own types. */
export interface ProviderAdapter<Request, Response> {
  buildRequest(prompt: Prompt, settings: ProviderSettings, visitorId: string): Request;
  send(request: Request): Promise<Response>;
  /**
   * Sends the request with streaming: calls `onText` with each new piece of the
   * answer as the model writes it, then resolves with the complete response, the
   * same shape `send` returns. Aborting `signal` stops the model.
   */
  stream(request: Request, onText: (text: string) => void, signal?: AbortSignal): Promise<Response>;
  readResponse(response: Response): Reply;
  classifyError(error: unknown): ErrorKind;
  /** Facts about the error, or null when this SDK didn't make it. */
  errorDetails(error: unknown): ErrorDetails | null;
}

// ─── The shared flow ──────────────────────────────────────────────────────────

/** What a visitor is told for each kind of failure, the same whichever provider failed. */
export const ERROR_MESSAGES: Record<ErrorKind, string> = {
  "out-of-credits": "AI help is paused for now.",
  busy: "The AI is busy. Try again in a minute.",
  "not-set-up": "AI help isn't set up on this server yet.",
  unreachable: "Couldn't reach the AI. Try again.",
  other: "AI help isn't available right now.",
};

export function buildPrompt(input: ExplainInput): Prompt {
  return { system: SYSTEM_PROMPT, user: buildUserMessage(input) };
}

/** Builds an Explainer from a provider's settings and its adapter. */
export function createExplainer<Request, Response>(
  settings: ProviderSettings,
  adapter: ProviderAdapter<Request, Response>,
): Explainer {
  const describe = (error: unknown) => describeError(error, adapter.errorDetails(error));

  return {
    model: settings.model,
    describeError: describe,

    worstCaseCostUsd(input) {
      return worstCaseCostUsd(buildPrompt(input), settings);
    },

    explain(input, visitorId) {
      return run(input, visitorId, (request) => adapter.send(request));
    },

    explainStream(input, visitorId, onText, signal) {
      return run(input, visitorId, (request) => adapter.stream(request, onText, signal), signal);
    },
  };

  /** One call, from prompt to explanation. Only how the request is sent differs. */
  async function run(
    input: ExplainInput,
    visitorId: string,
    send: (request: Request) => Promise<Response>,
    signal?: AbortSignal,
  ): Promise<Explanation> {
    const prompt = buildPrompt(input);
    const request = adapter.buildRequest(prompt, settings, visitorId);

    let response: Response;
    try {
      response = await send(request);
    } catch (error) {
      if (signal?.aborted) {
        // The visitor left before the answer finished. The provider doesn't say
        // how many tokens it had used by then, so count the most it could have.
        throw new ExplainError(499, "Cancelled.", {
          cause: error,
          costUsd: worstCaseCostUsd(prompt, settings),
        });
      }
      // By the time an error gets here, the SDK has already retried what was
      // worth retrying, such as rate limits and overloads.
      throw new ExplainError(503, ERROR_MESSAGES[adapter.classifyError(error)], { cause: error });
    }

    const reply = adapter.readResponse(response);
    const costUsd = costOfAttempts(reply.attempts, settings);

    // Check why the model stopped before reading what it wrote.
    if (reply.stop === "refused") {
      throw new ExplainError(422, "The AI declined to explain this code.", { costUsd });
    }
    const text = reply.text.trim();
    if (text === "") {
      throw new ExplainError(502, "The AI didn't finish an explanation. Try again.", { costUsd });
    }

    const last = reply.attempts.at(-1);
    return {
      text,
      truncated: reply.stop === "truncated",
      model: reply.model,
      inputTokens: last?.inputTokens ?? 0,
      outputTokens: last?.outputTokens ?? 0,
      costUsd,
    };
  }
}

// ─── Pricing ──────────────────────────────────────────────────────────────────

export function costOf(inputTokens: number, outputTokens: number, price: Price): number {
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

/** The highest input and output prices in the table. */
export function highestPrice(prices: Record<string, Price>): Price {
  return {
    input: Math.max(...Object.values(prices).map((price) => price.input)),
    output: Math.max(...Object.values(prices).map((price) => price.output)),
  };
}

/**
 * A model's price. Providers often report a dated name, such as
 * "gpt-5.4-mini-2026-03-17" or "claude-sonnet-4-20250514", so the date is
 * dropped before looking it up. Unknown models get the highest price.
 */
export function priceOf(model: string, prices: Record<string, Price>): Price {
  const undated = model.replace(/-(\d{4}-\d{2}-\d{2}|\d{8})$/, "");
  return prices[model] ?? prices[undated] ?? highestPrice(prices);
}

/** What a call cost: every billed attempt, each at its own model's price. */
export function costOfAttempts(attempts: Attempt[], settings: ProviderSettings): number {
  return attempts.reduce(
    (total, attempt) =>
      total + costOf(attempt.inputTokens, attempt.outputTokens, priceOf(attempt.model, settings.prices)),
    0,
  );
}

/**
 * The most one call could cost, reserved from the daily budget before it's made.
 * A token is never shorter than a byte, so the prompt's size in bytes is more
 * than its number of input tokens.
 */
export function worstCaseCostUsd(prompt: Prompt, settings: ProviderSettings): number {
  const inputBytes = Buffer.byteLength(prompt.system) + Buffer.byteLength(prompt.user);
  const oneAttempt = costOf(inputBytes, settings.maxOutputTokens, highestPrice(settings.prices));
  return settings.maxBilledAttempts * oneAttempt;
}

// ─── Logging ──────────────────────────────────────────────────────────────────

/** One line about an error, for the server's log. */
export function describeError(error: unknown, details: ErrorDetails | null): string {
  if (!(error instanceof Error)) return String(error);
  if (!details) return `${error.constructor.name}: ${error.message}`;

  const parts = [error.constructor.name];
  if (details.status !== undefined) parts.push(`status=${details.status}`);
  if (details.type) parts.push(`type=${details.type}`);
  if (details.code) parts.push(`code=${details.code}`);
  if (details.requestId) parts.push(`request=${details.requestId}`);
  const hint = details.hint ? ` (${details.hint})` : "";
  return `${parts.join(" ")}: ${details.message}${hint}`;
}
