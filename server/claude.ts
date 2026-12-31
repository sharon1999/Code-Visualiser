// Everything that talks to Claude lives in this file: the model, the request,
// and what each answer cost. The prompt and the `Explainer` interface it
// implements are shared with openai.ts, in explainer.ts. Choose the provider
// with AI_PROVIDER (see config.ts).

import Anthropic from "@anthropic-ai/sdk";
import {
  ExplainError,
  SYSTEM_PROMPT,
  buildUserMessage,
  costOf,
  highestPrice,
  type ExplainInput,
  type Explainer,
  type Price,
} from "./explainer.ts";

/** The model the server uses. The browser can't choose it. */
export const MODEL = "claude-opus-5-5";

/**
 * The most tokens Claude may write per answer, thinking included. Claude Opus 5.5
 * always thinks before it answers, and thinking is billed as output tokens.
 */
export const MAX_OUTPUT_TOKENS = 2048;

/**
 * Prices from https://platform.claude.com/docs/en/about-claude/pricing
 * Claude Opus 5 and Claude Opus 4.8 are listed because when Claude Opus 5.5
 * declines a request, one of them may answer it instead (see `fallbacks` below).
 */
const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
};

// For a model that isn't in the table, assume the highest price in it, so the
// daily budget errs on the safe side.
const HIGHEST_PRICE: Price = highestPrice(PRICES);

/** The one SDK method this file uses, typed narrowly so the tests can pass a fake. */
export interface MessagesClient {
  beta: {
    messages: {
      create(
        params: Anthropic.Beta.MessageCreateParamsNonStreaming,
      ): Promise<Anthropic.Beta.BetaMessage>;
    };
  };
}

/** Builds the request. From the browser, it takes only the code and a line number. */
export function buildExplainRequest(
  input: ExplainInput,
  visitorId: string,
): Anthropic.Beta.MessageCreateParamsNonStreaming {
  return {
    model: MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    // Medium is Claude Opus 5.5's default effort. It's written out so you can find
    // it: Stage 1 compares low, medium and high.
    output_config: { effort: "medium" },
    // If Claude Opus 5.5's safety checks decline a request, the API runs it again on
    // the model Anthropic recommends for that case, inside the same call. It's a
    // beta feature, which is why the request names a beta and goes to client.beta.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // An anonymous ID for the visitor: a hash, never the IP address itself.
    metadata: { user_id: visitorId },
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: buildUserMessage(input),
      },
    ],
  };
}

/**
 * The most one explanation could cost, used to reserve money from the daily budget.
 * A token is never shorter than a byte, so the request's size in bytes is more than
 * its number of input tokens. The total is doubled because a declined attempt and
 * the fallback attempt after it can both be billed.
 */
export function worstCaseCostUsd(input: ExplainInput, visitorId: string): number {
  const request = buildExplainRequest(input, visitorId);
  const inputBytes = Buffer.byteLength(JSON.stringify([request.system, request.messages]));
  return 2 * costOf(inputBytes, MAX_OUTPUT_TOKENS, HIGHEST_PRICE);
}

/** What a response cost, from the token counts the API reports in `usage`. */
export function costOfUsage(usage: Anthropic.Beta.BetaUsage, requestedModel: string): number {
  // When more than one attempt ran (a decline, then a fallback), `iterations` lists
  // each attempt and its model. The top-level counts cover only the last attempt.
  const attempts = usage.iterations ?? [{ ...usage, model: requestedModel }];

  let total = 0;
  for (const attempt of attempts) {
    const model = ("model" in attempt ? attempt.model : null) ?? requestedModel;
    // This server doesn't turn on prompt caching, so the two cache counts stay at 0.
    // If you add caching, price them properly: writing to the cache costs more
    // than plain input, and reading from it costs less.
    const inputTokens =
      attempt.input_tokens +
      (attempt.cache_creation_input_tokens ?? 0) +
      (attempt.cache_read_input_tokens ?? 0);
    total += costOf(inputTokens, attempt.output_tokens, PRICES[model] ?? HIGHEST_PRICE);
  }
  return total;
}

/** An Explainer that calls the real Claude API. */
export function createClaudeExplainer(client: MessagesClient): Explainer {
  return {
    model: MODEL,
    worstCaseCostUsd,
    describeError,

    async explain(input, visitorId) {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create(buildExplainRequest(input, visitorId));
      } catch (error) {
        throw toExplainError(error);
      }

      const costUsd = costOfUsage(response.usage, MODEL);

      // Check why Claude stopped before reading what it wrote.
      if (response.stop_reason === "refusal") {
        throw new ExplainError(422, "Claude declined to explain this code.", { costUsd });
      }
      const text = response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      if (text === "") {
        throw new ExplainError(502, "Claude didn't finish an explanation. Try again.", { costUsd });
      }

      return {
        text,
        truncated: response.stop_reason === "max_tokens",
        model: response.model,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        costUsd,
      };
    },
  };
}

/**
 * Turns an SDK error into a short message for the visitor. The details go in the
 * server's log, not to the browser. By the time an error gets here, the SDK has
 * already retried what was worth retrying, such as rate limits and overloads.
 */
export function toExplainError(error: unknown): ExplainError {
  const unavailable = (message: string) => new ExplainError(503, message, { cause: error });

  // The monthly spending cap of your account's usage tier. It's a kind of
  // rate-limit error, so it has to be checked before RateLimitError.
  if (error instanceof Anthropic.EnforcedSpendLimitReachedError) {
    return unavailable("AI help is paused until next month.");
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError) {
    return unavailable("Claude is busy. Try again in a minute.");
  }
  if (
    error instanceof Anthropic.CredentialsError ||
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return unavailable("AI help isn't set up on this server yet.");
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return unavailable("Couldn't reach Claude. Try again.");
  }
  // Anything else: a spend limit you set in the Console (it comes back as a 400),
  // a billing problem (402), an outage, or a mistake in the request.
  return unavailable("AI help isn't available right now.");
}

/** One line about an error, for the server's log. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);

  const parts = [error.constructor.name];
  if (error instanceof Anthropic.APIError) {
    if (error.status !== undefined) parts.push(`status=${error.status}`);
    if (error.type) parts.push(`type=${error.type}`);
    if (error.errorCode) parts.push(`code=${error.errorCode}`);
    if (error.requestID) parts.push(`request=${error.requestID}`);
  }
  const hint =
    error instanceof Anthropic.CredentialsError || error instanceof Anthropic.AuthenticationError
      ? " (sign in with `ant auth login`, or set ANTHROPIC_API_KEY)"
      : "";
  const message = error instanceof Anthropic.APIError ? (error.apiMessage ?? error.message) : error.message;
  return `${parts.join(" ")}: ${message}${hint}`;
}
