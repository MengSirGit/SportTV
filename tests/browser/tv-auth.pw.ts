import { test, expect } from '@playwright/test'
import { networkInterfaces } from 'node:os'

test('TV authorization admits a non-local display, survives reload and is revoked', async ({
  page,
  browser,
}) => {
  const ip = Object.values(networkInterfaces())
    .flat()
    .find(
      (entry) =>
        entry &&
        entry.family === 'IPv4' &&
        !entry.internal &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address),
    )?.address
  test.skip(!ip, '需要私有局域网 IPv4 才能走非回环电视路径')

  await page.goto('/diagnostics')
  await page.getByRole('button', { name: '生成电视授权码' }).click()
  const code = ((await page.getByTestId('tv-code').textContent()) ?? '').trim()
  expect(code).toMatch(/^\d{6}$/)

  // The browser context ignores the certificate only for this desktop test;
  // the TV APK validates the PC certificate against its bundled local CA.
  const tvContext = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    ignoreHTTPSErrors: true,
  })
  // Stand in for the Android TV shell's JavascriptInterface bridge so the
  // revoke path also proves it asks the native layer to show a recovery screen.
  await tvContext.addInitScript(() => {
    ;(window as any).__authExpiredCalls = 0
    ;(window as any).SportTvTv = {
      onAuthExpired: () => {
        ;(window as any).__authExpiredCalls++
      },
    }
  })
  const tv = await tvContext.newPage()
  const status = async () => {
    const response = await page.request.get('/api/tv/status')
    expect(response.ok()).toBe(true)
    return (await response.json()) as {
      pending: { code: string } | null
      activeDisplays: number
    }
  }
  try {
    await tv.goto(`https://${ip}:5443/game#tv=${code}`)
    await expect(tv.getByRole('button', { name: /AI 对拉/ })).toBeVisible({
      timeout: 30000,
    })
    await expect.poll(async () => (await status()).activeDisplays).toBe(1)
    expect(tv.url()).not.toContain('#tv=')
    expect(await status()).toMatchObject({ pending: null })
    expect(
      await tv.evaluate(() => sessionStorage.getItem('sporttv.tvDisplayKey')),
    ).toBeTruthy()

    // A LAN client cannot mint or inspect TV codes.
    expect(
      await tv.evaluate(async () => {
        const response = await fetch('/api/tv/code', { method: 'POST' })
        return response.status
      }),
    ).toBe(403)

    // Refresh reconnects with the stored TV display key, not with the code.
    await tv.reload()
    await expect(tv.getByRole('button', { name: /AI 对拉/ })).toBeVisible({
      timeout: 30000,
    })
    await expect.poll(async () => (await status()).activeDisplays).toBe(1)

    // Revocation closes the authorized display and removes its stored key.
    await page.getByRole('button', { name: '撤销电视显示端' }).click()
    await expect
      .poll(async () => (await status()).activeDisplays, { timeout: 10000 })
      .toBe(0)
    await expect
      .poll(
        () =>
          tv.evaluate(() => sessionStorage.getItem('sporttv.tvDisplayKey')),
        { timeout: 10000 },
      )
      .toBeNull()
    await expect
      .poll(() =>
        tv.evaluate(() => (window as any).__authExpiredCalls as number),
      )
      .toBe(1)
  } finally {
    await tvContext.close()
  }
})
