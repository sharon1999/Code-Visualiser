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

import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createProviderExplainer } from "./providers/index.ts";

const config = loadConfig();
const explainer = createProviderExplainer(config.provider);
const app = createApp({ config, explainer });

app.listen(config.port, (error) => {
  if (error) throw error;
  const { perMinute, perDay, dailyBudgetUsd } = config.limits;
  console.log(`AI server listening on http://localhost:${config.port}, using ${explainer.model}`);
  console.log(
    `Limits: ${perMinute} a minute and ${perDay} a day per visitor, $${dailyBudgetUsd} a day in total`,
  );
});
