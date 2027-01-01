// The OpenAI adapter: what's specific to OpenAI's SDK and its Responses API. The
// shared flow is in provider.ts, and the model, effort and prices are in
// settings.ts. Read it side by side with claude.ts: the shapes differ, the jobs
// are the same.

import OpenAI from "openai";
import type { ErrorDetails, ErrorKind, ProviderAdapter, Reply } from "./provider.ts";

// The request without `stream`: create() sends it as is, and stream() adds
// `stream: true` itself.
type Request = Omit<OpenAI.Responses.ResponseCreateParams, "stream">;
type Response = OpenAI.Responses.Response;

/** What a streamed response gives this adapter: each piece of text, then the whole response. */
export interface TextStream {
  on(event: "response.output_text.delta", listener: (event: { delta: string }) => void): unknown;
  finalResponse(): Promise<Response>;
}

/** The two SDK methods this adapter uses, typed narrowly so the tests can pass a fake. */
export interface ResponsesClient {
  responses: {
    create(params: Request): Promise<Response>;
    stream(params: Request, options?: { signal?: AbortSignal }): TextStream;
  };
}

export function createOpenAIAdapter(client: ResponsesClient): ProviderAdapter<Request, Response> {
  return {
    buildRequest,
    send: (request) => client.responses.create(request),
    // The Responses API streams typed events. Only the answer's text matters here;
    // finalResponse() gives the complete response, as create() would have.
    stream: (request, onText, signal) => {
      const stream = client.responses.stream(request, { signal });
      stream.on("response.output_text.delta", (event) => onText(event.delta));
      return stream.finalResponse();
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
    max_output_tokens: settings.maxOutputTokens,
    reasoning: { effort: settings.effort },
    // OpenAI keeps responses for 30 days unless told not to. This server never
    // reads them back, so there's no reason to store visitors' code.
    store: false,
    // An anonymous ID for the visitor: a hash, never the IP address itself. It lets
    // OpenAI tell one abusive visitor from the rest of your traffic.
    safety_identifier: visitorId,
    // The Responses API's name for the system prompt.
    instructions: prompt.system,
    input: [{ role: "user", content: prompt.user }],
  };
}

export function readResponse(response: Response): Reply {
  const refused =
    response.incomplete_details?.reason === "content_filter" ||
    response.output.some(
      (item) => item.type === "message" && item.content.some((part) => part.type === "refusal"),
    );
  return {
    // `output_text` joins every text part of the answer and skips the reasoning.
    text: response.output_text,
    stop: refused
      ? "refused"
      : response.incomplete_details?.reason === "max_output_tokens"
        ? "truncated"
        : "done",
    model: response.model,
    // `input_tokens` already includes cached tokens, and `output_tokens` already
    // includes reasoning. Cached input really costs less, so pricing it all at the
    // full rate errs on the safe side.
    attempts: response.usage
      ? [
          {
            model: response.model,
            inputTokens: response.usage.input_tokens,
            outputTokens: response.usage.output_tokens,
          },
        ]
      : [],
  };
}

export function classifyError(error: unknown): ErrorKind {
  // Out of credits. OpenAI sends it as a 429, so check it before RateLimitError.
  if (error instanceof OpenAI.RateLimitError && error.code === "insufficient_quota") {
    return "out-of-credits";
  }
  if (error instanceof OpenAI.RateLimitError || error instanceof OpenAI.InternalServerError) {
    return "busy";
  }
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return "not-set-up";
  }
  if (error instanceof OpenAI.APIConnectionError) return "unreachable";
  // Without a key, the SDK throws a plain OpenAIError before sending anything.
  if (error instanceof OpenAI.OpenAIError && !(error instanceof OpenAI.APIError)) return "not-set-up";
  return "other";
}

export function errorDetails(error: unknown): ErrorDetails | null {
  const missingKey =
    error instanceof OpenAI.AuthenticationError ||
    (error instanceof OpenAI.OpenAIError && !(error instanceof OpenAI.APIError));
  const hint = missingKey ? "set OPENAI_API_KEY in server/.env" : undefined;
  if (error instanceof OpenAI.APIError) {
    return {
      status: error.status,
      type: error.type,
      code: error.code ?? undefined,
      requestId: error.requestID ?? undefined,
      message: error.message,
      hint,
    };
  }
  if (error instanceof OpenAI.OpenAIError) return { message: error.message, hint };
  return null;
}
