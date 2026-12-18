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
const handle: RequestListener = async (req, res) => {
  const path = req.url?.split('?')[0] || ''
  const index = ['/', '/controller', '/diagnostics'].includes(path)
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
const hub = relay(networks, tls)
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
