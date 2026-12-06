import { createFileRoute } from '@tanstack/react-router'
import { env } from '../../../server/env.ts'
import { forward, pathAfter } from '../../../server/proxy.ts'

// /api/ollama/* → the local LLM (Ollama, e.g. on a Jetson). Same-origin, so the browser needs no CORS.
// Not simulated in demo mode: the advice always comes from a real model.
const handle = ({ request }: { request: Request }) =>
  forward(request, `${env.OLLAMA_URL || 'http://localhost:11434'}${pathAfter(request, '/api/ollama')}`)

export const Route = createFileRoute('/api/ollama/$')({
  server: { handlers: { GET: handle, POST: handle } },
})
