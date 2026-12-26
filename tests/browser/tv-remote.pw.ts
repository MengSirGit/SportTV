import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'

async function activeText(page: import('@playwright/test').Page) {
  return page.evaluate(() =>
    ((document.activeElement as HTMLElement)?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

test('injected TV remote helper navigates menus, restores dialog focus and drives rally controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/game')
  await expect(page.getByRole('button', { name: /AI 对拉/ })).toBeVisible({
    timeout: 30000,
  })
  // WebView.evaluateJavascript also evaluates in the page's main world without
  // being a page-authored inline script, so CDP evaluate is the closer model
  // than addScriptTag (which the game's strict CSP correctly blocks).
  await page.evaluate(
    readFileSync(resolve('android-tv/app/src/main/assets/tv-remote.js'), 'utf8'),
  )
  expect(await page.evaluate(() => typeof (window as any).__sporttvTvRemote)).toBe(
    'object',
  )

  // First arrow focuses the primary menu action, next arrows move in DOM order.
  await page.keyboard.press('ArrowDown')
  expect(await activeText(page)).toContain('AI 对拉')
  await page.keyboard.press('ArrowRight')
  expect(await activeText(page)).toContain('接球训练')
  await page.keyboard.press('ArrowRight')
  expect(await activeText(page)).toContain('连接手机')
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog[open]')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label')))
    .toBe('关闭')

  // Back closes the dialog and returns focus to the button that opened it.
  expect(
    await page.evaluate(() => (window as any).__sporttvTvRemote.back()),
  ).toBe('handled')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect.poll(() => activeText(page)).toContain('连接手机')

  // Move back to AI rally and start it with OK; remote focus must not steal
  // the first serve's gameplay keys.
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  expect(await activeText(page)).toContain('AI 对拉')
  await page.keyboard.press('Enter')
  await expect(page.locator('.rally')).toBeVisible({ timeout: 10000 })

  // Back pauses an active rally and places focus on Continue.
  expect(
    await page.evaluate(() => (window as any).__sporttvTvRemote.back()),
  ).toBe('handled')
  await expect(page.getByRole('button', { name: '继续对拉' })).toBeVisible()
  await expect.poll(() => activeText(page)).toContain('继续对拉')
  // Let React's 100 ms status refresh settle before sending the next key.
  await page.waitForTimeout(250)

  // D-pad navigation while paused reaches Exit; Enter exits the rally.
  await page.keyboard.press('ArrowRight')
  expect(await activeText(page)).toContain('退出对拉')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: /AI 对拉/ })).toBeVisible()
  await expect(page.locator('.rally')).toHaveCount(0)

  // Result-screen controls use the same focus helper (synthetic DOM here;
  // the full ten-ball flow and real summary rendering are covered by game.pw).
  await page.evaluate(() => {
    const section = document.createElement('section')
    section.className = 'drill-results'
    const again = document.createElement('button')
    again.textContent = '再来一组'
    const free = document.createElement('button')
    free.textContent = '自由试挥'
    section.append(again, free)
    document.body.appendChild(section)
  })
  await expect.poll(() => activeText(page)).toContain('再来一组')
  await page.keyboard.press('ArrowRight')
  expect(await activeText(page)).toContain('自由试挥')
  await page.evaluate(() => document.querySelector('.drill-results')?.remove())
})
