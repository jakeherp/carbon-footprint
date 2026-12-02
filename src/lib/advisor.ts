// Ask the local LLM (Ollama on the Jetson Orin Nano) to prioritise and explain the levers.
// Structured output (JSON schema) + an enum of lever ids keeps a small model on rails: it can only
// pick levers that exist, and every number shown comes from code, not from the model.
import type { Lever } from './levers'
import type { EmissionSource } from './types'

export interface Advice {
  summary: string
  recommendations: { lever: Lever; firstStep: string; watchOut: string }[]
  model: string
  seconds: number
}

const round = (n: number) => Math.round(n)

export async function getAdvice(
  sources: EmissionSource[],
  levers: Lever[],
  model: string,
  periodDays: number,
): Promise<Advice> {
  const total = sources.reduce((a, s) => a + s.co2eKg, 0)
  // Byte-stable system prompt (Ollama reuses the KV cache for an identical prefix).
  const system =
    'You are a concise household carbon coach. You receive a carbon inventory and a list of reduction ' +
    'levers whose savings were already calculated. Pick up to 3 levers, best first, weighing saving ' +
    'against effort and cost. Each lever is separate: base its advice only on that lever\'s context. For each: first_step is the first concrete action this week (e.g. who to ' +
    'contact or what to change); watch_out is the main practical catch. Each is one short sentence and ' +
    'must not mention the saving or kg. Never invent numbers. Plain British English, no hype.'
  const user = JSON.stringify({
    period_days: periodDays,
    total_kg_co2e: round(total),
    inventory: sources.map((s) => ({
      source: s.label,
      scope: s.scope,
      kg_co2e: round(s.co2eKg),
      share_pct: round((s.co2eKg / total) * 100),
    })),
    levers: levers.map((l) => ({ id: l.id, title: l.title, saving_kg_co2e_in_period: round(l.savingKg), context: l.context })),
  })

  const schema = {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'One or two sentences on where the footprint comes from' },
      recommendations: {
        type: 'array',
        maxItems: 3,
        items: {
          type: 'object',
          properties: {
            lever_id: { type: 'string', enum: levers.map((l) => l.id) },
            first_step: { type: 'string' },
            watch_out: { type: 'string' },
          },
          required: ['lever_id', 'first_step', 'watch_out'],
        },
      },
    },
    required: ['summary', 'recommendations'],
  }

  const started = performance.now()
  const res = await fetch('/api/ollama/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      format: schema,
      options: { temperature: 0.2, num_ctx: 8192 },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  })
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const body = (await res.json()) as { message: { content: string } }

  let parsed: {
    summary?: unknown
    recommendations?: { lever_id?: unknown; first_step?: unknown; watch_out?: unknown }[]
  }
  try {
    parsed = JSON.parse(body.message.content)
  } catch {
    throw new Error('The model returned invalid JSON')
  }
  // Validate: known levers only, no duplicates, text present
  const seen = new Set<string>()
  const recommendations = (parsed.recommendations ?? []).flatMap((r) => {
    const lever = levers.find((l) => l.id === r.lever_id)
    if (!lever || seen.has(lever.id)) return []
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    // A small model sometimes just echoes the title: treat that as no advice
    const echo = (t: string) => t.replace(/[.\s]+$/, '').toLowerCase() === lever.title.toLowerCase()
    const firstStep = echo(text(r.first_step)) ? '' : text(r.first_step)
    const watchOut = text(r.watch_out)
    if (!firstStep && !watchOut) return []
    seen.add(lever.id)
    return [{ lever, firstStep, watchOut }]
  })
  return {
    summary:
      typeof parsed.summary === 'string' && !levers.some((l) => parsed.summary === l.title || parsed.summary === `${l.title}.`)
        ? parsed.summary.trim()
        : '',
    recommendations,
    model,
    seconds: (performance.now() - started) / 1000,
  }
}
