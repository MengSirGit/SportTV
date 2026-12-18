import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { readFileSync } from 'node:fs'
import { X509Certificate } from 'node:crypto'
import { networkInterfaces } from 'node:os'
test('WSS handshake against local CA and local Wi-Fi IP in SAN', async () => {
  const cert = new X509Certificate(readFileSync('.certs/server.pem'))
  for (const entry of Object.values(networkInterfaces()).flat()) {
    if (
      entry?.family === 'IPv4' &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)
    )
      expect(cert.checkIP(entry.address)).toBeTruthy()
  }
  const ws = new WebSocket('wss://127.0.0.1:5443/ws', {
    origin: 'https://127.0.0.1:5443',
    ca: readFileSync('.certs/SportTV.crt'),
  })
  try {
    await once(ws, 'open')
    ws.send(
      JSON.stringify({
        v: 1,
        type: 'pair',
        role: 'controller',
        code: 'invalid',
      }),
    )
    const [raw] = await once(ws, 'message')
    expect(JSON.parse(String(raw)).type).toBe('error')
  } finally {
    ws.terminate()
  }
})
