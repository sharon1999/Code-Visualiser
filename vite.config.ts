import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // In development, Vite forwards /api requests to the AI server
    // (npm run dev:server), so the browser talks to a single origin.
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
})
