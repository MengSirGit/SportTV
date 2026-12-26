import { test, expect, type Page } from '@playwright/test'
import { decode } from '../../replay/tape'
import { readFile } from 'node:fs/promises'
async function sendFrames(phone: Page, ms: number, x: number, z = 0, rate = 0) {
  await phone.evaluate(
    async ({ ms, x, z, rate }) => {
      const start = performance.now()
      do {
        const gamma = (rate * (performance.now() - start)) / 1000
        window.dispatchEvent(
          new DeviceOrientationEvent('deviceorientation', {
            alpha: 0,
            beta: 90,
            gamma,
          }),
        )
        window.dispatchEvent(
          new DeviceMotionEvent('devicemotion', {
            acceleration: { x, y: 0, z },
            accelerationIncludingGravity: { x, y: 9.8, z },
            rotationRate: { alpha: 0, beta: 0, gamma: rate },
          }),
        )
        await new Promise((resolve) => setTimeout(resolve, 16))
      } while (performance.now() - start < ms)
    },
    { ms, x, z, rate },
  )
}
test('paired Chrome pages: signals, calibration, recording, pause and import', async ({
  page,
  context,
}, info) => {
  const phone = await context.newPage()
  await phone.setViewportSize({ width: 390, height: 825 })
  const errors: string[] = []
  for (const p of [page, phone])
    p.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?lab')
  await page.getByText('旧版实验模式').click()
  await page.getByText('切换到 A / B / C').click()
  const code = await page.getByTestId('code').innerText()
  await expect(page.locator('.pair img')).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible()
  await page.screenshot({ path: info.outputPath('desk.png'), fullPage: true })
  await phone.goto('/controller#' + code)
  await expect(page.getByText(/手机已连接/)).toBeVisible()
  await phone.getByText('启用体感', { exact: true }).click()
  await expect(phone.getByRole('button', { name: '重新校准' })).toBeVisible()
  await expect(phone.getByText(/运动 \d+ Hz/)).toBeVisible()
  await expect(
    page.getByRole('status', { name: '横握校准' }),
  ).toContainText('手腕放松')
  await page.getByText('开始录制', { exact: true }).click()
  await sendFrames(phone, 1300, 0)
  await expect(phone.getByText(/校准成功/)).toBeVisible()
  await sendFrames(phone, 300, 2)
  await sendFrames(phone, 200, 0)
  await sendFrames(phone, 300, -2)
  await sendFrames(phone, 400, 0)
  const pos = page.locator('.ruler strong')
  await expect
    .poll(async () => parseFloat(await pos.innerText()))
    .toBeGreaterThan(20)
  await page.getByRole('button', { name: '停住', exact: true }).click()
  await phone.getByText('暂停', { exact: true }).click()
  await expect(page.getByText('已暂停', { exact: true })).toBeVisible()
  const hold = await pos.innerText()
  await sendFrames(phone, 600, -4)
  expect(await pos.innerText()).toBe(hold)
  const download = page.waitForEvent('download')
  await page.getByText('导出 JSON').click()
  const path = await (await download).path()
  const tape = decode(await readFile(path, 'utf8'))
  expect(tape.baseline?.linear).toBe(true)
  expect(tape.events.map((e) => e.name)).toContain('停住')
  console.log(
    'synthetic DOM motion:',
    hold,
    tape.samples.length,
    'frames',
    tape.stats,
  )
  const file = page.locator('input[type=file]')
  await file.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{'),
  })
  await expect(page.getByRole('alert')).toContainText('录制无效')
  await file.setInputFiles(path)
  await expect(page.getByText('播放结束')).toBeVisible({ timeout: 9000 })
  expect(await pos.innerText()).toBe(hold)
  await phone.getByText('继续并校准').click()
  await sendFrames(phone, 1150, 0)
  expect(await pos.innerText()).toBe(hold)
  await page.getByText('返回真机').click()
  await sendFrames(phone, 1300, 0)
  await expect(pos).toHaveText('0.0%')
  await expect(page.getByText(/断流/)).toBeVisible()
  await page.getByText(/手机已连接/).click()
  await expect(phone.getByText(/配对失效/)).toBeVisible()
  await expect(page.getByTestId('code')).toBeVisible()
  expect(await page.getByTestId('code').innerText()).not.toBe(code)
  expect(errors).toEqual([])
})
test('simulated 30 cm, modes, compare, paused replay', async ({
  page,
}, info) => {
  await page.goto('/?lab')
  await page.getByText('旧版实验模式').click()
  await page.getByText('切换到 A / B / C').click()
  await expect(page.getByLabel('模拟动作')).toHaveValue('0')
  await page.getByText('运行模拟').click()
  await expect(page.locator('.ruler strong')).toHaveText('+60.0%', {
    timeout: 8000,
  })
  await page.getByText('暂停回放').click()
  await page.screenshot({ path: info.outputPath('sim.png'), fullPage: true })
  await expect(page.locator('tbody tr').first()).toContainText('60.0')
  await page.getByText('分区控制').click()
  await expect(page.locator('.ruler strong')).toHaveText('+50.0%', {
    timeout: 8000,
  })
  await page.getByText('朝向控制').click()
  await expect(page.locator('.ruler strong')).toHaveText('0.0%')
})
test('arm mode is the default, simple strokes on both sides', async ({
  page,
}, info) => {
  await page.goto('/?lab')
  await expect(page.getByText('固定拍面')).toBeVisible()
  await expect(page.getByLabel('击球后辅助回中')).toBeChecked()
  await page.getByText('演示左右挥拍').click()
  await expect(page.locator('.verdict')).toHaveText('正手 · 慢挥', {
    timeout: 9000,
  })
  await page.screenshot({ path: info.outputPath('arm.png'), fullPage: true })
  await expect(page.getByLabel('相对校准姿态')).toContainText('滚转')
  await expect(page.locator('.verdict')).toHaveText('反手 · 快挥', {
    timeout: 9000,
  })
  await expect(page.getByText('播放结束')).toBeVisible()
  await expect(page.locator('.ruler strong')).toHaveText('0.0%')
  await page.getByText('返回真机').click()
  await expect(page.locator('.verdict')).toHaveText('等待挥拍')
})
test('denied motion permission and hidden page require deliberate restart', async ({
  page,
  context,
}) => {
  await page.goto('/?lab')
  const phone = await context.newPage()
  await phone.addInitScript(() => {
    Object.defineProperty(DeviceMotionEvent, 'requestPermission', {
      configurable: true,
      value: async () => 'denied',
    })
  })
  await phone.goto(
    '/controller#' + (await page.getByTestId('code').innerText()),
  )
  const enable = phone.getByRole('button', { name: '启用体感' })
  await enable.click()
  await expect(phone.getByText(/权限被拒/)).toBeVisible()
  await phone.evaluate(() =>
    Reflect.deleteProperty(DeviceMotionEvent, 'requestPermission'),
  )
  await enable.click()
  await expect(phone.getByRole('button', { name: '暂停' })).toBeVisible()
  await phone.evaluate(() => {
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByText('已暂停', { exact: true })).toBeVisible()
  await expect(phone.getByText('继续并校准')).toBeVisible()
})
