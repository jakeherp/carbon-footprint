// Dev-server API routes that need Node (spawning the flighty-mcp process). Mounted by vite.config.ts.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { demoMiddleware, isDemo } from './demo.ts'
import { FlightyAccessError, fetchFlights } from './flighty.ts'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function apiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'carbon-footprint-api',
    configureServer(server) {
      const demo = isDemo(env)
      // Registered before Vite's proxy, so in demo mode no Octopus/Climatiq/Flighty request leaves the machine
      if (demo) server.middlewares.use(demoMiddleware())

      server.middlewares.use('/api/config', (_req, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            demo,
            ollamaModel: env.OLLAMA_MODEL || 'qwen3.5:4b',
            flightsEnabled: demo || Boolean(env.FLIGHTY_MCP_DIR),
          }),
        )
      })
      server.middlewares.use('/api/flights', async (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        const dir = env.FLIGHTY_MCP_DIR
        if (!dir) return send(501, { error: 'FLIGHTY_MCP_DIR is not set in .env.local' })
        if (!existsSync(join(dir, 'main.py')))
          return send(501, { error: `FLIGHTY_MCP_DIR in .env.local (${dir}) is not a flighty-mcp checkout` })

        const url = new URL(req.url ?? '', 'http://localhost')
        const since = url.searchParams.get('since') ?? ''
        const until = url.searchParams.get('until') ?? new Date().toISOString().slice(0, 10)
        if (!ISO_DATE.test(since) || !ISO_DATE.test(until)) return send(400, { error: 'since/until must be YYYY-MM-DD' })

        try {
          send(200, { flights: await fetchFlights(dir, since, until) })
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          send(e instanceof FlightyAccessError ? 403 : 502, { error: msg })
        }
      })
    },
  }
}
