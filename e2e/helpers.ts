import { expect, type Locator, type Page } from '@playwright/test'

/** "1.53 t" → 1530, "446 kg" → 446, "4.98 tCO₂e" → 4980 */
export function toKg(text: string): number {
  const m = text.replace(/,/g, '').match(/([\d.]+)\s*(t|kg)/)
  if (!m) throw new Error(`Not a CO2e amount: "${text}"`)
  return Number(m[1]) * (m[2] === 't' ? 1000 : 1)
}

export const totals = (page: Page) => page.getByRole('region', { name: 'Totals' })

export function kpi(page: Page, label: string | RegExp): Locator {
  return totals(page).locator('.kpi').filter({ hasText: label }).locator('.kpi-value')
}

/** Loads the dashboard and waits until the inventory has rendered (3 sources, or 2 if flights fail). */
export async function openDashboard(page: Page, sources = 3) {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Inventory' }).getByRole('row')).toHaveCount(sources + 1)
  await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
}

export const readingsTable = (page: Page) => page.getByRole('region', { name: 'Half-hourly readings table' })

/** Loads the half-hourly readings page (optionally with search params) and waits for the table. */
export async function openReadings(page: Page, search = '') {
  await page.goto(`/readings${search}`)
  await expect(readingsTable(page).getByRole('row').nth(1)).toBeVisible()
  await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
}

/** "17,424" → 17424 */
export const toInt = (text: string) => Number(text.replace(/[^\d]/g, ''))
