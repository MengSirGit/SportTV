import { test, expect } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { TvAuth } from '../server/tvAuth'
import { relay } from '../server/relay'

test('TV codes are one-use, expire, limit attempts and revoke every issued display key', () => {
  let now = 1000
  let keys = 0
  const tv = new TvAuth({
    ttlMs: 1000,
    maxAttempts: 3,
    now: () => now,
    makeCode: () => '123456',
    makeKey: () => `tv-key-${++keys}`,
  })
  const pending = tv.issue()!
  expect(pending.code).toBe('123456')
  expect(pending.expiresAt).toBe(2000)
  expect(pending.attemptsLeft).toBe(3)
  expect(tv.status().activeDisplays).toBe(0)

  expect(tv.claim('000000')).toBeUndefined()
  expect(tv.status().pending?.attemptsLeft).toBe(2)
  expect(tv.claim('123456')).toBe('tv-key-1')
  expect(tv.isKey('tv-key-1')).toBe(true)
  // Replaying the consumed code cannot mint another display key.
  expect(tv.claim('123456')).toBeUndefined()
  expect(tv.status().pending).toBeNull()

  // Expiry is checked lazily at status/claim time.
  tv.issue()
  now = 3000
  expect(tv.status().pending).toBeNull()
  expect(tv.claim('123456')).toBeUndefined()

  // Three wrong guesses burn the current code.
  tv.issue()
  expect(tv.claim('000000')).toBeUndefined()
  expect(tv.claim('000000')).toBeUndefined()
  expect(tv.claim('000000')).toBeUndefined()
  expect(tv.status().pending).toBeNull()
  expect(tv.claim('123456')).toBeUndefined()

  tv.issue()
  expect(tv.claim('123456')).toBe('tv-key-2')
  expect(tv.revoke()).toEqual(['tv-key-1', 'tv-key-2'])
  expect(tv.isKey('tv-key-1')).toBe(false)
  expect(tv.isKey('tv-key-2')).toBe(false)
  expect(tv.status().activeDisplays).toBe(0)
})

test('non-local displays require TV authorization, can reconnect and are cut off on revoke', async () => {
  const server = createServer()
  // Inject the remote classification so this exercises the non-local path even
  // though the test transport itself is loopback. This does not prove LAN
  // reachability or device trust; those need a real TV on Wi-Fi.
  const hub = relay([], 5443, 400, {
    isLocal: () => false,
    tv: { ttlMs: 600, maxAttempts: 3 },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as any).port
  hub.attach(server, [url], 'http')
  function peer() {
    const ws = new WebSocket(url.replace('http', 'ws') + '/ws', { origin: url })
    const inbox: any[] = []
    ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())))
    return {
      ws,
      send: (m: object) => ws.send(JSON.stringify({ v: 1, ...m })),
      async next(type: string) {
        await expect
          .poll(() => inbox[0]?.type, { interval: 5, timeout: 1200 })
          .toBe(type)
        return inbox.shift()
      },
    }
  }
  async function pair(role: string, info = {}) {
    const p = peer()
    await once(p.ws, 'open')
    p.send({ type: 'pair', role, ...info })
    return p
  }
  const codeOf = (pending: { code: string } | null) => pending!.code
  try {
    const refused = await pair('display')
    await refused.next('error')

    const issued = hub.issueTvCode()!
    const wrong = issued.code === '000000' ? '999999' : '000000'
    for (let i = 0; i < 3; i++) {
      const guess = await pair('display', { code: wrong })
      await guess.next('error')
    }
    // The correct code no longer works after the attempt limit is spent.
    const burnt = await pair('display', { code: issued.code })
    await burnt.next('error')

    const issued2 = hub.issueTvCode()!
    const tv = await pair('display', { code: issued2.code })
    const { key } = await tv.next('joined')
    const { code } = await tv.next('invite')
    expect(typeof key).toBe('string')
    expect(hub.tvStatus().activeDisplays).toBe(1)

    // The same one-use code cannot authorize a second display.
    const replay = await pair('display', { code: issued2.code })
    await replay.next('error')

    const c = await pair('controller', { code })
    await c.next('joined')
    await c.next('paired')
    await tv.next('paired')

    // Refresh/reconnect with the TV display key restores the same room.
    tv.ws.close()
    await c.next('offline')
    const again = await pair('display', { key })
    await again.next('joined')
    await again.next('paired')
    await c.next('paired')

    const closed = once(again.ws, 'close')
    expect(hub.revokeTv()).toBe(1)
    expect((await closed)[0]).toBe(4001)
    expect(hub.tvStatus().activeDisplays).toBe(0)
    const revoked = await pair('display', { key })
    await revoked.next('error')

    // A fresh code works again after revocation.
    const issued3 = hub.issueTvCode()!
    expect(codeOf(issued3)).toMatch(/^\d{6}$/)
    const fresh = await pair('display', { code: issued3.code })
    await fresh.next('joined')
    await fresh.next('invite')
  } finally {
    hub.close()
    server.close()
  }
})
