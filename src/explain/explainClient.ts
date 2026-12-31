/**
 * Calls the AI server's /api/explain.
 *
 * In development the address is relative (`/api/explain`) and Vite forwards it
 * to the AI server, which `npm run dev` starts too. In production it's the
 * deployed server, from VITE_AI_SERVER_URL. An address isn't a secret, so a VITE_ variable is fine
 * for it. The API key never comes near this file: it lives only on the server.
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
export function serverUrl(env: { VITE_AI_SERVER_URL?: string } = import.meta.env): string {
  return (env.VITE_AI_SERVER_URL ?? "").trim().replace(/\/+$/, "");
}

const UNREACHABLE = import.meta.env.DEV
  ? "Couldn't reach the AI server. Check the [server] lines where npm run dev is running."
  : "Couldn't reach the AI server. Try again in a minute.";

/**
 * Asks the server to explain one step. Never throws for a failed request: it
 * returns `{ ok: false, error }` with a message to show. It does throw an
 * AbortError when `signal` aborts, so callers can tell "cancelled" from "failed".
 */
export async function requestExplanation(
  request: ExplainRequest,
  options: { signal?: AbortSignal; fetchFn?: typeof fetch; baseUrl?: string } = {},
): Promise<ExplainResult> {
  const { signal, fetchFn = fetch, baseUrl = serverUrl() } = options;

  let response: Response;
  try {
    response = await fetchFn(`${baseUrl}/api/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return { ok: false, error: UNREACHABLE };
  }

  // The server always answers in JSON. Anything else came from something in
  // between, such as Vite's proxy when the server isn't running.
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    return { ok: false, error: UNREACHABLE };
  }

  if (typeof body === "object" && body !== null && "ok" in body) {
    const result = body as ExplainResult;
    if (result.ok && typeof result.explanation === "string") return result;
    if (!result.ok && typeof result.error === "string") return result;
  }
  return { ok: false, error: "The AI server sent an answer this app doesn't understand." };
}
