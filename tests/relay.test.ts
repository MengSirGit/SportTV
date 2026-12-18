import { test, expect } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { relay } from '../server/relay'
test('one-use pairing, reconnect, pause gate, expiry, invalid origin and roles', async () => {
  const server = createServer(),
    hub = relay([], 5443, 400)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as any).port
  hub.attach(server, [url], 'http')
  function peer(origin = url) {
    const ws = new WebSocket(url.replace('http', 'ws') + '/ws', { origin })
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
  try {
    await once(peer('https://wrong.invalid').ws, 'error')
    const d = await pair('display')
    await d.next('joined')
    const { code } = await d.next('invite')
    const c = await pair('controller', { code }),
      { key } = await c.next('joined')
    await c.next('paired')
    await d.next('paired')
    await (await pair('controller', { code })).next('error')
    d.send({ type: 'ping', tMs: 12 })
    expect((await c.next('ping')).tMs).toBe(12)
    c.ws.close()
    await d.next('offline')
    await d.next('invite')
    await (await pair('controller', { code })).next('error')
    const b = await pair('controller', { key })
    await b.next('joined')
    await b.next('paired')
    await d.next('paired')
    b.send({ type: 'pause', tMs: 11 })
    await d.next('pause')
    b.send({
      type: 'sample',
      seq: 1,
      tMs: 13,
      orientationTMs: null,
      screenAngle: 0,
      accel: null,
      accelGravity: null,
      rotationRate: null,
      orientation: null,
    })
    b.send({ type: 'pong', tMs: 12 })
    await d.next('pong')
    b.send({ type: 'haptic', id: 'bad', tMs: 1 })
    await d.next('offline')
    const expired = await d.next('invite')
    await new Promise((resolve) => setTimeout(resolve, 440))
    await (await pair('controller', { code: expired.code })).next('error')
  } finally {
    hub.close()
    server.close()
  }
})
