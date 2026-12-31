// Starts the AI server.
//
//   npm run dev:server     restarts by itself when you edit a file
//   npm run start:server   for production
//
// Credentials: the SDK finds them by itself. On your machine that's your
// `ant auth login` sign-in, or ANTHROPIC_API_KEY in server/.env. On a hosting
// service it's an ANTHROPIC_API_KEY environment variable. The key never goes near
// the frontend: not in its code, and not in a VITE_ variable.

import Anthropic from "@anthropic-ai/sdk";
import { createApp } from "./app.ts";
import { MODEL, createClaudeExplainer } from "./claude.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
const app = createApp({ config, explainer: createClaudeExplainer(new Anthropic()) });

app.listen(config.port, (error) => {
  if (error) throw error;
  const { perMinute, perDay, dailyBudgetUsd } = config.limits;
  console.log(`AI server listening on http://localhost:${config.port}, using ${MODEL}`);
  console.log(
    `Limits: ${perMinute} a minute and ${perDay} a day per visitor, $${dailyBudgetUsd} a day in total`,
  );
});
