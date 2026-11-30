# Household carbon footprint

Octopus Energy meter data × Climatiq emission factors, calculated the way corporate carbon accounting
(GHG Protocol, as used by IFS Zero) does it: **activity data × emission factor = CO₂e**, classified by scope.

| Source | Scope | Activity data | Factor |
|---|---|---|---|
| Gas | 1 (direct combustion) | Octopus gas meter (m³ → kWh, Ofgem conversion) | DESNZ/BEIS `fuel_combustion` |
| Electricity | 2 (purchased, location-based) | Octopus electricity import meter | DESNZ/BEIS `electricity_generation` |

## Run

```bash
cp .env.example .env.local   # fill in keys
npm install
npm run dev
```

The keys have no `VITE_` prefix, so Vite never bundles them. The dev-server proxy in
`vite.config.ts` attaches them to `/api/octopus/*` and `/api/climatiq/*` requests on the way out.

## Layout

- `src/lib/octopus.ts`: account → meter points → monthly consumption (pagination, meter replacements, export meters skipped)
- `src/lib/climatiq.ts`: factor selection by **activity + GHG scope**, then estimate
- `src/lib/footprint.ts`: builds `EmissionSource[]`, the generic inventory line every source maps to
- `src/components/MonthlyChart.tsx`: stacked monthly chart with tooltip and table view
- `scripts/footprint.py`: the original CLI version

## Factor selection note

Climatiq publishes several factors per activity and year under the same `activity_id`. For example, UK
natural gas has both `fuel_combustion` (Scope 1, ≈0.18 kg/kWh) and `well_to_tank` (Scope 3.3,
≈0.03 kg/kWh). Picking by activity ID and year alone silently undercounts by about 6×, so the app
filters on each factor's `scopes`.

## Next ideas

- Flights as Scope 3 (business-travel style) lines, using the same `EmissionSource` shape
- Well-to-tank and T&D losses as Scope 3.3 lines (the factors are already in the same search results)
- A local LLM on the Jetson that suggests reductions: proxy `/api/llm` to it the same way
