import { createFileRoute } from '@tanstack/react-router'
import { demo, env } from '../../../server/env.ts'

export const Route = createFileRoute('/api/config')({
  server: {
    handlers: {
      GET: () =>
        Response.json({
          demo,
          ollamaModel: env.OLLAMA_MODEL || 'qwen3.5:4b',
          flightsEnabled: demo || Boolean(env.FLIGHTY_MCP_DIR),
        }),
    },
  },
})
