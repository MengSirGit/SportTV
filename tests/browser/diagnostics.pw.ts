import { expect, test } from '@playwright/test'

test('diagnostics reports page, WebSocket and WebGL2 for desktop Chrome', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  // 1080p is the requested TV baseline; this is still desktop Chrome, not a TV.
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/diagnostics')
  await expect(
    page.getByRole('heading', { name: 'SportTV 连接诊断' }),
  ).toBeVisible()
  await expect(page.getByRole('row', { name: /页面与脚本加载/ })).toContainText(
    '通过',
  )
  await expect(page.getByRole('row', { name: /WebSocket \/ws/ })).toContainText(
    '通过',
    { timeout: 10000 },
  )
  await expect(page.getByRole('row', { name: /WebGL 2/ })).toContainText(
    '通过',
    { timeout: 10000 },
  )
  await expect(
    page.getByRole('row', { name: /ResizeObserver/ }),
  ).toContainText('通过')
  await expect(
    page.getByRole('row', { name: /HTMLDialogElement\.showModal/ }),
  ).toContainText('通过')
  await expect(
    page.getByRole('row', { name: /CanvasRenderingContext2D\.roundRect/ }),
  ).toContainText('通过')
  await expect(page.getByText('显示端必需能力未发现失败项')).toBeVisible()
  await expect(page.getByText(/screen \d+×\d+/)).toBeVisible()

  await page.getByRole('button', { name: '重新检测' }).click()
  await expect(page.getByRole('row', { name: /WebSocket \/ws/ })).toContainText(
    '通过',
    { timeout: 10000 },
  )
  await expect(page.getByText('显示端必需能力未发现失败项')).toBeVisible()
  expect(errors).toEqual([])
})
