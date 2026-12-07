import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openDashboard, openReadings } from './helpers.ts'

// Automated WCAG 2.2 AA checks (axe-core) in every state the UI can be in, in both colour schemes.
// Axe finds roughly a third of accessibility issues; the keyboard and screen-reader tests below cover
// behaviour it can't see.
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze()
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.map((n) => n.target.join(' ')).join('\n    ')}`)
  expect(summary, summary.join('\n')).toEqual([])
}

async function mockModel(page: Page) {
  await page.route('**/api/ollama/api/chat', (route) =>
    route.fulfill({
      json: {
        message: {
          content: JSON.stringify({
            summary: 'Flights are the largest source.',
            recommendations: [{ lever_id: 'rail', first_step: 'Price up the train for the next trip.', watch_out: 'It takes longer door to door.' }],
          }),
        },
      },
    }),
  )
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${colorScheme} mode`, () => {
    test.use({ colorScheme })

    test('dashboard', async ({ page }) => {
      await openDashboard(page)
      await expectNoViolations(page)
    })

    test('with chart table, tooltip and advice open', async ({ page }) => {
      await mockModel(page)
      await openDashboard(page)
      await page.getByText('Show as table').click()
      await page.getByRole('button', { name: 'Ask the local LLM' }).click()
      await expect(page.getByRole('region', { name: 'Reduction options' }).getByRole('listitem')).toHaveCount(1)
      await page.getByRole('region', { name: 'Monthly emissions' }).getByTestId(/^month-/).nth(3).hover()
      await expectNoViolations(page)
    })

    test('half-hourly readings, sorted and filtered', async ({ page }) => {
      await openReadings(page, '?days=30')
      await expectNoViolations(page)
      await page.getByRole('button', { name: 'Gas (kWh)' }).click()
      await page.getByLabel('Time of day').selectOption('night')
      await expect(page).toHaveURL(/time=night/)
      await expectNoViolations(page)
    })

    test('error states', async ({ page }) => {
      await page.route('**/api/flights**', (r) => r.fulfill({ status: 403, json: { error: 'Access denied' } }))
      await page.route('**/api/ollama/api/chat', (r) => r.fulfill({ status: 500, body: 'down' }))
      await openDashboard(page, 2)
      await page.getByRole('button', { name: 'Ask the local LLM' }).click()
      await expect(page.getByText('LLM unavailable')).toBeVisible()
      await expectNoViolations(page)
    })
  })
}

test('reflows at 320 px without horizontal page scrolling (WCAG 1.4.10)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await openDashboard(page)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await expectNoViolations(page)
})

test('readings page reflows at 320 px; the table scrolls inside its own region', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await openReadings(page, '?days=30')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await expectNoViolations(page)
})

test('a skip link moves focus past the navigation (WCAG 2.4.1)', async ({ page }) => {
  await openDashboard(page)
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to main content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
})

test('virtualised table exposes its full size and sort state to assistive technology', async ({ page }) => {
  await openReadings(page, '?days=30')
  const region = page.getByRole('region', { name: 'Half-hourly readings table' })
  // The scroll region is a tab stop, so keyboard users can scroll it
  await expect(region).toHaveAttribute('tabindex', '0')
  const rowcount = Number(await region.getByRole('table').getAttribute('aria-rowcount'))
  expect(rowcount).toBeGreaterThan(1000)
  await expect(region.getByRole('columnheader')).toHaveCount(6)
  for (const h of await region.getByRole('columnheader').all()) await expect(h).toHaveAttribute('aria-sort', /ascending|descending|none/)
  // Every rendered row says where it sits in the whole table
  const indexes = await region.locator('tbody tr[aria-rowindex]').evaluateAll((rows) => rows.map((r) => Number(r.getAttribute('aria-rowindex'))))
  expect(indexes[0]).toBe(2)
  expect(indexes.every((n, i) => i === 0 || n === indexes[i - 1] + 1)).toBe(true)
  // Sort changes are announced
  await region.getByRole('button', { name: 'Electricity (kWh)' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'sorted by Electricity (kWh), highest first' })).toBeVisible()
})

test('page has a language and a single h1', async ({ page }) => {
  await openDashboard(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await openReadings(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(page).toHaveTitle(/Half-hourly readings/)
})

test('every control is reachable and operable by keyboard', async ({ page }) => {
  await openDashboard(page)
  const reached: string[] = []
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    reached.push(await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      return el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? el.tagName
    }))
  }
  for (const name of ['3 months', '6 months', '12 months', 'Show as table', 'Ask the local LLM'])
    expect(reached.some((r) => r.includes(name)), `${name} not reachable; got ${reached.join(' | ')}`).toBe(true)
  expect(reached.some((r) => r.startsWith('Monthly emissions chart'))).toBe(true)

  // Activate the period switch with the keyboard
  await page.getByRole('button', { name: '6 months' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '6 months' })).toHaveAttribute('aria-pressed', 'true')
})

test('focus is visible on interactive elements (WCAG 2.4.7)', async ({ page }) => {
  await openDashboard(page)
  await page.keyboard.press('Tab')
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)
  expect(outline).not.toBe('none')
})

test('chart can be explored with the arrow keys and announces each month', async ({ page }) => {
  await openDashboard(page)
  const chart = page.getByRole('group', { name: /Monthly emissions chart/ })
  await chart.focus()
  await page.keyboard.press('ArrowRight')
  const live = page.getByTestId('chart-announcer')
  await expect(live).toHaveAttribute('aria-live', 'polite')
  await expect(live).toContainText(/\w+ \d{4}: total .*kg|t/)
  const first = await live.innerText()
  await page.keyboard.press('ArrowRight')
  await expect(live).not.toHaveText(first)
  await expect(chart.getByTestId('chart-tooltip')).toBeVisible()
  await page.keyboard.press('End')
  await expect(live).toContainText(new Date().toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }))
  // Tooltip can be dismissed without moving focus (WCAG 1.4.13)
  await page.keyboard.press('Escape')
  await expect(chart.getByTestId('chart-tooltip')).toHaveCount(0)
})

test('loading and advice are announced to screen readers', async ({ page }) => {
  await mockModel(page)
  await openDashboard(page)
  await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
  await page.getByRole('button', { name: 'Ask the local LLM' }).click()
  const card = page.getByRole('region', { name: 'Reduction options' })
  await expect(card.locator('[aria-live="polite"]')).toContainText('Flights are the largest source.')
})

test('respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openDashboard(page)
  await page.getByRole('button', { name: '3 months' }).click()
  const duration = await page.evaluate(() => {
    const el = document.querySelector('main > div')
    return el ? getComputedStyle(el).transitionDuration : '0s'
  })
  expect(duration).toBe('0s')
})
