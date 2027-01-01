// The Claude adapter: what's specific to Anthropic's SDK. The shared flow is in
// provider.ts, and the model, effort and prices are in settings.ts.

import Anthropic from "@anthropic-ai/sdk";
import type { ErrorDetails, ErrorKind, ProviderAdapter, Reply } from "./provider.ts";

type Request = Anthropic.Beta.MessageCreateParamsNonStreaming;
type Response = Anthropic.Beta.BetaMessage;

/** What a streamed message gives this adapter: each piece of text, then the whole message. */
export interface TextStream {
  on(event: "text", listener: (text: string) => void): unknown;
  finalMessage(): Promise<Response>;
}

/** The two SDK methods this adapter uses, typed narrowly so the tests can pass a fake. */
export interface MessagesClient {
  beta: {
    messages: {
      create(params: Request): Promise<Response>;
      stream(params: Request, options?: { signal?: AbortSignal }): TextStream;
    };
  };
}

export function createClaudeAdapter(client: MessagesClient): ProviderAdapter<Request, Response> {
  return {
    buildRequest,
    send: (request) => client.beta.messages.create(request),
    // The SDK's stream helper fires "text" for each new piece of the answer, and
    // finalMessage() gives the complete message, as create() would have.
    stream: (request, onText, signal) => {
      const stream = client.beta.messages.stream(request, { signal });
      stream.on("text", onText);
      return stream.finalMessage();
    },
    readResponse,
    classifyError,
    errorDetails,
  };
}

export function buildRequest(
  prompt: { system: string; user: string },
  settings: { model: string; maxOutputTokens: number; effort: "low" | "medium" | "high" },
  visitorId: string,
): Request {
  return {
    model: settings.model,
    max_tokens: settings.maxOutputTokens,
    output_config: { effort: settings.effort },
    // If Claude Opus 5.5's safety checks decline a request, the API runs it again on
    // the model Anthropic recommends for that case, inside the same call. It's a
    // beta feature, which is why the request names a beta and goes to client.beta.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // An anonymous ID for the visitor: a hash, never the IP address itself.
    metadata: { user_id: visitorId },
    system: prompt.system,
    messages: [{ role: "user", content: prompt.user }],
  };
}

export function readResponse(response: Response): Reply {
  const usage = response.usage;
  // When more than one attempt ran (a decline, then a fallback), `iterations` lists
  // each attempt and its model. The top-level counts cover only the last attempt.
  const attempts = (usage.iterations ?? [{ ...usage, model: response.model }]).map((attempt) => ({
    model: ("model" in attempt ? attempt.model : null) ?? response.model,
    // This server doesn't turn on prompt caching, so the two cache counts stay at 0.
    // If you add caching, price them properly: writing to the cache costs more
    // than plain input, and reading from it costs less.
    inputTokens:
      attempt.input_tokens +
      (attempt.cache_creation_input_tokens ?? 0) +
      (attempt.cache_read_input_tokens ?? 0),
    outputTokens: attempt.output_tokens,
  }));

  return {
    // Join the text blocks; thinking blocks are skipped.
    text: response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join(""),
    stop:
      response.stop_reason === "refusal"
        ? "refused"
        : response.stop_reason === "max_tokens"
          ? "truncated"
          : "done",
    model: response.model,
    attempts,
  };
}

export function classifyError(error: unknown): ErrorKind {
  // The monthly spending cap of your account's usage tier. It's a kind of
  // rate-limit error, so it has to be checked before RateLimitError.
  if (error instanceof Anthropic.EnforcedSpendLimitReachedError) return "out-of-credits";
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError) {
    return "busy";
  }
  if (
    error instanceof Anthropic.CredentialsError ||
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return "not-set-up";
  }
  if (error instanceof Anthropic.APIConnectionError) return "unreachable";
  // Anything else: a spend limit you set in the Console (it comes back as a 400),
  // a billing problem (402), an outage, or a mistake in the request.
  return "other";
}

export function errorDetails(error: unknown): ErrorDetails | null {
  const hint =
    error instanceof Anthropic.CredentialsError || error instanceof Anthropic.AuthenticationError
      ? "sign in with `ant auth login`, or set ANTHROPIC_API_KEY"
      : undefined;
  if (error instanceof Anthropic.APIError) {
    return {
      status: error.status,
      type: error.type ?? undefined,
      code: error.errorCode ?? undefined,
      requestId: error.requestID ?? undefined,
      message: error.apiMessage ?? error.message,
      hint,
    };
  }
  if (error instanceof Anthropic.AnthropicError) return { message: error.message, hint };
  return null;
}
