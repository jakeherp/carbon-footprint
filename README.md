# Household carbon footprint

A small web app that applies corporate carbon-accounting practice to one household. It uses real smart-meter
data, government emission factors, and flights from a travel app, then uses a **local LLM** to suggest how to
reduce the result.

![Dashboard in demo mode](docs/screenshot.jpg)

Each line is calculated the same way as in an organisational GHG inventory:

> **activity data × emission factor = CO₂e**, classified by [GHG Protocol](https://ghgprotocol.org/) scope

| Source | Scope | Activity data | Emission factor (UK government, DESNZ) |
|---|---|---|---|
| Gas boiler | 1: direct combustion | Octopus Energy smart meter (m³ → kWh) | Natural gas, `fuel_combustion` |
| Grid electricity | 2: purchased energy, location-based | Octopus Energy smart meter (kWh) | Grid electricity, `electricity_generation` |
| Flights | 3: business-travel style | [Flighty](https://flighty.com) app, read over MCP | Passenger flight by route type × haul × cabin, radiative forcing included |

## Quick start (demo mode, no keys needed)

```bash
npm install
npm run dev
```

Without API keys the dev server answers every data request from built-in synthetic data: a year of
plausible meter readings, six sample flights, and **illustrative** factor values labelled "demo" in the UI.
The client code is identical in demo and live mode. Only the HTTP layer is swapped.

The reduction advice needs [Ollama](https://ollama.com) (`OLLAMA_URL`, default `http://localhost:11434`).
Without it, everything else still works and the advice card shows the error.

## Live mode

Copy `.env.example` to `.env.local` and fill in:

| Variable | Where to get it |
|---|---|
| `OCTOPUS_API_KEY`, `OCTOPUS_ACCOUNT` | Octopus Energy dashboard → Personal details → API access |
| `CLIMATIQ_API_KEY` | [climatiq.io](https://www.climatiq.io) (free tier is enough) |
| `FLIGHTY_MCP_DIR` *(optional, macOS)* | A clone of [flighty-mcp](https://github.com/LukasHaas/flighty-mcp). Needs `uv`, and Full Disk Access for the process running `npm run dev`, because macOS protects other apps' data |
| `OLLAMA_URL`, `OLLAMA_MODEL` *(optional)* | Any Ollama host. Developed against `qwen3.5:4b` on a Jetson Orin Nano |

Keys have no `VITE_` prefix: they are never bundled into the browser. The Vite dev server attaches them
to proxied requests.

## How it fits together

```
Browser (src/)                                 Vite dev server (vite.config.ts, server/)
──────────────                                 ─────────────────────────────────────────
octopus.ts   → /api/octopus/*   ── proxy + Basic auth ──►  api.octopus.energy
climatiq.ts  → /api/climatiq/*  ── proxy + Bearer key ──►  api.climatiq.io
advisor.ts   → /api/ollama/*    ── proxy ───────────────►  Ollama (local LLM)
flights.ts   → /api/flights     ── route ──► flighty.ts ── MCP/stdio ──► flighty-mcp ──► Flighty DB
                                  (demo.ts answers all of the above when no keys are set)
```

| File | Responsibility |
|---|---|
| [`src/lib/footprint.ts`](src/lib/footprint.ts) | Orchestrator: energy and flights in parallel; a flights failure never blocks energy |
| [`src/lib/octopus.ts`](src/lib/octopus.ts) | Account → meter points → monthly consumption (pagination, replaced meters, export meters skipped) |
| [`src/lib/climatiq.ts`](src/lib/climatiq.ts) | Factor **selection** (`/search`) and **calculation** (`/estimate`) |
| [`src/lib/flights.ts`](src/lib/flights.ts) | DESNZ flight classification and per-flight CO₂e |
| [`src/lib/levers.ts`](src/lib/levers.ts) | Reduction options, with savings computed in code and assumptions stated |
| [`src/lib/advisor.ts`](src/lib/advisor.ts) | Local LLM call, constrained by a JSON schema and validated |
| [`server/flighty.ts`](server/flighty.ts) | MCP client for flighty-mcp (read-only tools only); parses its text output |
| [`server/demo.ts`](server/demo.ts) | Demo-mode responses |
| [`scripts/footprint.py`](scripts/footprint.py) | The original single-file CLI version (energy only) |

## Decisions worth discussing

**Factor selection is the real work.** Climatiq publishes several factors under the same `activity_id`
for one activity and year. For UK gas there's `fuel_combustion` (Scope 1, ≈0.18 kg/kWh) and `well_to_tank`
(Scope 3.3, ≈0.03 kg/kWh). The first version picked by activity and year alone and undercounted about 6×.
The app now filters on each factor's GHG `scopes`. For travel, where the well-to-tank twin *also* lists
scope 3.6, it pins the lifecycle stage too. The chosen factor's source, year and ID are shown next to
every line so the result can be audited.

**Deterministic pipeline, LLM for language.** No model decides which tools to call or produces numbers.
The app calls the MCP tools in a fixed order and computes every saving in code. The local 4B model only
ranks the pre-computed options and writes a first step and a main catch for each. Its output is
constrained by a JSON schema (lever ids are an `enum`), then validated, and echoes of the title are dropped.
In testing, the 4B model followed field names (`first_step`, `watch_out`) better than prose instructions,
which it tended to answer by restating the saving.

**Free-tier constraints shaped the design.** Climatiq's Travel endpoints are premium-only, so flights
use the basic estimate endpoint with the app's own DESNZ classification: UK domestic / to-from UK short
or long haul (3,700 km) / outside UK, × cabin. Energy uses one estimate call per source for the whole
period and splits it by month locally.

**Location-based Scope 2 only.** The grid-average factor is used. A renewable tariff's market-based
figure would be lower. The GHG Protocol asks organisations to report both.

## Limitations

- **Gas units:** m³ → kWh uses Ofgem's standard calorific value. SMETS1 meters report kWh directly
  (there's a toggle for this).
- **flighty-mcp:**
  - Its output is free text, so the app parses it. The format is covered by tests.
  - It needs `mcp<2`, which the app pins at launch.
  - Its route distance comes from the latest instance of a flight number, so a distance is used only if
    that instance flew the same route.
- **Reduction savings:** these are estimates based on stated assumptions (10% of heating per °C, heat
  pump SCOP 3.0, boiler efficiency 0.9). Some options overlap, so their savings can't be added together.
- **Dev server only:** the proxies and MCP route live in the Vite dev server. A deployed version would
  move them into a small backend.

## Development

```bash
npm test           # vitest: flighty-mcp parsing, DESNZ flight classification
npm run typecheck
npm run lint       # oxlint
npm run build
```

CI runs all four on every push ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).
