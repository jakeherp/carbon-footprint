# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Household carbon footprint as a GHG Protocol inventory: Octopus Energy meter data (gas = Scope 1,
electricity = Scope 2) and Flighty flights (Scope 3) × UK government (DESNZ) factors from Climatiq, plus
reduction advice from a local LLM via Ollama. React + TypeScript + Vite, pnpm, Node 24.

## Commands

```bash
pnpm dev                     # live mode if .env.local has keys, otherwise demo mode
DEMO=1 pnpm dev              # force demo mode (synthetic data, no external calls except Ollama)
pnpm typecheck               # tsc -b over app, node (vite/server) and e2e projects
pnpm lint                    # oxlint
pnpm build
pnpm test                    # Vitest unit tests (src/**/*.test.ts, server/**/*.test.ts)
pnpm exec vitest run src/lib/flights.test.ts -t cabinOf          # single unit test
pnpm test:e2e                # Playwright e2e + accessibility (starts its own demo server on :4173)
pnpm exec playwright test --project=e2e e2e/flights.spec.ts -g "DESNZ"   # single e2e test
pnpm screenshot              # regenerate docs/screenshot.png (needs a reachable Ollama)
pnpm exec playwright install chromium   # once, before the first e2e run
```

## Architecture

**The browser only ever calls same-origin `/api/*`. The Vite dev server does all external I/O.** There is
no production backend; `pnpm build` output cannot fetch data on its own.

- `vite.config.ts` proxies `/api/octopus` (adds Basic auth, rewrites `/api/octopus/account/` to the
  account from env), `/api/climatiq` (adds Bearer key) and `/api/ollama`. Keys live in `.env.local`
  without the `VITE_` prefix so they never reach the client bundle.
- `server/plugin.ts` adds `/api/config` and `/api/flights`. Flights need Node: `server/flighty.ts`
  spawns flighty-mcp (Python, stdio MCP) and parses its text output.
- `server/demo.ts` is mounted **before** the proxies when keys are missing or `DEMO=1`, and answers the
  Octopus, Climatiq and flights routes with synthetic data. Client code is identical in both modes.

**Calculation pipeline** (`src/lib/footprint.ts` orchestrates; flights and energy run in parallel, and a
flights failure becomes `flightsError` instead of failing the page):

1. `octopus.ts`: account → meter points → daily consumption summed per month (raw activity, no emissions).
2. `climatiq.ts`: two separate steps. `findGovFactor` (`/search`) **selects** a factor; `estimate*`
   (`/estimate`) **calculates** CO₂e. Energy makes one estimate per source for the whole period and
   splits it by month locally.
3. `flights.ts`: `classify` maps each flight to a DESNZ activity ID (UK domestic / to-from UK short or
   long haul at 3,700 km / outside UK × cabin, radiative forcing included); `travelIntensity` caches a
   per-km factor.
4. Every source becomes an `EmissionSource` (`types.ts`). The tiles, chart and inventory are generic over
   it, so a new source only needs to produce one, plus a colour in `COLORS` in `App.tsx` (colour is keyed
   by source, never by position).
5. `levers.ts` computes reduction savings **in code**. `advisor.ts` sends them to Ollama with a JSON
   schema whose `lever_id` is an `enum`, then validates the reply. The model sees each lever's
   plain-language `context`, never `basis` (UI text), and never produces numbers.

## Gotchas

- **Factor selection silently changes results.** Climatiq stores several factors under one
  `activity_id` per year: gas has both `fuel_combustion` (Scope 1, ≈0.18 kg/kWh) and `well_to_tank`
  (Scope 3.3, ≈0.03). Filter by `scopes`; for travel also pin `source_lca_activity: 'fuel_combustion'`,
  because the well-to-tank twin lists scope 3.6 too. Region is `GB`, except outside-UK flights (`GLOBAL`).
  Dropping the region filter pushes the right factor out of the first 100 search results.
- **Climatiq `/travel/*` endpoints are premium-only** on the free plan, which is why flights are
  classified locally and use `/estimate`.
- **flighty-mcp:** launch with `uv run --with 'mcp[cli]<2'` (its unpinned dependency resolves to the
  incompatible mcp 2.x). Its tools return text, parsed by `parseFlightList`, whose tests mirror the
  format. Use `list_flights`, not `search_flights` (the latter includes friends' flights). Only tools in
  `READ_ONLY_TOOLS` may be called: `add_flight` writes to the user's Flighty database. `get_flight`
  returns the *latest* instance of a flight number, so its distance is only used if the route matches.
  macOS blocks the Flighty DB without Full Disk Access, which surfaces as `FlightyAccessError` (HTTP 403).
- **Demo mode must cover every lookup.** Adding a factor lookup means adding it to `FACTORS` in
  `server/demo.ts`, or demo mode and the e2e suite break. Demo factors use the source
  `BEIS (demo values)`: it must contain `BEIS` to pass the `GOV_SOURCES` filter, and the "demo" label
  keeps it from passing for live data.
- **Dev requests run twice** because of React StrictMode, which matters for the Climatiq free quota.
- **Vite allows one dev server per project**, so Playwright's server uses `--bypass-lock`.
- **TypeScript:** three projects (`tsconfig.app.json`, `tsconfig.node.json` for `vite.config.ts` and
  `server/`, `tsconfig.e2e.json` with DOM types). The node and e2e projects need explicit `.ts`
  extensions on relative imports.

## Testing

- Playwright runs against demo mode and mocks Ollama per test with `page.route('**/api/ollama/api/chat')`.
  The `docs` project (`e2e/readme-screenshot.spec.ts`) is excluded from `test:e2e` and uses the real model.
- Demo data is relative to today's date, so assert relationships (totals equal the sum of scopes,
  business > 2× economy) rather than exact figures.
- Locate elements by role and accessible name. Sections are named regions (`Totals`, `Inventory`,
  `Flights`, `Reduction options`, `Monthly emissions`). The chart tooltip is `aria-hidden`, so use
  `getByTestId('chart-tooltip')`; month columns are `month-YYYY-MM`.

## Accessibility (WCAG 2.2 AA, enforced)

`e2e/accessibility.spec.ts` runs axe in every UI state, in light and dark mode and at 320 px, plus
keyboard, focus, live-region and reduced-motion checks. New UI must pass it.

- The chart is a single tab stop (`role="group"`) with arrow keys, Home and End. Months are announced
  through the `chart-announcer` live region; the SVG is `aria-hidden` because the announcer and the
  table view carry the same data. Escape dismisses the hover tooltip.
- Colour tokens in `src/index.css` carry their contrast ratios. Body text needs 4.5:1 in both themes;
  `--accent-strong` is for white-on-blue buttons. Series colours (`--series-1..3`) were validated for
  colour vision deficiency, so don't add or reorder series colours without revalidating.
- Wide tables go inside a focusable `.table-scroll` region rather than making the page scroll sideways.
