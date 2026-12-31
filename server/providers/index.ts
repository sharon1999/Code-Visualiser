// The registry: which adapter goes with which provider. To add a provider, add
// its name to `Provider` in config.ts, its values to settings.ts, an adapter file
// here, and one entry below.

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { Provider } from "../config.ts";
import type { Explainer } from "../explainer.ts";
import { createClaudeAdapter } from "./claude.ts";
import { createOpenAIAdapter } from "./openai.ts";
import { createExplainer } from "./provider.ts";
import { PROVIDER_SETTINGS } from "./settings.ts";

/** Creates the real Explainer for a provider, with its SDK client. */
export function createProviderExplainer(provider: Provider, env = process.env): Explainer {
  const settings = PROVIDER_SETTINGS[provider];
  switch (provider) {
    case "anthropic":
      // The SDK finds credentials by itself: ANTHROPIC_API_KEY, or your
      // `ant auth login` sign-in on your own machine.
      return createExplainer(settings, createClaudeAdapter(new Anthropic()));
    case "openai":
      // The OpenAI client refuses to start without a key, so say where it goes.
      if (!env.OPENAI_API_KEY) {
        throw new Error("AI_PROVIDER is openai, but OPENAI_API_KEY isn't set. Put it in server/.env.");
      }
      return createExplainer(settings, createOpenAIAdapter(new OpenAI()));
  }
}
