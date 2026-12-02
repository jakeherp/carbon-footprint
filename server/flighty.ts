// Flights from the Flighty Mac app, read through flighty-mcp (stdio MCP server).
//
// The app acts as a plain MCP *client* here: it calls two read-only tools in a fixed order. No LLM
// picks the tools: the data pipeline stays deterministic, and the local model is only used later
// to explain results. flighty-mcp's tools return formatted text, so this file parses that text.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { Flight } from '../src/lib/types.ts'

/** Only read-only tools are ever called. add_flight writes to Flighty's database and is never used. */
const READ_ONLY_TOOLS = new Set(['list_flights', 'get_flight'])
const PAGE = 100

let client: Promise<Client> | undefined

function connect(dir: string): Promise<Client> {
  client ??= (async () => {
    const transport = new StdioClientTransport({
      command: 'uv',
      // flighty-mcp depends on mcp>=1.6 unpinned; mcp 2.x renamed FastMCP, so pin <2 at launch.
      args: ['--directory', dir, 'run', '--with', 'mcp[cli]<2', 'main.py'],
      stderr: 'ignore',
    })
    const c = new Client({ name: 'carbon-footprint', version: '0.1.0' })
    transport.onclose = () => (client = undefined) // reconnect on next request
    await c.connect(transport)
    return c
  })().catch((e: unknown) => {
    client = undefined
    throw e
  })
  return client
}

async function callText(c: Client, name: string, args: Record<string, unknown>): Promise<string> {
  if (!READ_ONLY_TOOLS.has(name)) throw new Error(`Refusing to call non-read-only tool ${name}`)
  const res = await c.callTool({ name, arguments: args })
  const text = (res.content as { type: string; text?: string }[]).map((p) => p.text ?? '').join('\n')
  if (res.isError || /^Error executing tool/.test(text)) {
    if (/unable to open database|authorization denied/i.test(text)) {
      throw new FlightyAccessError(
        'macOS is blocking access to the Flighty database. Grant Full Disk Access to the app that runs ' +
          '`npm run dev` (System Settings → Privacy & Security → Full Disk Access), then restart it.',
      )
    }
    throw new Error(`flighty-mcp ${name}: ${text.slice(0, 300)}`)
  }
  return text
}

export class FlightyAccessError extends Error {}

const MONTHS: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
}

type ParsedFlight = Omit<Flight, 'distanceKm'> & { cancelled: boolean }

/**
 * Parse flighty-mcp's format_flight_list output. One block per flight:
 *   1. BA1388 — British Airways · LHR → MAN
 *     Route: London, United Kingdom → Manchester, United Kingdom
 *     Departs: Wed Apr 15 2026, 14:30 BST ...
 *     Seat 12A · Cabin: Economy · Booking ref: ...
 */
export function parseFlightList(text: string): ParsedFlight[] {
  const out: ParsedFlight[] = []
  for (const block of text.split(/\n\s*\n/)) {
    const head = block.match(/^\d+\. (\S+) — (.*?) · ([A-Z0-9]{3}) → ([A-Z0-9]{3})(.*)$/m)
    if (!head) continue
    // Country is after the LAST comma on each side ("Washington, D.C., United States")
    const route = block.match(/^\s*Route: [^→]*, ([^,→]+?) → .*, ([^,]+)$/m)
    const dep = block.match(/^\s*Departs: \w{3} (\w{3}) (\d{1,2}) (\d{4})/m)
    const cabin = block.match(/Cabin: ([^·\n]+)/)
    if (!dep || !MONTHS[dep[1]]) continue
    out.push({
      code: head[1],
      airline: head[2],
      from: head[3],
      to: head[4],
      fromCountry: route?.[1]?.trim() ?? '',
      toCountry: route?.[2]?.trim() ?? '',
      date: `${dep[3]}-${MONTHS[dep[1]]}-${dep[2].padStart(2, '0')}`,
      cabin: cabin ? cabin[1].trim() : null,
      cancelled: head[5].includes('[CANCELLED]'),
    })
  }
  return out
}

/** Your own past flights (friends excluded) in [since, until], with Flighty's route distance. */
export async function fetchFlights(dir: string, since: string, until: string): Promise<Flight[]> {
  const c = await connect(dir)

  const all: ParsedFlight[] = []
  for (let offset = 0; ; offset += PAGE) {
    const text = await callText(c, 'list_flights', { past_only: true, include_archived: true, limit: PAGE, offset })
    if (text.startsWith('No flights')) break
    all.push(...parseFlightList(text))
    if (!text.includes('More may exist')) break
  }
  const flights = all.filter((f) => !f.cancelled && f.date >= since && f.date <= until)

  // get_flight only shows distance and looks up the *latest* instance of a flight number. Use one
  // call per distinct code, and only trust the distance if that instance flew the same route.
  const distance = new Map<string, number>() // key: "CODE|FROM|TO"
  for (const code of new Set(flights.map((f) => f.code))) {
    const text = await callText(c, 'get_flight', { flight_number: code })
    const route = text.match(/· ([A-Z0-9]{3}) → ([A-Z0-9]{3})/)
    const km = text.match(/Distance: ([\d,]+) km/)
    if (route && km) distance.set(`${code}|${route[1]}|${route[2]}`, Number(km[1].replace(/,/g, '')))
  }

  return flights.map(({ cancelled: _c, ...f }) => ({
    ...f,
    distanceKm: distance.get(`${f.code}|${f.from}|${f.to}`) ?? null,
  }))
}
