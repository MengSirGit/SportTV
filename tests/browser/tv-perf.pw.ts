import { test, expect } from '@playwright/test'

test('?tvdiag=1 shows a dismissible TV performance overlay with live frame and connection stats', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/game?tvdiag=1')
  const overlay = page.getByTestId('tv-perf')
  await expect(overlay).toBeVisible({ timeout: 30000 })
  await expect(overlay).toContainText('TV 性能诊断')
  await expect(overlay).toContainText('长帧 > 25 ms')
  await expect(overlay).toContainText('手机采样率')
  await expect(overlay).toContainText('姿态过旧次数')
  await expect(overlay).toContainText('网络 RTT')
  await expect(overlay).toContainText('断流 / 重连')
  await expect(overlay).toContainText('RTT 不等于动作到显示的总延迟')

  // Wait for at least one full rAF window and one recorder sample.
  await page.waitForTimeout(2300)
  const snapshot = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-perf-row]'))
    const text: Record<string, string> = {}
    for (const row of rows)
      text[row.getAttribute('data-perf-row') ?? ''] = row.textContent ?? ''
    return {
      rows: text,
      history: ((window as any).__sporttvPerfHistory ?? []).length,
      hasToggle: typeof (window as any).__sporttvPerfToggle === 'function',
    }
  })
  expect(snapshot.rows['渲染 FPS']).toMatch(/\d+/)
  expect(snapshot.rows['长帧 > 25 ms']).toMatch(/\d+ 次/)
  expect(snapshot.rows['手机采样率']).toMatch(/未配对|等待手机连接/)
  expect(snapshot.history).toBeGreaterThan(0)
  expect(snapshot.hasToggle).toBe(true)

  // The overlay is closable via its own button and can be reopened.
  await overlay.getByRole('button', { name: '关闭诊断' }).click()
  await expect(overlay).toHaveCount(0)
  await page.getByRole('button', { name: '显示性能诊断' }).click()
  await expect(page.getByTestId('tv-perf')).toBeVisible()

  // The Android TV shell uses this global toggle for the remote Menu/Info key.
  await page.evaluate(() => (window as any).__sporttvPerfToggle())
  await expect(page.getByTestId('tv-perf')).toHaveCount(0)
  await page.evaluate(() => (window as any).__sporttvPerfToggle())
  await expect(page.getByTestId('tv-perf')).toBeVisible()
})
