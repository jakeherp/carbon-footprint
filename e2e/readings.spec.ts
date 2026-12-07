import { expect, test } from '@playwright/test'
import { openReadings, readingsTable, toInt } from './helpers.ts'

test('a year of half-hourly readings renders only the rows in view', async ({ page }) => {
  await openReadings(page)
  const table = readingsTable(page).getByRole('table')
  const total = Number(await table.getAttribute('aria-rowcount')) - 1
  expect(total).toBeGreaterThan(17_000) // 365 days × 48 half-hours, less the demo's gaps
  await expect(page.getByRole('region', { name: 'Period summary' })).toContainText(total.toLocaleString('en-GB'))

  const rendered = await table.locator('tbody tr[aria-rowindex]').count()
  expect(rendered).toBeLessThan(100)

  // Scrolling to the end renders the last row, with its true position in the table
  await readingsTable(page).evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(table.locator(`tbody tr[aria-rowindex="${total + 1}"]`)).toBeVisible()
})

test('newest half-hour comes first by default, in UK time', async ({ page }) => {
  await openReadings(page)
  const rows = readingsTable(page).locator('tbody tr[aria-rowindex]')
  const first = await rows.nth(0).getByRole('rowheader').innerText()
  const second = await rows.nth(1).getByRole('rowheader').innerText()
  expect(Date.parse(first.replace(/^\w+, /, ''))).toBeGreaterThan(Date.parse(second.replace(/^\w+, /, '')))
  await expect(page.getByRole('columnheader', { name: 'Half-hour starting' })).toHaveAttribute('aria-sort', 'descending')
})

test('sorting by total CO2e puts the highest half-hour first and is kept in the URL', async ({ page }) => {
  await openReadings(page)
  await page.getByRole('button', { name: 'Total CO₂e (g)' }).click()
  await expect(page).toHaveURL(/sort=totalG\.desc/)
  await expect(page.getByRole('columnheader', { name: 'Total CO₂e (g)' })).toHaveAttribute('aria-sort', 'descending')

  const peakTile = page.getByRole('region', { name: 'Period summary' }).locator('.kpi').filter({ hasText: 'Highest half-hour' })
  const peak = toInt(await peakTile.locator('.kpi-value').innerText())
  const firstRow = readingsTable(page).locator('tbody tr[aria-rowindex="2"]')
  await expect(firstRow.getByRole('cell').last()).toHaveText(peak.toLocaleString('en-GB'))

  // A second click reverses the order; reloading keeps it
  await page.getByRole('button', { name: 'Total CO₂e (g)' }).click()
  await expect(page).toHaveURL(/sort=totalG\.asc/)
  await page.reload()
  await expect(page.getByRole('columnheader', { name: 'Total CO₂e (g)' })).toHaveAttribute('aria-sort', 'ascending')
})

test('the time-of-day filter keeps only evening-peak half-hours', async ({ page }) => {
  await openReadings(page, '?days=30')
  const status = page.getByText(/^Showing [\d,]+ of [\d,]+ half-hours/)
  const [, all] = (await status.innerText()).match(/of ([\d,]+)/)!
  await page.getByLabel('Time of day').selectOption('peak')
  await expect(page).toHaveURL(/time=peak/)
  await expect(status).not.toContainText(`Showing ${all} of`)
  const [, shown] = (await status.innerText()).match(/^Showing ([\d,]+)/)!
  expect(toInt(shown)).toBeCloseTo((toInt(all) * 6) / 48, -1) // 6 of 48 half-hours a day

  const times = await readingsTable(page).locator('tbody tr[aria-rowindex] th').allInnerTexts()
  for (const t of times) expect(t.slice(-5) >= '16:00' && t.slice(-5) < '19:00', t).toBe(true)
})

test('changing the gas unit recalculates without fetching the readings again', async ({ page }) => {
  let consumptionRequests = 0
  page.on('request', (r) => r.url().includes('/consumption/') && consumptionRequests++)
  await openReadings(page, '?days=30')
  const before = consumptionRequests
  const gasCell = readingsTable(page).locator('tbody tr[aria-rowindex="2"] td').nth(1)
  const m3 = Number(await gasCell.innerText())

  await page.getByLabel('Gas meter reports in').selectOption('kWh')
  await expect(gasCell).not.toHaveText(m3.toFixed(3))
  // m³ → kWh multiplies by ~11.2, so reading the meter as kWh divides the figure by the same
  expect(m3 / Number(await gasCell.innerText())).toBeCloseTo(11.22, 1)
  expect(consumptionRequests).toBe(before)
})

test('navigating between pages reuses cached data', async ({ page }) => {
  await openReadings(page) // the nav link opens the default view, so the same query
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Footprint' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Household carbon footprint')
  await expect(page.getByRole('region', { name: 'Inventory', exact: true })).toBeVisible()

  let consumptionRequests = 0
  page.on('request', (r) => r.url().includes('/consumption/') && consumptionRequests++)
  await page.getByRole('link', { name: 'Half-hourly readings' }).click()
  await expect(readingsTable(page).getByRole('row').nth(1)).toBeVisible()
  expect(consumptionRequests).toBe(0)
  await expect(page.getByRole('link', { name: 'Half-hourly readings' })).toHaveAttribute('aria-current', 'page')
})

test('an Octopus failure is reported', async ({ page }) => {
  await page.route('**/api/octopus/account/**', (r) => r.fulfill({ status: 401, json: { detail: 'Invalid API key' } }))
  await page.goto('/readings')
  await expect(page.getByRole('alert')).toContainText('Octopus 401')
})
