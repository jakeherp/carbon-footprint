import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openDashboard } from './helpers.ts'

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

test('page has a language and a single h1', async ({ page }) => {
  await openDashboard(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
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
