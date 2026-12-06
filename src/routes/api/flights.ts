import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createFileRoute } from '@tanstack/react-router'
import { demoResponse } from '../../../server/demo.ts'
import { demo, env } from '../../../server/env.ts'
import { FlightyAccessError, fetchFlights } from '../../../server/flighty.ts'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

// Flights need Node: server/flighty.ts spawns flighty-mcp (Python, stdio MCP) and parses its output.
export const Route = createFileRoute('/api/flights')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (demo) return (await demoResponse(request))!
        const dir = env.FLIGHTY_MCP_DIR
        if (!dir) return Response.json({ error: 'FLIGHTY_MCP_DIR is not set in .env.local' }, { status: 501 })
        if (!existsSync(join(dir, 'main.py')))
          return Response.json({ error: `FLIGHTY_MCP_DIR in .env.local (${dir}) is not a flighty-mcp checkout` }, { status: 501 })

        const url = new URL(request.url)
        const since = url.searchParams.get('since') ?? ''
        const until = url.searchParams.get('until') ?? new Date().toISOString().slice(0, 10)
        if (!ISO_DATE.test(since) || !ISO_DATE.test(until))
          return Response.json({ error: 'since/until must be YYYY-MM-DD' }, { status: 400 })

        try {
          return Response.json({ flights: await fetchFlights(dir, since, until) })
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          return Response.json({ error: msg }, { status: e instanceof FlightyAccessError ? 403 : 502 })
        }
      },
    },
  },
})
