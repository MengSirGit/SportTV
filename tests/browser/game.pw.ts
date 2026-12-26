import { test, expect } from '@playwright/test'
import { armDemo, simulated } from '../../replay/sim'

test('guided phone reach applies each side, survives recentering and resets', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await page.getByRole('button', { name: '连接手机' }).click()
  const phone = await context.newPage()
  await phone.goto(
    '/controller#' + (await page.getByTestId('code').innerText()),
  )
  await expect(phone.getByText(/长边水平.*屏幕朝左或朝右/)).toBeVisible()
  await expect(phone.getByRole('img', { name: /侧视图/ })).toBeVisible()
  await phone.getByLabel('惯用手').selectOption('left')
  await phone.getByText('启用体感', { exact: true }).click()
  await expect(phone.getByRole('button', { name: '重新校准' })).toBeVisible()
  await expect(phone.getByText(/运动 \d+ Hz/)).toBeVisible()
  await phone.evaluate(() => {
    let yaw = 0
    let moving = true
    let frame = 0
    window.addEventListener('rest', () => {
      moving = false
    })
    window.addEventListener('reach', (e) => {
      yaw = (e as CustomEvent<number>).detail
    })
    window.setInterval(() => {
      window.dispatchEvent(
        new DeviceOrientationEvent('deviceorientation', {
          // Landscape, screen towards the left, top towards the monitor.
          alpha: (360 - yaw) % 360,
          beta: 0,
          gamma: -90,
        }),
      )
      window.dispatchEvent(
        new DeviceMotionEvent('devicemotion', {
          acceleration: { x: ++frame % 2 ? 0.28 : -0.28, y: 0, z: 0 },
          rotationRate: { alpha: 0, beta: moving ? 30 : 0, gamma: 0 },
        }),
      )
    }, 16)
  })
  const reach = (angle: number) =>
    phone.evaluate(
      (a) => window.dispatchEvent(new CustomEvent('reach', { detail: a })),
      angle,
    )
  const setup = page.getByRole('button', { name: '横移校准' })
  const paddle = page.locator('.bat3d')
  await page.bringToFront()
  const guide = page.getByRole('status', { name: '横握校准' })
  await expect(guide).toContainText('左手')
  await expect(guide).toContainText('屏幕朝左或朝右')
  await expect(guide).toContainText('自动重试')
  await expect(setup).toBeDisabled()
  await phone.evaluate(() => window.dispatchEvent(new Event('rest')))
  await expect(guide).toContainText(/保持静止\s*0\.\d 秒/)
  await expect(guide).toContainText('横握到位')
  await page.screenshot({ path: info.outputPath('calibration.png') })
  await expect(page.getByText(/校准成功/)).toBeVisible()
  await expect(paddle).toHaveCSS('left', '640px')
  await phone.getByRole('button', { name: '重新校准' }).click()
  await expect(guide).toContainText('横握手机')
  await expect(guide).toContainText('保持静止')
  await expect(setup).toBeEnabled()
  await expect(paddle).toHaveCSS('left', '640px')
  await setup.click()
  await expect(page.getByText(/向右自然展开/)).toBeVisible()
  await reach(55)
  await expect(page.getByText(/向左自然展开/)).toBeVisible()
  await page.screenshot({ path: info.outputPath('guide.png') })
  await reach(-35)
  await expect(page.getByText(/回到中央，保持静止/)).toBeVisible()
  await reach(0)
  await expect(page.getByText('已保存到此浏览器')).toBeVisible()
  await expect(page.getByText('左 35°')).toBeVisible()
  await expect(page.getByText('右 55°')).toBeVisible()
  await page.screenshot({ path: info.outputPath('range.png') })
  await page.getByRole('button', { name: '完成' }).click()
  await page.getByRole('button', { name: '回中' }).click()
  await expect(setup).toBeDisabled()
  await expect(setup).toBeEnabled()
  await reach(-36)
  await expect(paddle).toHaveCSS('left', '192px')
  await setup.click()
  await page.getByRole('button', { name: '恢复默认' }).click()
  await expect
    .poll(async () =>
      parseFloat(await paddle.evaluate((el) => getComputedStyle(el).left)),
    )
    .toBeCloseTo(640 - (448 * 33.4) / 47.4, 0)
})

