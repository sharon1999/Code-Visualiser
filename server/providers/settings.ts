// The values for each AI provider: which model, how long an answer may be, how
// hard it thinks, and what it costs. Change a model or a price here; the code
// that uses them is in provider.ts and each provider's adapter.
//
// When you change a model, check its prices at `pricesUrl` and update `prices`:
// the daily budget is only as right as these numbers.

import type { Provider } from "../config.ts";
import type { ProviderSettings } from "./provider.ts";

export const PROVIDER_SETTINGS: Record<Provider, ProviderSettings> = {
  anthropic: {
    label: "Claude",
    model: "claude-opus-5-5",
    // Claude Opus 5.5 always thinks before it answers, and thinking is billed as output.
    maxOutputTokens: 2048,
    // Medium is Claude Opus 5.5's default. Stage 1 compares low, medium and high.
    effort: "medium",
    // When Claude Opus 5.5 declines a request, the API can run it again on another
    // model inside the same call (see claude.ts), and both attempts are billed.
    maxBilledAttempts: 2,
    // Claude Opus 5 and Claude Opus 4.8 are listed because they're the models that
    // may answer instead.
    prices: {
      "claude-opus-5-5": { input: 4, output: 20 },
      "claude-opus-5": { input: 5, output: 25 },
      "claude-opus-4-8": { input: 5, output: 25 },
    },
    pricesUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
  },

  openai: {
    label: "OpenAI",
    model: "gpt-5.4-mini",
    // GPT-5 models reason before they answer, and reasoning is billed as output.
    maxOutputTokens: 2048,
    // Explaining one step is easy, so low keeps it fast and cheap.
    effort: "low",
    maxBilledAttempts: 1,
    prices: {
      "gpt-5.4-mini": { input: 0.75, output: 4.5 },
    },
    pricesUrl: "https://developers.openai.com/api/docs/models/gpt-5.4-mini",
  },
};
