import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// API keys live in .env.local (gitignored) WITHOUT the VITE_ prefix, so they are
// never bundled into client code. The dev server proxies requests and attaches them.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const missing = ['OCTOPUS_API_KEY', 'OCTOPUS_ACCOUNT', 'CLIMATIQ_API_KEY'].filter((k) => !env[k])
  if (missing.length) console.warn(`\n⚠  Missing in .env.local: ${missing.join(', ')}\n`)

  const octopusAuth = 'Basic ' + Buffer.from(`${env.OCTOPUS_API_KEY ?? ''}:`).toString('base64')

  return {
    plugins: [react()],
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
          rewrite: (p) => p.replace(/^\/api\/climatiq/, '/data/v1'),
          headers: { Authorization: `Bearer ${env.CLIMATIQ_API_KEY ?? ''}` },
        },
      },
    },
  }
})