test('phone locks pre-swing aim independently of footwork and vibrates only on contact', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: '连接手机' }).click()
  const phone = await context.newPage()
  await phone.goto(
    '/controller#' + (await page.getByTestId('code').innerText()),
  )
  await phone.getByLabel('深浅控制').selectOption('face')
  await phone.getByText('启用体感', { exact: true }).click()
  await expect(page.getByText('接球训练')).toBeDisabled()
  await expect(phone.getByRole('button', { name: '重新校准' })).toBeVisible()
  await expect(phone.getByText(/运动 \d+ Hz/)).toBeVisible()
  await phone.evaluate(() => {
    let until = 0,
      recovering = false
    let peak = 0
    const durations: number[] = []
    Object.defineProperty(navigator, 'vibrate', {
      value: (ms: number) => {
        durations.push(ms)
        document.body.dataset.vibration = durations.join(',')
        return true
      },
    })
    let pitch = 0,
      yaw = 0
    window.addEventListener('rest-right', () => {
      yaw = 32
    })
    window.addEventListener('point-left-short', () => {
      pitch = -14
      yaw = 17
    })
    window.addEventListener('point-right-deep', () => {
      // Relative to the original resting heading (32°), not a fresh centre
      // captured after the first hit: aim right of that neutral and deep.
      pitch = 0
      yaw = 49
    })
    window.addEventListener('strike', () => {
      until = performance.now() + 240
      peak = recovering ? 80 : 35
      recovering = true
    })
    window.setInterval(() => {
      // Before the hit, move beyond the sideline below the old
      // detection thresholds. Only the subsequent stroke should count.
      const remaining = until - performance.now()
      const windingUp = remaining > 150
      const hit = remaining > 0 && !windingUp
      window.dispatchEvent(
        new DeviceOrientationEvent('deviceorientation', {
          // Landscape, screen towards the right.
          alpha: windingUp ? 280 : hit ? yaw : (360 - yaw) % 360,
          beta: 0,
          gamma: hit ? 90 : 90 + pitch,
        }),
      )
      window.dispatchEvent(
        new DeviceMotionEvent('devicemotion', {
          acceleration: { x: 0, y: 0, z: windingUp ? -4 : hit ? -peak : 0 },
          // The second feed starts during a controlled turn. The old
          // 130 deg/s quiet gate left the target white for the whole ball.
          rotationRate: {
            alpha: 0,
            beta: windingUp ? 120 : hit ? 300 : recovering ? 150 : 0,
            gamma: 0,
          },
        }),
      )
    }, 16)
  })
  // Keep the court in the foreground. Chrome throttles background frames
  // to about 1 Hz, longer than the entire receive window.
  await page.bringToFront()
  await expect(page.getByText('接球训练')).toBeEnabled()
  await phone.evaluate(() => window.dispatchEvent(new Event('rest-right')))
  // Wait for the phone's off-centre resting pose to reach the court.
  await expect
    .poll(() =>
      page
        .locator('.bat3d')
        .evaluate((el) => parseFloat((el as HTMLElement).style.left)),
    )
    .toBeGreaterThan(65)
  await page.getByText('接球训练').click()
  await page.getByRole('button', { name: '体感调试 · 新' }).click()
  await page.getByRole('button', { name: '原引擎' }).click()
  await page.getByRole('button', { name: '收起体感调试' }).click()
  const aim = page.locator('.aim-panel strong')
  await expect(aim).toHaveText('瞄准 · 中深')
  await phone.evaluate(() =>
    window.dispatchEvent(new Event('point-left-short')),
  )
  await expect(aim).toHaveText('瞄准 · 左浅')
  const bounce = () =>
    page.waitForFunction(
      () =>
        document.querySelector('.flight')?.getAttribute('data-phase') ===
        'bounce',
      undefined,
      { polling: 15 },
    )
  const swing = () =>
    phone.evaluate(() => window.dispatchEvent(new Event('strike')))
  await bounce()
  await swing()
  await expect(page.getByText('快挥 · 命中')).toBeVisible()
  await expect(aim).toContainText('下一拍')
  await expect(page.locator('.impact-readout span')).toHaveText('正常 56%')
  await expect(phone.locator('body')).toHaveAttribute('data-vibration', '35')
  await expect(phone.getByText('回球命中')).toBeAttached()
  const first = await phone.locator('.flash').elementHandle()
  // The next feed keeps aiming live instead of waiting at a new centre.
  await expect(aim).toContainText('瞄准')
  await phone.evaluate(() =>
    window.dispatchEvent(new Event('point-right-deep')),
  )
  await expect(aim).toHaveText('瞄准 · 右深')
  await bounce()
  await swing()
  await expect(page.getByText('2 连中')).toBeVisible()
  await expect(aim).toContainText('下一拍')
  await expect(page.locator('.impact-readout span')).toHaveText('重击 85%')
  await expect(phone.locator('body')).toHaveAttribute('data-vibration', '35,60')
  await expect.poll(() => first!.evaluate((el) => el.isConnected)).toBe(false)
  const second = await phone.locator('.flash').elementHandle()
  await expect(page.getByText('未挥拍')).toBeVisible({ timeout: 6500 })
  await expect(phone.locator('body')).toHaveAttribute('data-vibration', '35,60')
  await expect(page.locator('.impact-readout')).toHaveCount(0)
  expect(await second!.evaluate((el) => el.isConnected)).toBe(true)
  await phone.getByText('暂停', { exact: true }).click()
  await expect(page.locator('.flight')).toHaveAttribute('data-phase', 'paused')
  await expect(page.getByText('断开手机')).toBeVisible()
})

