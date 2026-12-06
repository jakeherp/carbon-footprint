import { expect, test } from '@playwright/test'
import { openDashboard, openReadings } from './helpers.ts'

// Not part of the regular suite: run with `pnpm screenshot`. Uses the real local LLM (OLLAMA_URL from
// .env.local) on demo data, so the advice in the README image is genuine model output.
test('README screenshot', async ({ page }) => {
  test.setTimeout(180_000)
  await openDashboard(page)
  await page.getByRole('button', { name: 'Ask the local LLM' }).click()
  const card = page.getByRole('region', { name: 'Reduction options' })
  await expect(card.getByRole('listitem').first(), 'Ollama must be reachable at OLLAMA_URL').toBeVisible({ timeout: 150_000 })
  await expect(card.getByRole('alert')).toHaveCount(0)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: 'docs/screenshot.png', fullPage: true })
})

test('README screenshot: half-hourly readings', async ({ page }) => {
  await openReadings(page, '?sort=totalG.desc')
  await page.mouse.move(0, 0)
  await page.screenshot({ path: 'docs/readings.png', fullPage: true })
})
