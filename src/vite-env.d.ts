/// <reference types="vite/client" />

// Settings the frontend reads at build time. Vite copies every VITE_ variable
// into the JavaScript that visitors download, so none of them may be a secret.
interface ImportMetaEnv {
  /** The deployed AI server's address, e.g. https://code-visualiser-ai.onrender.com. Empty in development. */
  readonly VITE_AI_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
