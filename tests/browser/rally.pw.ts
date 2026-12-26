import { test, expect } from '@playwright/test'

test('AI rally returns the first ball, remembers the best, restarts and exits', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  const start = new Date('2026-12-18T00:00:00Z')
  await page.clock.install({ time: start })
  await page.goto('/')
  const play = page.getByRole('button', { name: 'AI 对拉' })
  await expect(play).toBeVisible()
  await page.clock.pauseAt(new Date(start.getTime() + 30000))
  const step = (ms: number) => page.clock.fastForward(ms)
  const phase = (value: string) =>
    expect(page.locator('.flight')).toHaveAttribute('data-phase', value)
  const screenshot = (name: string) =>
    page.screenshot({ path: info.outputPath(name + '.png') })
  await screenshot('menu')
  await play.click()
  await step(220)
  await expect(page.getByLabel('AI 陪练球员')).toBeVisible()
  await screenshot('ready')
  await step(2240)
  await phase('bounce')
  await page.keyboard.press('Space')
  await step(250)
  await phase('return')
  await expect(page.locator('.rally-count')).toHaveText('第 1 回合 连续 1 拍')
  await step(450)
  await screenshot('landing')
  await step(160)
  await phase('feed')
  await screenshot('reply')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowDown')
  await step(670)
  await phase('bounce')
  await page.keyboard.press('Shift+Space')
  await step(250)
  await expect(page.locator('.aim-panel strong')).toHaveText('已锁定 · 左浅')
  await expect(page.locator('.wordmark strong')).toHaveText('对拉 最高 2 拍')
  await step(275)
  await screenshot('wide')
  await page.getByText('暂停', { exact: true }).click()
  await step(100)
  await phase('paused')
  await expect(page.locator('.opponent')).toBeHidden()
  await step(4000)
  await page.getByText('继续对拉').click()
  await step(100)
  await phase('ready')
  await expect(page.locator('.opponent')).toBeVisible()
  await step(2130)
  await phase('over')
  await expect(page.getByText('未挥拍')).toBeVisible()
  await step(1200)
  await phase('ready')
  await expect(page.locator('.rally-count')).toHaveText('第 2 回合 连续 0 拍')
  await expect(page.locator('.wordmark strong')).toHaveText('对拉 最高 2 拍')
  await page.getByText('退出对拉').click()
  await expect(page.locator('.opponent')).toBeHidden()
  await page.getByText('接球训练').click()
  await expect(page.locator('.wordmark strong')).toHaveText('命中 0 / 10')
  expect(errors).toEqual([])
})

test('partner tracks both corners with a level table and a visible grip', async ({
  page,
}, info) => {
  const start = new Date('2026-12-18T00:00:00Z')
  await page.setViewportSize({ width: 1440, height: 810 })
  await page.clock.install({ time: start })
  await page.goto('/')
  const button = page.getByText('AI 对拉')
  await expect(button).toBeVisible()
  await page.clock.pauseAt(new Date(start.getTime() + 30000))
  for (const direction of ['Right', 'Left']) {
    await button.click()
    await page.clock.fastForward(2450)
    await page.keyboard.press('Arrow' + direction)
    if (direction === 'Left') await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Space')
    await page.clock.fastForward(865)
    const partner = page.getByLabel('AI 陪练球员')
    const center = await partner.evaluate((canvas) => {
      const rect = canvas.getBoundingClientRect()
      return rect.x + rect.width / 2
    })
    if (direction === 'Right') expect(center).toBeGreaterThan(790)
    else expect(center).toBeLessThan(700)
    await page.screenshot({
      path: info.outputPath('contact-' + direction + '.png'),
    })
    await page.clock.fastForward(125)
    await page.screenshot({
      path: info.outputPath('follow-' + direction + '.png'),
    })
    await page.getByText('退出对拉').click()
  }
})

test('side-grip phone receives a second live ball and vibrates only for player hits', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: '连接手机' }).click()
  const phone = await context.newPage()
  await phone.goto(
    '/controller#' + (await page.getByTestId('code').innerText()),
  )
  await phone.getByText('启用体感', { exact: true }).click()
  await expect(phone.getByRole('button', { name: '重新校准' })).toBeVisible()
  await expect(phone.getByText(/运动 \d+ Hz/)).toBeVisible()
  await phone.evaluate(() => {
    let until = 0,
      peak = 0
    const pulses: number[] = []
    Object.defineProperty(navigator, 'vibrate', {
      value: (ms: number) => {
        pulses.push(ms)
        document.body.dataset.pulses = pulses.join(',')
        return true
      },
    })
    window.addEventListener('swing', (event) => {
      peak = (event as CustomEvent<number>).detail
      until = performance.now() + 155
    })
    window.setInterval(() => {
      const moving = performance.now() < until
      window.dispatchEvent(
        new DeviceOrientationEvent('deviceorientation', {
          alpha: 90,
          beta: 90,
          gamma: 0,
        }),
      )
      window.dispatchEvent(
        new DeviceMotionEvent('devicemotion', {
          acceleration: { x: 0, y: 0, z: moving ? -peak : 0 },
          rotationRate: { alpha: 0, beta: 0, gamma: moving ? 300 : 0 },
        }),
      )
    }, 16)
  })
  await page.bringToFront()
  await page.getByRole('button', { name: 'AI 对拉' }).click()
  const pulses = phone.locator('body')
  for (const peak of [15, 80]) {
    await expect(page.locator('.aim-panel strong')).toHaveText('瞄准 · 中深')
    await page.waitForFunction(
      () =>
        document.querySelector('.flight')?.getAttribute('data-phase') ===
        'bounce',
      undefined,
      { polling: 15 },
    )
    await phone.evaluate(
      (value) =>
        window.dispatchEvent(new CustomEvent('swing', { detail: value })),
      peak,
    )
    await expect(pulses).toHaveAttribute(
      'data-pulses',
      peak === 15 ? '18' : '18,60',
    )
  }
  await expect(page.locator('.rally-count')).toHaveText('第 1 回合 连续 2 拍')
  await phone.getByRole('button', { name: '暂停' }).click()
  await expect(page.locator('.flight')).toHaveAttribute('data-phase', 'paused')
})
