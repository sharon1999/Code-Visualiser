// Starts the AI server.
//
//   npm run dev:server     restarts by itself when you edit a file
//   npm run start:server   for production
//
// AI_PROVIDER picks the model: "anthropic" (the default) for Claude, or "openai".
//
// Credentials: each SDK finds them by itself.
//   Claude: your `ant auth login` sign-in on your machine, or ANTHROPIC_API_KEY.
//   OpenAI: OPENAI_API_KEY.
// Locally they go in server/.env. On a hosting service they're environment
// variables. The key never goes near the frontend: not in its code, and not in a
// VITE_ variable.

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { createApp } from "./app.ts";
import { createClaudeExplainer } from "./claude.ts";
import { loadConfig } from "./config.ts";
import type { Explainer } from "./explainer.ts";
import { createOpenAIExplainer } from "./openai.ts";

const config = loadConfig();

function createExplainer(): Explainer {
  if (config.provider === "openai") {
    // The OpenAI client refuses to start without a key, so say where it goes.
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("AI_PROVIDER is openai, but OPENAI_API_KEY isn't set. Put it in server/.env.");
    }
    return createOpenAIExplainer(new OpenAI());
  }
  return createClaudeExplainer(new Anthropic());
}

const explainer = createExplainer();
const app = createApp({ config, explainer });

app.listen(config.port, (error) => {
  if (error) throw error;
  const { perMinute, perDay, dailyBudgetUsd } = config.limits;
  console.log(`AI server listening on http://localhost:${config.port}, using ${explainer.model}`);
  console.log(
    `Limits: ${perMinute} a minute and ${perDay} a day per visitor, $${dailyBudgetUsd} a day in total`,
  );
});