test('ten feeds, both returns, pause, summary and restart', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  const start = new Date('2026-12-18T00:00:00Z')
  await page.clock.install({ time: start })
  await page.goto('/')
  await page.getByText('鼠标试挥').click()
  await page.clock.pauseAt(new Date(start.getTime() + 30000))
  await page.evaluate(() => {
    const startSource = AudioBufferSourceNode.prototype.start
    const peaks: number[] = []
    AudioBufferSourceNode.prototype.start = function (...args) {
      peaks.push(Math.max(...this.buffer!.getChannelData(0)))
      document.body.dataset.sounds = JSON.stringify(peaks)
      startSource.apply(this, args)
    }
  })
  await page.getByText('接球训练').click()
  const step = async (ms: number) => page.clock.fastForward(ms)
  const shot = async (name: string) =>
    page.screenshot({ path: info.outputPath(name + '.png') })
  const bat = page.locator('.bat3d')
  const checkOcclusion = async (face: string) => {
    await expect(bat).toHaveAttribute('data-face', face)
    // Both canvases have transparent backgrounds and no z-index. Verify
    // the paddle is in front at the centre of the strike on both faces.
    const layers = await bat.evaluate((paddle) => {
      const flight = document.querySelector<HTMLElement>('.flight')!
      const rect = paddle.getBoundingClientRect()
      paddle.style.pointerEvents = flight.style.pointerEvents = 'auto'
      const stack = document.elementsFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      )
      paddle.style.pointerEvents = flight.style.pointerEvents = ''
      return stack
        .filter((el) => el === paddle || el === flight)
        .map((el) => el.className)
    })
    expect(layers).toEqual(['bat3d', 'flight'])
  }
  await page.mouse.move(180, 495)
  const aim = page.locator('.aim-panel strong')
  await expect(aim).toHaveText('瞄准 · 中深')
  await page.mouse.move(450, 315)
  await step(600)
  await expect(aim).toHaveText('瞄准 · 左深')
  await page.keyboard.press('ArrowDown')
  await expect(bat).toHaveCSS('left', '640px')
  await step(1650)
  await expect(page.locator('.flight')).toHaveAttribute('data-phase', 'feed')
  await expect(aim).toHaveText('瞄准 · 左浅')
  await shot('feed')
  await step(210)
  const paddleX = () =>
    bat.evaluate((el) => parseFloat(getComputedStyle(el).left))
  await expect.poll(paddleX).toBeCloseTo(841.6, 0)
  await expect(bat).toHaveAttribute('data-face', 'red')
  await shot('bounce')
  await step(80)
  await page.keyboard.press('Shift+Space')
  await page.mouse.move(900, 356)
  await page.keyboard.press('ArrowUp')
  await step(125)
  await checkOcclusion('red')
  await shot('forehand-impact')
  await step(45)
  await expect(aim).toHaveText('已锁定 · 左浅')
  await expect(page.getByText('快挥 · 命中')).toBeVisible()
  await expect(page.locator('.impact-readout em')).toHaveText('Perfect')
  await expect(page.locator('.impact-readout span')).toHaveText('重击 85%')
  await shot('contact')
  await step(270)
  await shot('return')
  // Render the far bounce before skipping the remainder of this feed.
  await step(150)
  await step(770)
  const sounds = () =>
    page.evaluate(
      () => JSON.parse(document.body.dataset.sounds ?? '[]') as number[],
    )
  const peaks = await sounds()
  expect(peaks).toHaveLength(3)
  expect(peaks[1]).toBeGreaterThan(peaks[0])
  expect(peaks[2]).toBeGreaterThan(0)
  await page.getByRole('button', { name: '关闭音效' }).click()
  await page.getByText('暂停', { exact: true }).click()
  await step(120)
  await step(4000)
  await expect(page.getByText('训练已暂停')).toBeVisible()
  await page.getByText('继续训练').click()
  await step(120)
  await page.mouse.move(1060, 490)
  await page.mouse.move(900, 356)
  await step(1150)
  await expect(aim).toHaveText('瞄准 · 右浅')
  await page.keyboard.press('ArrowUp')
  await step(370)
  await expect(bat).toHaveAttribute('data-face', 'black')
  await expect.poll(paddleX).toBeCloseTo(438.4, 0)
  await shot('backhand')
  await step(290)
  await page.mouse.click(1060, 490)
  await step(90)
  await checkOcclusion('black')
  await shot('late-contact')
  await step(100)
  await expect(page.getByText('慢挥 · 命中')).toBeVisible()
  await expect(page.locator('.impact-readout em')).toHaveText('Good')
  await expect(page.locator('.impact-readout span')).toHaveText('轻击 25%')
  await expect(aim).toHaveText('已锁定 · 右深')
  await step(1200)
  expect(await sounds()).toEqual(peaks)
  await page.getByRole('button', { name: '开启音效' }).click()
  for (let i = 0; i < 8; i++) {
    await step(2200)
    await step(800)
  }
  await expect(page.getByText('接球训练完成')).toBeVisible()
  await expect(page.locator('.drill-results p')).toContainText('最高连中 2 球')
  await expect(page.locator('.placed')).toHaveText(['右深 1', '左浅 1'])
  await expect(page.locator('.perfect-total')).toHaveText('Perfect 1 球')
  await shot('summary')
  await page.getByText('再来一组').click()
  await step(100)
  await expect(page.locator('.wordmark strong')).toHaveText('命中 0 / 10')
  await page.getByText('退出训练').click()
  await expect(page.getByText('接球训练')).toBeVisible()
  expect(errors).toEqual([])
})

