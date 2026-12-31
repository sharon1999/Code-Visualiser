// Everything that talks to OpenAI lives in this file: the model, the request,
// and what each answer cost. It's the same job as claude.ts, done with OpenAI's
// Responses API, so the two files are worth reading side by side. The prompt
// and the `Explainer` interface come from explainer.ts.

import OpenAI from "openai";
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
export const MODEL = "gpt-5.4-mini";

/**
 * The most tokens the model may write per answer, reasoning included. Like Claude,
 * GPT-5 models reason before they answer, and reasoning is billed as output tokens.
 */
export const MAX_OUTPUT_TOKENS = 2048;

/**
 * Prices from https://developers.openai.com/api/docs/models/gpt-5.4-mini
 * Check them against https://openai.com/api/pricing/ when you change MODEL.
 */
const PRICES: Record<string, Price> = {
  "gpt-5.4-mini": { input: 0.75, output: 4.5 },
};

/**
 * For a model that isn't in the table, assume this. It's well above the table on
 * purpose: OpenAI reports a dated model name, such as "gpt-5.4-mini-2026-03-17",
 * and a mistake here should overspend the estimate, not the budget.
 */
const UNKNOWN_MODEL_PRICE: Price = (() => {
  const highest = highestPrice(PRICES);
  return { input: highest.input * 4, output: highest.output * 4 };
})();

/** The one SDK method this file uses, typed narrowly so the tests can pass a fake. */
export interface ResponsesClient {
  responses: {
    create(params: OpenAI.Responses.ResponseCreateParamsNonStreaming): Promise<OpenAI.Responses.Response>;
  };
}

/** Builds the request. From the browser, it takes only the code and a line number. */
export function buildExplainRequest(
  input: ExplainInput,
  visitorId: string,
): OpenAI.Responses.ResponseCreateParamsNonStreaming {
  return {
    model: MODEL,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    // How hard the model thinks before it answers. Explaining one line is easy, so
    // low keeps it fast and cheap. Stage 1 compares low, medium and high.
    reasoning: { effort: "low" },
    // OpenAI keeps responses for 30 days unless told not to. This server never
    // reads them back, so there's no reason to store visitors' code.
    store: false,
    // An anonymous ID for the visitor: a hash, never the IP address itself. It lets
    // OpenAI tell one abusive visitor from the rest of your traffic.
    safety_identifier: visitorId,
    // The Responses API's name for the system prompt.
    instructions: SYSTEM_PROMPT,
    input: [{ role: "user", content: buildUserMessage(input) }],
  };
}

/**
 * The most one explanation could cost, used to reserve money from the daily budget.
 * A token is never shorter than a byte, so the request's size in bytes is more than
 * its number of input tokens.
 */
export function worstCaseCostUsd(input: ExplainInput, visitorId: string): number {
  const request = buildExplainRequest(input, visitorId);
  const inputBytes = Buffer.byteLength(JSON.stringify([request.instructions, request.input]));
  return costOf(inputBytes, MAX_OUTPUT_TOKENS, priceOf(MODEL));
}

/**
 * What a response cost, from the token counts the API reports in `usage`.
 * `input_tokens` already includes any cached tokens, and `output_tokens` already
 * includes reasoning. Cached input really costs less, so pricing it all at the
 * full rate errs on the safe side.
 */
export function costOfUsage(usage: OpenAI.Responses.ResponseUsage | undefined, model: string): number {
  if (!usage) return 0;
  return costOf(usage.input_tokens, usage.output_tokens, priceOf(model));
}

/** The price of a model, including dated names like "gpt-5.4-mini-2026-03-17". */
function priceOf(model: string): Price {
  const base = model.replace(/-\d{4}-\d{2}-\d{2}$/, "");
  return PRICES[base] ?? UNKNOWN_MODEL_PRICE;
}

/** An Explainer that calls the real OpenAI API. */
export function createOpenAIExplainer(client: ResponsesClient): Explainer {
  return {
    model: MODEL,
    worstCaseCostUsd,
    describeError,

    async explain(input, visitorId) {
      let response: OpenAI.Responses.Response;
      try {
        response = await client.responses.create(buildExplainRequest(input, visitorId));
      } catch (error) {
        throw toExplainError(error);
      }

      const costUsd = costOfUsage(response.usage, response.model);

      // Check why the model stopped before reading what it wrote.
      const refused = response.output.some(
        (item) => item.type === "message" && item.content.some((part) => part.type === "refusal"),
      );
      if (refused || response.incomplete_details?.reason === "content_filter") {
        throw new ExplainError(422, "The AI declined to explain this code.", { costUsd });
      }
      // `output_text` joins every text part of the answer and skips the reasoning.
      const text = response.output_text.trim();
      if (text === "") {
        throw new ExplainError(502, "The AI didn't finish an explanation. Try again.", { costUsd });
      }

      return {
        text,
        truncated: response.incomplete_details?.reason === "max_output_tokens",
        model: response.model,
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
        costUsd,
      };
    },
  };
}

/**
 * Turns an SDK error into a short message for the visitor. The details go in the
 * server's log, not to the browser. By the time an error gets here, the SDK has
 * already retried what was worth retrying, such as rate limits and server errors.
 */
export function toExplainError(error: unknown): ExplainError {
  const unavailable = (message: string) => new ExplainError(503, message, { cause: error });

  // Out of credits. OpenAI sends it as a 429, so check it before RateLimitError.
  if (error instanceof OpenAI.RateLimitError && error.code === "insufficient_quota") {
    return unavailable("AI help is paused for now.");
  }
  if (error instanceof OpenAI.RateLimitError || error instanceof OpenAI.InternalServerError) {
    return unavailable("The AI is busy. Try again in a minute.");
  }
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return unavailable("AI help isn't set up on this server yet.");
  }
  // Without a key, the SDK throws a plain OpenAIError before sending anything.
  if (error instanceof OpenAI.OpenAIError && !(error instanceof OpenAI.APIError)) {
    return unavailable("AI help isn't set up on this server yet.");
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return unavailable("Couldn't reach the AI. Try again.");
  }
  return unavailable("AI help isn't available right now.");
}

/** One line about an error, for the server's log. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);

  const parts = [error.constructor.name];
  if (error instanceof OpenAI.APIError) {
    if (error.status !== undefined) parts.push(`status=${error.status}`);
    if (error.type) parts.push(`type=${error.type}`);
    if (error.code) parts.push(`code=${error.code}`);
    if (error.requestID) parts.push(`request=${error.requestID}`);
  }
  const missingKey =
    error instanceof OpenAI.AuthenticationError ||
    (error instanceof OpenAI.OpenAIError && !(error instanceof OpenAI.APIError));
  const hint = missingKey ? " (set OPENAI_API_KEY in server/.env)" : "";
  return `${parts.join(" ")}: ${error.message}${hint}`;
}
