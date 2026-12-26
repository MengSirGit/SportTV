import { test, expect } from '@playwright/test'

test('formal match: choose settings, serve, rotate, finish, replay and exit', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const start = new Date('2026-12-18T00:00:00Z')
  await page.clock.install({ time: start })
  await page.goto('/')
  const press = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  const shot = (name: string) =>
    page.screenshot({
      path: info.outputPath(name + '.png'),
      animations: 'disabled',
    })
  const step = (ms: number) => page.clock.fastForward(ms)
  await expect(page.getByText('正式比赛')).toBeVisible()
  await page.clock.pauseAt(new Date(start.getTime() + 30000))
  await shot('menu')
  await page.getByLabel('AI 难度').selectOption('初级')
  await press('正式比赛')
  await expect(page.getByRole('button', { name: '初级' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await press('高级')
  await shot('setup')
  await press('开始比赛')
  await step(2000)
  const board = page.getByLabel('比赛比分')
  const phase = (value: string) =>
    expect(page.locator('.flight')).toHaveAttribute('data-phase', value)
  const waitPhase = async (value: string, limit = 8000) => {
    for (let t = 0; t < limit; t += 50) {
      if (
        (await page.locator('.flight').getAttribute('data-phase')) === value
      )
        return
      await step(50)
    }
    await phase(value)
  }
  await phase('serve')
  await expect(board).toContainText('高级')
  await shot('serve')
  // Alternate two served points and two missed opponent serves. Every
  // attempt is now aimed in, so the receiver has to miss for the point to end.
  for (let i = 0; i < 11; i++) {
    if (i % 4 < 2) {
      await phase('serve')
      await page.keyboard.press('Space')
      await step(240)
      if (i === 0) await shot('double-bounce')
      await waitPhase('over')
    } else {
      await phase('ready')
      await step(1500)
      if (i === 2) await shot('receive')
      await waitPhase('over')
    }
    await phase('over')
    await expect(board.locator('.score-row strong')).toHaveText([
      '0',
      String(i + 1),
    ])
    if (i === 9) await expect(board).toContainText('对手赛点')
    if (i === 10) await shot('decided')
    await step(i === 10 ? 2800 : 1500)
  }
  await phase('done')
  await expect(page.getByLabel('比赛结算')).toContainText('0 – 11')
  await shot('final')
  await press('再赛一场')
  await step(200)
  await phase('serve')
  await expect(board.locator('.score-row strong')).toHaveText(['0', '0'])
  await press('退出比赛')
  await press('正式比赛')
  await press('三局两胜')
  await press('对手先发')
  await press('开始比赛')
  await step(2450)
  await phase('bounce')
  await page.keyboard.press('Space')
  await step(250)
  await phase('return')
  await expect(board).toContainText('三局两胜')
  await shot('play')
  await press('暂停')
  await step(300)
  await phase('paused')
  await press('继续比赛')
  await step(200)
  await phase('ready')
  await press('退出比赛')
  expect(errors).toEqual([])
})

test('a player can win a game with wide fast serves and returns', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const start = new Date('2026-12-18T00:00:00Z')
  await page.clock.install({ time: start })
  await page.goto('/')
  await page.getByText('正式比赛').click()
  await page.clock.pauseAt(new Date(start.getTime() + 30000))
  await page.getByRole('button', { name: '初级' }).click()
  await page.getByText('开始比赛').click()
  const step = (ms: number) => page.clock.fastForward(ms)
  for (let i = 0; i < 11; i++) {
    const serving = i % 4 < 2
    await step(serving ? 500 : 1600)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    for (let j = 0; j < 14; j++) await page.keyboard.press('Alt+ArrowRight')
    await page.keyboard.press('Shift+Space')
    await step(1000)
    await expect(page.locator('.score-row strong')).toHaveText([
      String(i + 1),
      '0',
    ])
    await step(i === 10 ? 2800 : 1500)
  }
  await expect(page.getByText('你赢了！')).toBeVisible()
  await expect(page.locator('.final-score strong')).toHaveText('11 – 0')
  await page.screenshot({
    path: info.outputPath('win.png'),
    animations: 'disabled',
  })
})

test('a landscape phone can serve and resume the match after recalibration', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: '连接手机' }).click()
  const phone = await context.newPage()
  await phone.goto(
    '/controller#' + (await page.getByTestId('code').innerText()),
  )
  await phone.getByLabel('深浅控制').selectOption('tip-left')
  await phone.getByText('启用体感', { exact: true }).click()
  await expect(phone.getByRole('button', { name: '重新校准' })).toBeVisible()
  await phone.evaluate(() => {
    let until = 0
    let tip = 0
    window.addEventListener('tip', (ev) => {
      tip = (ev as CustomEvent<number>).detail
    })
    window.addEventListener('swing', () => {
      until = performance.now() + 155
    })
    window.setInterval(() => {
      const moving = performance.now() < until
      window.dispatchEvent(
        new DeviceOrientationEvent('deviceorientation', {
          alpha: 0,
          beta: moving ? 18 : tip,
          gamma: -90,
        }),
      )
      window.dispatchEvent(
        new DeviceMotionEvent('devicemotion', {
          acceleration: { x: 0, y: 0, z: moving ? -35 : 0 },
          rotationRate: { alpha: 0, beta: moving ? 300 : 0, gamma: 0 },
        }),
      )
    }, 16)
  })
  await page.bringToFront()
  await page.getByRole('button', { name: '正式比赛' }).click()
  await page.getByRole('button', { name: '开始比赛' }).click()
  const flight = page.locator('.flight')
  const score = page.locator('.score-row strong')
  const aim = page.locator('.aim-panel strong')
  const setTip = (angle: number) =>
    phone.evaluate(
      (detail) => window.dispatchEvent(new CustomEvent('tip', { detail })),
      angle,
    )
  await expect(aim).toHaveText('瞄准 · 中深')
  await expect(page.locator('.aim-panel small')).toContainText('抬高前端')
  await setTip(15)
  await expect(aim).toHaveText('瞄准 · 中深')
  await setTip(-15)
  await expect(aim).toHaveText('瞄准 · 中浅')
  await expect
    .poll(async () =>
      page
        .locator('.aim-map i')
        .evaluate((node) => parseFloat((node as HTMLElement).style.top)),
    )
    .toBeGreaterThan(68)
  await phone.evaluate(() => window.dispatchEvent(new Event('swing')))
  await expect(flight).toHaveAttribute('data-phase', 'return')
  await expect(aim).toContainText('下一拍')
  // Either a missed receive or an unreturned serve ends the point.
  await expect(flight).toHaveAttribute('data-phase', 'serve', { timeout: 8000 })
  const after = await score.allTextContents()
  expect(after.map(Number).reduce((a, b) => a + b, 0)).toBe(1)
  await phone.getByRole('button', { name: '暂停' }).click()
  await expect(flight).toHaveAttribute('data-phase', 'paused')
  await expect(phone.getByLabel('深浅控制')).toHaveValue('tip-left')
  await setTip(0)
  await phone.getByRole('button', { name: '继续并校准' }).click()
  await expect(flight).toHaveAttribute('data-phase', 'serve', { timeout: 8000 })
  await expect(score).toHaveText(after)
  await expect(page.getByLabel('我方发球')).toBeVisible()
})
