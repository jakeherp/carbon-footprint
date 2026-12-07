import { createFileRoute } from '@tanstack/react-router'
import { demoResponse } from '../../../server/demo.ts'
import { demo, env } from '../../../server/env.ts'
import { forward, pathAfter } from '../../../server/proxy.ts'

// /api/octopus/* → api.octopus.energy/v1/* with Basic auth. /api/octopus/account/ is a shortcut, so the
// account number stays server-side too.
export const Route = createFileRoute('/api/octopus/$')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (demo) return (await demoResponse(request)) ?? Response.json({ error: 'Not simulated in demo mode' }, { status: 404 })
        let path = pathAfter(request, '/api/octopus')
        if (!path.endsWith('/')) path += '/' // Octopus redirects paths without a trailing slash
        if (path === '/account/') path = `/accounts/${env.OCTOPUS_ACCOUNT}/`
        const auth = 'Basic ' + Buffer.from(`${env.OCTOPUS_API_KEY ?? ''}:`).toString('base64')
        return forward(request, `https://api.octopus.energy/v1${path}`, { Authorization: auth })
      },
    },
  },
})