test('shakehand grip exposes opposite faces across the table', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 810 })
  await page.goto('/')
  const bat = page.locator('.bat3d')
  await expect(bat).toHaveAttribute('data-face', 'red')
  await page.getByText('鼠标试挥').click()
  for (const [x, face] of [
    [1060, 'red'],
    [370, 'black'],
  ] as const) {
    await page.mouse.move(x, 410)
    await expect(bat).toHaveCSS('left', x + 'px')
    await expect(bat).toHaveAttribute('data-face', face)
    await page.screenshot({ path: info.outputPath(face + '.png') })
  }
  await page.mouse.move(710, 400)
  await expect(bat).toHaveAttribute('data-face', 'black')
  await page.mouse.move(1100, 400)
  await expect(bat).toHaveAttribute('data-face', 'red')
})

test('court renders, mouse and keyboard strokes, then a live phone takes over', async ({
  page,
  context,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.setViewportSize({ width: 1440, height: 810 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: '鼠标试挥' })).toBeVisible({
    timeout: 12000,
  })
  await page.screenshot({ path: info.outputPath('court.png') })
  await page.getByRole('button', { name: '全屏', exact: true }).click()
  await page.getByRole('button', { name: '退出全屏' }).click()
  await page.getByText('鼠标试挥').click()
  await page.mouse.click(300, 420)
  const firstStroke = await page.evaluate(() => performance.now())
  await expect(page.locator('.shot-feedback')).toHaveText('反手 · 慢挥')
  await expect(page.locator('.bat3d')).toHaveCSS('left', '300px')
  await page.mouse.move(1050, 440)
  await expect(page.locator('.bat3d')).toHaveCSS('left', '1050px')
  // Lateral control now returns before the 450ms double-click guard expires.
  await page.waitForFunction(
    (start) => performance.now() - start >= 450,
    firstStroke,
  )
  await page.keyboard.press('Shift+Space')
  await expect(page.locator('.shot-feedback')).toHaveText('正手 · 快挥')
  await page.getByRole('button', { name: '连接手机' }).click()
  const code = await page.getByTestId('code').innerText()
  const phone = await context.newPage()
  await phone.goto('/controller#' + code)
  await phone.getByText('启用体感', { exact: true }).click()
  await expect(phone.getByRole('button', { name: '重新校准' })).toBeVisible()
  await expect(page.locator('dialog')).not.toBeVisible()
  await phone.bringToFront()
  await expect(phone.getByText(/运动 \d+ Hz/)).toBeVisible()
  await phone.evaluate(
    async (rows) => {
      // Give the controller its grip preparation interval, then run
      // the existing baseline and stroke at the recorded cadence.
      for (let i = -150; i < rows.length; i += 2) {
        const s = rows[Math.max(0, i)]
        window.dispatchEvent(
          new DeviceOrientationEvent('deviceorientation', s.orientation!),
        )
        window.dispatchEvent(
          new DeviceMotionEvent('devicemotion', {
            acceleration: s.accel!,
            rotationRate: s.rotationRate!,
          }),
        )
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
    },
    simulated(armDemo).samples.slice(0, 315),
  )
  await expect(page.locator('.shot-feedback')).toHaveText('正手 · 慢挥')
  await phone.getByRole('button', { name: '暂停' }).click()
  await expect(page.getByRole('button', { name: '断开手机' })).toBeVisible()
  await page.getByRole('link', { name: '体感实验室' }).click()
  await expect(page.getByText('演示左右挥拍')).toBeVisible()
  await page.getByRole('link', { name: '海岛球场' }).click()
  await expect(page.getByText('鼠标试挥')).toBeVisible()
  expect(errors).toEqual([])
})
