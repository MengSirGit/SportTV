import { networkInterfaces } from 'node:os'
import { createServer, type RequestListener } from 'node:http'
import { createServer as secure } from 'node:https'
import { readFile } from 'node:fs/promises'
import { relay } from './relay'
import { certificate } from './cert'
const networks = Object.entries(networkInterfaces()).flatMap(([name, rows]) =>
  (rows || [])
    .filter(
      (x) =>
        !x.internal &&
        x.family === 'IPv4' &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address),
    )
    .map(({ address }) => ({ name, address })),
)
const port = Number(process.env.PORT || 5173),
  tls = Number(process.env.TLS_PORT || 5443)
const ips = ['127.0.0.1', ...networks.map((n) => n.address)]
const hub = relay(networks, tls)
const isLoopback = (address: string) =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
const sendJson = (res: Parameters<RequestListener>[1], status: number, body: object) => {
  res
    .writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    .end(JSON.stringify(body))
}
const handle: RequestListener = async (req, res) => {
  const path = req.url?.split('?')[0] || ''
  // The TV display authorization API is intentionally reachable only from
  // this computer. A phone or TV on the LAN cannot mint its own display code.
  if (path.startsWith('/api/tv/')) {
    req.resume()
    if (!isLoopback(req.socket.remoteAddress || ''))
      return sendJson(res, 403, {
        error: '电视授权码只能从电脑本机生成或撤销',
      })
    const origin = req.headers.origin
    if (
      origin &&
      origin !== 'http://localhost:' + port &&
      origin !== 'http://127.0.0.1:' + port
    )
      return sendJson(res, 403, { error: '不接受跨站请求' })
    if (path === '/api/tv/code' && req.method === 'POST')
      return sendJson(res, 200, hub.issueTvCode() ?? {})
    if (path === '/api/tv/status' && req.method === 'GET')
      return sendJson(res, 200, hub.tvStatus())
    if (path === '/api/tv/revoke' && req.method === 'POST')
      return sendJson(res, 200, { revoked: hub.revokeTv() })
    return sendJson(res, 405, { error: '不支持的请求方法或地址' })
  }
  const index = ['/', '/game', '/lab', '/controller', '/diagnostics'].includes(
    path,
  )
  if (
    req.method !== 'GET' ||
    (!index && !/^\/assets\/[\w-]+\.(js|css)$/.test(path))
  ) {
    res.writeHead(404).end()
    return
  }
  try {
    const data = await readFile(index ? 'dist/index.html' : 'dist' + path)
    res
      .writeHead(200, {
        'Content-Type':
          (index
            ? 'text/html'
            : path.endsWith('.css')
              ? 'text/css'
              : 'text/javascript') + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' wss://" +
          req.headers.host +
          ' ws://' +
          req.headers.host,
      })
      .end(data)
  } catch {
    res.writeHead(404).end()
  }
}
const desk = createServer(handle),
  phone = secure(certificate(ips), handle)
hub.attach(
  desk,
  ['http://localhost:' + port, 'http://127.0.0.1:' + port],
  'http',
)
hub.attach(
  phone,
  [...ips, 'localhost'].map((ip) => 'https://' + ip + ':' + tls),
  'https',
)
desk.listen(port, '127.0.0.1', () =>
  console.log('SportTV  http://localhost:' + port),
)
phone.listen(tls, '0.0.0.0', () => console.log('HTTPS / WSS', networks, tls))
