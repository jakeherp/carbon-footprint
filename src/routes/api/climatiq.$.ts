import { createFileRoute } from '@tanstack/react-router'
import { demoResponse } from '../../../server/demo.ts'
import { demo, env } from '../../../server/env.ts'
import { forward, pathAfter } from '../../../server/proxy.ts'

// /api/climatiq/* → api.climatiq.io/* with the Bearer key
async function handle({ request }: { request: Request }) {
  if (demo) return (await demoResponse(request)) ?? Response.json({ error: 'Not simulated in demo mode' }, { status: 404 })
  return forward(request, `https://api.climatiq.io${pathAfter(request, '/api/climatiq')}`, {
    Authorization: `Bearer ${env.CLIMATIQ_API_KEY ?? ''}`,
  })
}

export const Route = createFileRoute('/api/climatiq/$')({
  server: { handlers: { GET: handle, POST: handle } },
})
