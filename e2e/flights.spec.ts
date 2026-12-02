import { expect, test } from '@playwright/test'
import { kpi, openDashboard, toKg } from './helpers.ts'

test('flights are classified into DESNZ categories', async ({ page }) => {
  await openDashboard(page)
  const flights = page.getByRole('region', { name: 'Flights' })
  const rows = flights.getByRole('row')
  await expect(rows).toHaveCount(7) // header + 6 demo flights

  await expect(rows.filter({ hasText: 'LHR → EDI' })).toContainText('UK domestic')
  await expect(rows.filter({ hasText: 'LHR → ZRH' })).toContainText('To/from UK, short haul')
  await expect(rows.filter({ hasText: 'LHR → JFK' })).toContainText('To/from UK, long haul')
  await expect(rows.filter({ hasText: 'JFK → LHR' })).toContainText('Business')
  await expect(rows.filter({ hasText: 'JFK → LHR' })).not.toContainText('average factor')
  // The ticket's cabin is shown as recorded; DESNZ has no class split for UK domestic flights
  await expect(rows.filter({ hasText: 'LHR → EDI' })).toContainText('Economy · average factor')
  // No cabin on the ticket → DESNZ average-passenger factor
  await expect(rows.filter({ hasText: 'ZRH → LHR' })).toContainText('Not recorded · average factor')
})

test('business class on the same route costs more than economy', async ({ page }) => {
  await openDashboard(page)
  const rows = page.getByRole('region', { name: 'Flights' }).getByRole('row')
  const kg = async (route: string) =>
    toKg(await rows.filter({ hasText: route }).getByRole('cell').last().innerText())
  const economy = await kg('LHR → JFK')
  const business = await kg('JFK → LHR')
  expect(business).toBeGreaterThan(economy * 2)
})

test('a flights failure does not block the energy inventory', async ({ page }) => {
  await page.route('**/api/flights**', (route) =>
    route.fulfill({ status: 403, json: { error: 'macOS is blocking access to the Flighty database.' } }),
  )
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Flights' })).toContainText('Flights unavailable')
  await expect(kpi(page, /Scope 1/)).not.toHaveText('–')
  await expect(kpi(page, /Scope 3/)).toHaveText('–')
  await expect(page.getByRole('region', { name: 'Inventory' }).getByRole('row')).toHaveCount(3) // header + gas + electricity
})
