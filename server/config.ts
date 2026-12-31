// Settings for the AI server, read from environment variables.
//
// Every setting has a default, so `npm run dev:server` works without any setup.
// To change one locally, put it in server/.env (git ignores .env files), e.g.:
//
//   AI_PROVIDER=openai
//   DAILY_BUDGET_USD=0.5
//   LIMIT_PER_DAY=10
//
// On a hosting service, set them in its dashboard instead.

/** Which company's model explains the code. */
export type Provider = "anthropic" | "openai";

export interface ServerConfig {
  /**
   * "anthropic" for Claude (providers/claude.ts) or "openai" for GPT (providers/openai.ts). Each one
   * reads its own key: ANTHROPIC_API_KEY or OPENAI_API_KEY.
   */
  provider: Provider;
  /** Port to listen on. Hosting services usually set PORT themselves. */
  port: number;
  /**
   * Websites allowed to call this server from a browser on another domain (CORS),
   * such as "https://code-visualiser-iota.vercel.app". Locally you need none:
   * Vite forwards /api requests to this server, so the browser sees one origin.
   */
  allowedOrigins: string[];
  /**
   * How many proxies sit between the internet and this server: 0 when you run it
   * yourself, usually 1 behind a hosting service's load balancer. Express uses it
   * to find the visitor's real IP address in the X-Forwarded-For header. Set it
   * too high and visitors can fake their IP address, and with it the limits.
   */
  trustProxy: number;
  limits: Limits;
}

export interface Limits {
  /** Explanations one visitor may ask for per minute. */
  perMinute: number;
  /** Explanations one visitor may ask for per day (UTC). */
  perDay: number;
  /** The most the server spends on the AI per day (UTC), for all visitors together, in US dollars. */
  dailyBudgetUsd: number;
  /** The longest program, in characters, that the server sends to the AI. */
  maxCodeChars: number;
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env): ServerConfig {
  return {
    provider: readProvider(env),
    port: readNumber(env, "PORT", 8787, { integer: true, min: 0 }),
    allowedOrigins: (env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim().replace(/\/+$/, ""))
      .filter((origin) => origin !== ""),
    trustProxy: readNumber(env, "TRUST_PROXY", 0, { integer: true, min: 0 }),
    limits: {
      perMinute: readNumber(env, "LIMIT_PER_MINUTE", 5, { integer: true, min: 1 }),
      perDay: readNumber(env, "LIMIT_PER_DAY", 20, { integer: true, min: 1 }),
      dailyBudgetUsd: readNumber(env, "DAILY_BUDGET_USD", 1, { min: 0 }),
      maxCodeChars: readNumber(env, "MAX_CODE_CHARS", 10_000, { integer: true, min: 1 }),
    },
  };
}

function readProvider(env: Env): Provider {
  const raw = env.AI_PROVIDER?.trim().toLowerCase();
  if (raw === undefined || raw === "") return "anthropic";
  if (raw === "anthropic" || raw === "openai") return raw;
  throw new Error(`AI_PROVIDER must be "anthropic" or "openai", but it is "${env.AI_PROVIDER}"`);
}

function readNumber(
  env: Env,
  name: string,
  fallback: number,
  rules: { integer?: boolean; min: number },
): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;

  const value = Number(raw);
  const valid =
    Number.isFinite(value) && value >= rules.min && (!rules.integer || Number.isInteger(value));
  if (!valid) {
    const kind = rules.integer ? "a whole number" : "a number";
    throw new Error(`${name} must be ${kind} of at least ${rules.min}, but it is "${raw}"`);
  }
  return value;
}
