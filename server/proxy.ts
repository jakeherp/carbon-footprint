// Forwards a same-origin /api/* request to an upstream API, adding credentials on the server.
// Replaces the Vite dev-server proxy, so the same code works in `pnpm dev` and a production build.

const FORWARDED_REQUEST_HEADERS = ['content-type', 'accept']
const FORWARDED_RESPONSE_HEADERS = ['content-type', 'cache-control']

export async function forward(request: Request, target: string, headers: Record<string, string> = {}) {
  const init: RequestInit = { method: request.method, headers: { ...pick(request.headers, FORWARDED_REQUEST_HEADERS), ...headers } }
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.text()
  try {
    const res = await fetch(target + new URL(request.url).search, init)
    // fetch has already decompressed the body, so content-encoding/length must not be copied
    return new Response(res.body, { status: res.status, headers: pick(res.headers, FORWARDED_RESPONSE_HEADERS) })
  } catch (e) {
    return Response.json({ error: `Upstream unreachable: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 })
  }
}

function pick(headers: Headers, names: string[]) {
  const out: Record<string, string> = {}
  for (const n of names) {
    const v = headers.get(n)
    if (v) out[n] = v
  }
  return out
}

/** Path below a route prefix, e.g. ('/api/climatiq/data/v1/search', '/api/climatiq') → '/data/v1/search'. */
export const pathAfter = (request: Request, prefix: string) => new URL(request.url).pathname.slice(prefix.length)
