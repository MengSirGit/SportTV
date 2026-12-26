import { test, expect } from '@playwright/test'

test('full energy waits for a fast hit, releases once and resets for a new drill', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  const start = new Date('2026-12-18T00:00:00Z')
  await page.clock.install({ time: start })
  await page.goto('/')
  await expect(page.getByText('接球训练')).toBeVisible()
  await page.clock.pauseAt(new Date(start.getTime() + 30000))
  await page.getByText('接球训练').click()
  const step = (ms: number) => page.clock.fastForward(ms)
  const shot = (name: string) =>
    page.screenshot({
      path: info.outputPath(name + '.png'),
      animations: 'disabled',
    })
  const expectEnergy = (n: number) =>
    expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow', String(n))
  await expectEnergy(0)
  for (let i = 0; i < 5; i++) {
    await step(i === 0 ? 2550 : 1600)
    await page.keyboard.press(i === 3 ? 'Shift+Space' : 'Space')
    await step(170)
    await expectEnergy(Math.min(100, (i + 1) * 30))
    if (i === 1) await shot('normal')
    if (i >= 3) await expect(page.getByText('必杀就绪')).toBeVisible()
    await step(1160)
  }
  await step(1450)
  await page.keyboard.press('ArrowLeft')
  await step(150)
  await shot('ready')
  await page.keyboard.press('Shift+Space')
  await step(185)
  await expectEnergy(0)
  await expect(page.getByText('雷霆扣杀')).toBeVisible()
  await shot('smash')
  await step(95)
  await shot('trail')
  await step(205)
  await shot('land')
  await step(850)
  await expectEnergy(0)
  await expect(page.getByText('雷霆扣杀')).toHaveCount(0)
  await step(1600)
  await page.keyboard.press('Shift+Space')
  await step(170)
  await expectEnergy(30)
  await page.getByText('退出训练').click()
  await page.getByText('接球训练').click()
  await expectEnergy(0)
  expect(errors).toEqual([])
})
