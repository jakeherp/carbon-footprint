import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { isDemo } from './server/demo.ts'
import { apiPlugin } from './server/plugin.ts'

// API keys live in .env.local (gitignored) WITHOUT the VITE_ prefix, so they are
// never bundled into client code. The dev server proxies requests and attaches them.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (isDemo(env)) console.info('\n  Demo mode: synthetic data. Add keys to .env.local for live data (see .env.example).\n')

  const octopusAuth = 'Basic ' + Buffer.from(`${env.OCTOPUS_API_KEY ?? ''}:`).toString('base64')

  return {
    plugins: [react(), apiPlugin(env)],
    server: {
      proxy: {
        '/api/octopus': {
          target: 'https://api.octopus.energy',
          changeOrigin: true,
          // /api/octopus/account/ is a shortcut so the account number stays server-side too
          rewrite: (p) =>
            p
              .replace(/^\/api\/octopus\/account\/?$/, `/v1/accounts/${env.OCTOPUS_ACCOUNT}/`)
              .replace(/^\/api\/octopus/, '/v1'),
          headers: { Authorization: octopusAuth },
        },
        '/api/climatiq': {
          target: 'https://api.climatiq.io',
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/api\/climatiq/, ''),
          headers: { Authorization: `Bearer ${env.CLIMATIQ_API_KEY ?? ''}` },
        },
        // Local LLM (Ollama, e.g. on a Jetson). Same-origin path avoids CORS from the browser.
        '/api/ollama': {
          target: env.OLLAMA_URL || 'http://localhost:11434',
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/api\/ollama/, ''),
        },
      },
    },
  }
})
