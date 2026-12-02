import { expect, test, type Page } from '@playwright/test'
import { openDashboard } from './helpers.ts'

/** Replace the Ollama call with a canned model reply. */
async function mockModel(page: Page, reply: unknown, status = 200) {
  await page.route('**/api/ollama/api/chat', (route) =>
    status === 200
      ? route.fulfill({ json: { message: { role: 'assistant', content: JSON.stringify(reply) } } })
      : route.fulfill({ status, body: 'model not loaded' }),
  )
}

test('levers are listed with savings computed in code, before any model call', async ({ page }) => {
  await openDashboard(page)
  const card = page.getByRole('region', { name: 'Reduction options' })
  for (const lever of [
    'Replace the gas boiler with a heat pump',
    'Turn the thermostat down 1 °C',
    'Take the train instead of short flights',
    'Fly economy instead of premium cabins',
    'Replace one long-haul trip',
  ])
    await expect(card.getByRole('row').filter({ hasText: lever })).toHaveCount(1)
})

test('sends the model the inventory and an enum of real lever ids', async ({ page }) => {
  let request: { format: { properties: { recommendations: { items: { properties: { lever_id: { enum: string[] } } } } } }; messages: { content: string }[] } | undefined
  await page.route('**/api/ollama/api/chat', async (route) => {
    request = route.request().postDataJSON()
    await route.fulfill({ json: { message: { content: JSON.stringify({ summary: '', recommendations: [] }) } } })
  })
  await openDashboard(page)
  await page.getByRole('button', { name: 'Ask the local LLM' }).click()
  await expect.poll(() => request).toBeDefined()

  const ids = request!.format.properties.recommendations.items.properties.lever_id.enum
  expect(ids.sort()).toEqual(['economy', 'heat_pump', 'rail', 'skip_long_haul', 'thermostat'])
  const payload = JSON.parse(request!.messages[1].content)
  expect(payload.inventory.map((s: { source: string }) => s.source)).toEqual(['Gas', 'Electricity', 'Flights'])
})

test('model output is validated: unknown, duplicate and echoed levers are dropped', async ({ page }) => {
  await mockModel(page, {
    summary: 'Flights are the largest source this year.',
    recommendations: [
      { lever_id: 'rail', first_step: 'Price up the train to Edinburgh for the next trip.', watch_out: 'Door to door it takes longer.' },
      { lever_id: 'solar_panels', first_step: 'Invented lever', watch_out: 'Should be dropped' },
      { lever_id: 'rail', first_step: 'Duplicate', watch_out: 'Should be dropped' },
      { lever_id: 'thermostat', first_step: 'Turn the thermostat down 1 °C.', watch_out: '' },
      { lever_id: 'heat_pump', first_step: 'Book a heat pump survey.', watch_out: 'Upfront cost is high.' },
    ],
  })
  await openDashboard(page)
  await page.getByRole('button', { name: 'Ask the local LLM' }).click()

  const advice = page.getByRole('region', { name: 'Reduction options' }).getByRole('listitem')
  await expect(advice).toHaveCount(2)
  await expect(advice.nth(0)).toContainText('Take the train instead of short flights')
  await expect(advice.nth(0)).toContainText('First step: Price up the train')
  await expect(advice.nth(1)).toContainText('Book a heat pump survey')
  await expect(page.getByText('Invented lever')).toHaveCount(0)
  await expect(page.getByText('Flights are the largest source this year.')).toBeVisible()
})

test('a model failure is shown without losing the levers', async ({ page }) => {
  await mockModel(page, null, 500)
  await openDashboard(page)
  await page.getByRole('button', { name: 'Ask the local LLM' }).click()
  const card = page.getByRole('region', { name: 'Reduction options' })
  await expect(card.getByRole('alert')).toContainText('LLM unavailable')
  await expect(card.getByRole('row')).toHaveCount(6) // header + 5 levers
})
