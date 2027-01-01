/**
 * Calls the AI server's /api/explain/stream, which sends the answer as the
 * model writes it.
 *
 * In development the address is relative (`/api/explain/stream`) and Vite
 * forwards it to the AI server, which `npm run dev` starts too. In production
 * it's the deployed server, from VITE_AI_SERVER_URL. An address isn't a secret,
 * so a VITE_ variable is fine for it. The API key never comes near this file:
 * it lives only on the server.
 */

import type { StepContext } from "./stepContext";

/**
 * The longest program the server accepts. It matches the server's default
 * MAX_CODE_CHARS; if you raise that on the server, raise this too.
 */
export const MAX_CODE_CHARS = 10_000;

export interface ExplainRequest {
  code: string;
  line: number;
  step: StepContext;
}

export interface ExplainUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export type ExplainResult =
  | {
      ok: true;
      explanation: string;
      truncated: boolean;
      remainingToday: number;
      usage: ExplainUsage;
    }
  | { ok: false; error: string };

/** The server's base address, without a trailing slash. Empty means the same origin. */
export function serverUrl(env: { VITE_AI_SERVER_URL?: string } = {
  // Read the one variable by name: passing import.meta.env itself would make Vite
  // copy every VITE_ variable into the bundle, including ones Vercel adds.
  VITE_AI_SERVER_URL: import.meta.env.VITE_AI_SERVER_URL,
}): string {
  return (env.VITE_AI_SERVER_URL ?? "").trim().replace(/\/+$/, "");
}

const UNREACHABLE = import.meta.env.DEV
  ? "Couldn't reach the AI server. Check the [server] lines where npm run dev is running."
  : "Couldn't reach the AI server. Try again in a minute.";

const NOT_UNDERSTOOD = "The AI server sent an answer this app doesn't understand.";
const CUT_OFF = "The answer was cut off. Try again.";

export interface ExplainOptions {
  /** Called with each new piece of the answer as the model writes it. */
  onText?: (text: string) => void;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

/**
 * Asks the server to explain one step, streaming the answer: `onText` gets each
 * new piece as it arrives, and the promise resolves with the whole answer once
 * it's done.
 *
 * Never throws for a failed request: it returns `{ ok: false, error }` with a
 * message to show. It does throw an AbortError when `signal` aborts, so callers
 * can tell "cancelled" from "failed".
 */
export async function requestExplanation(
  request: ExplainRequest,
  options: ExplainOptions = {},
): Promise<ExplainResult> {
  const { onText = () => {}, signal, fetchFn = fetch, baseUrl = serverUrl() } = options;

  let response: Response;
  try {
    response = await fetchFn(`${baseUrl}/api/explain/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return { ok: false, error: UNREACHABLE };
  }

  try {
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && type.startsWith("text/event-stream") && response.body) {
      return await readStream(response.body, onText);
    }
    // Anything refused before the model started (bad input, limits, budget)
    // comes back as a normal JSON error.
    return await readJsonError(response);
  } catch (error) {
    if (signal?.aborted) throw error;
    // The connection dropped partway, or the body wasn't what the server sends.
    return { ok: false, error: CUT_OFF };
  }
}

/** Reads the server's events: `text` pieces, then one `done` or `error`. */
async function readStream(
  body: ReadableStream<Uint8Array>,
  onText: (text: string) => void,
): Promise<ExplainResult> {
  let explanation = "";
  for await (const { event, data } of readEvents(body)) {
    const fields = data as Record<string, unknown>;
    if (event === "text" && typeof fields.text === "string") {
      explanation += fields.text;
      onText(fields.text);
    } else if (event === "done") {
      return {
        ok: true,
        explanation: explanation.trim(),
        truncated: fields.truncated === true,
        remainingToday: Number(fields.remainingToday),
        usage: fields.usage as ExplainUsage,
      };
    } else if (event === "error") {
      return { ok: false, error: typeof fields.error === "string" ? fields.error : NOT_UNDERSTOOD };
    }
  }
  // The stream ended without saying it was done.
  return { ok: false, error: CUT_OFF };
}

/**
 * Splits a Server-Sent Events body into events as the bytes arrive. Each event
 * is an `event:` line and a `data:` line holding JSON, ended by a blank line.
 */
export async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<{ event: string; data: unknown }> {
  const reader = body.getReader();
  // `stream: true` keeps a character that's split between two chunks intact.
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // A chunk can hold several events, or stop halfway through one: keep the
      // unfinished part for the next chunk.
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
        }
        if (data.length > 0) yield { event, data: JSON.parse(data.join("\n")) };
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * The server answers every refusal in JSON. Anything else came from something in
 * between, such as Vite's proxy when the server isn't running.
 */
async function readJsonError(response: Response): Promise<ExplainResult> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
  if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") {
    return { ok: false, error: body.error };
  }
  return { ok: false, error: NOT_UNDERSTOOD };
}
