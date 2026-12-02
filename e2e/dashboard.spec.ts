import { expect, test } from '@playwright/test'
import { kpi, openDashboard, toKg, totals } from './helpers.ts'

test.beforeEach(async ({ page }) => {
  await openDashboard(page)
})

test('runs in demo mode without API keys', async ({ page }) => {
  await expect(page.getByRole('status').filter({ hasText: 'Demo mode' })).toBeVisible()
  await expect(page.getByRole('button', { name: '12 months' })).toHaveAttribute('aria-pressed', 'true')
})

test('total equals the sum of the three scopes', async ({ page }) => {
  const total = toKg(await kpi(page, 'Total').innerText())
  const scopes = await Promise.all(
    [/Scope 1/, /Scope 2/, /Scope 3/].map(async (s) => toKg(await kpi(page, s).innerText())),
  )
  // Tiles are rounded for display (t to 2 dp), so allow the rounding error
  expect(Math.abs(total - scopes.reduce((a, b) => a + b, 0))).toBeLessThan(20)
  for (const s of scopes) expect(s).toBeGreaterThan(0)
})

test('every inventory line shows the emission factor it used', async ({ page }) => {
  const rows = page.getByRole('region', { name: 'Inventory' }).getByRole('row')
  await expect(rows.nth(1)).toContainText('Gas')
  await expect(rows.nth(1)).toContainText('fuel-type_natural_gas-fuel_use_na')
  await expect(rows.nth(1)).toContainText('fuel combustion')
  await expect(rows.nth(2)).toContainText('electricity-supply_grid-source_supplier_mix')
  await expect(rows.nth(3)).toContainText('Flights')
  await expect(rows.nth(3)).toContainText('passenger_flight')
  // Demo factors must never pass for live government data
  for (const i of [1, 2, 3]) await expect(rows.nth(i)).toContainText('demo values')
})

test('switching the period reloads a shorter window', async ({ page }) => {
  const chart = page.getByRole('region', { name: 'Monthly emissions' })
  const before = await chart.getByTestId(/^month-/).count()
  await page.getByRole('button', { name: '3 months' }).click()
  await expect(page.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => chart.getByTestId(/^month-/).count()).toBeLessThanOrEqual(4)
  expect(before).toBeGreaterThanOrEqual(12)
})

test('chart tooltip breaks a month down by source', async ({ page }) => {
  const chart = page.getByRole('region', { name: 'Monthly emissions' })
  const months = chart.getByTestId(/^month-/)
  await months.nth(Math.floor((await months.count()) / 2)).hover()
  const tooltip = chart.getByTestId('chart-tooltip')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText('Gas')
  await expect(tooltip).toContainText('Electricity')
  await expect(tooltip).toContainText('Total')
})

test('chart has a table view with one row per month', async ({ page }) => {
  const chart = page.getByRole('region', { name: 'Monthly emissions' })
  const monthCount = await chart.getByTestId(/^month-/).count()
  await chart.getByText('Show as table').click()
  await expect(chart.getByRole('table').getByRole('row')).toHaveCount(monthCount + 1)
})

test('gas unit toggle only changes Scope 1', async ({ page }) => {
  const gasM3 = toKg(await kpi(page, /Scope 1/).innerText())
  const elec = await kpi(page, /Scope 2/).innerText()
  await page.getByLabel('Gas meter reports in').selectOption('kWh')
  // m³ → kWh multiplies by ~11.2, so reading the same numbers as kWh shrinks gas emissions by that factor
  await expect.poll(async () => toKg(await kpi(page, /Scope 1/).innerText())).toBeLessThan(gasM3 / 8)
  await expect(kpi(page, /Scope 2/)).toHaveText(elec)
})

test('totals tiles are labelled by GHG scope', async ({ page }) => {
  await expect(totals(page)).toContainText('Scope 1 · direct (gas)')
  await expect(totals(page)).toContainText('Scope 2 · purchased electricity')
  await expect(totals(page)).toContainText('Scope 3 · flights')
})
