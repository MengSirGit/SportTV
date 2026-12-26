import { test, expect } from '@playwright/test'

test('paired training compares two recognizers and returns one ball per stroke', async ({
  page,
  context,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await page.getByRole('button', { name: '连接手机' }).click()
  const phone = await context.newPage()
  await phone.goto(
    '/controller#' + (await page.getByTestId('code').innerText()),
  )
  await phone.getByText('启用体感', { exact: true }).click()
  await expect(phone.getByRole('button', { name: '重新校准' })).toBeVisible()
  await phone.evaluate(() => {
    let start = -Infinity
    let vibrations = 0
    let frame = 0
    Object.defineProperty(navigator, 'vibrate', {
      value: () => {
        document.body.dataset.hits = String(++vibrations)
        return true
      },
    })
    window.addEventListener('test-swing', () => {
      start = performance.now()
    })
    setInterval(() => {
      const u = Math.max(0, Math.min(1, (performance.now() - start) / 240))
      const p = Math.sin(Math.PI * u) ** 2
      const alpha =
        start === -Infinity
          ? 0
          : 108 * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI))
      window.dispatchEvent(
        new DeviceOrientationEvent('deviceorientation', {
          alpha,
          beta: 0,
          gamma: -90,
        }),
      )
      window.dispatchEvent(
        new DeviceMotionEvent('devicemotion', {
          acceleration: {
            x: start === -Infinity ? (++frame % 2 ? 0.28 : -0.28) : 45 * p,
            y: 55 * p,
            z: 0,
          },
          rotationRate: { alpha: 0, beta: 900 * p, gamma: 0 },
        }),
      )
    }, 16)
  })
  await page.bringToFront()
  const train = page.getByRole('button', { name: '接球训练' })
  await expect(train).toBeEnabled({ timeout: 12000 })
  await train.click()
  await page.getByRole('button', { name: '体感调试 · 新' }).click()
  const panel = page.getByRole('complementary', { name: '训练体感调试' })
  const old = panel.getByRole('button', { name: '原引擎' })
  const alpha = panel.getByRole('button', { name: /新引擎/ })
  await expect(old).toHaveAttribute('aria-pressed', 'false')
  await expect(alpha).toBeEnabled()
  await expect(alpha).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.aim-panel strong')).toHaveText(
    '自动落点 · 攻深搓浅',
  )
  await expect(page.locator('.aim-map')).toHaveCount(0)
  await expect(panel).toContainText('时钟已同步')
  await panel.getByRole('slider', { name: '力度倍率' }).press('ArrowRight')
  await expect(panel).toContainText('1.05×')
  await panel.getByRole('slider', { name: '时机补偿' }).press('ArrowLeft')
  await expect(panel).toContainText('-5 ms')
  await panel
    .getByRole('slider', { name: '时机对方向的影响' })
    .press('ArrowLeft')
  await expect(panel).toContainText('0.95×')
  await panel.getByRole('button', { name: '恢复默认' }).click()
  await expect(panel.getByRole('slider', { name: '力度倍率' })).toHaveValue('1')
  await expect(panel.getByRole('slider', { name: '时机补偿' })).toHaveValue('0')
  const swing = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector('.flight')?.getAttribute('data-phase') ===
        'bounce',
      undefined,
      { polling: 10, timeout: 8500 },
    )
    await phone.evaluate(() => window.dispatchEvent(new Event('test-swing')))
  }
  await swing()
  await expect(panel).toContainText('正手攻球')
  await expect(panel.locator('.motion-readings strong')).toHaveCount(2)
  await expect(panel).toContainText('已提交')
  await expect(phone.locator('body')).toHaveAttribute('data-hits', '1')
  await expect(page.locator('.wordmark strong')).toHaveText('命中 1 / 10')
  await expect(page.locator('.aim-panel strong')).toHaveText(
    /自动落点 · [左中右]深/,
  )
  await expect(page.locator('.aim-map')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('training.png') })
  await old.click()
  await expect(page.locator('.aim-panel strong')).toHaveText(/下一拍|瞄准/)
  await expect(old).toHaveAttribute('aria-pressed', 'true')
  await swing()
  await expect(panel).toContainText('仅对照')
  await expect(phone.locator('body')).toHaveAttribute('data-hits', '2')
  await expect(page.locator('.wordmark strong')).toHaveText('命中 2 / 10')
  await panel.getByRole('button', { name: '收起体感调试' }).click()
  await expect(panel).not.toBeVisible()
  await page.getByText('退出训练').click()
  await expect(page.getByRole('button', { name: /体感调试/ })).toHaveCount(0)
  expect(errors).toEqual([])
})
