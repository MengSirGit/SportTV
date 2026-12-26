import { randomBytes } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import type { Server } from 'node:http'
import { allowed, type Role } from '../shared/protocol'
import { TvAuth, type TvAuthOptions } from './tvAuth'

const secret = () => randomBytes(24).toString('hex')
export type RelayOptions = {
  isLocal?: (address: string) => boolean
  tv?: TvAuthOptions
}
type Peer = { socket?: WebSocket; key: string }
type Room = {
  display: Peer
  controller: Peer
  code: string
  expires: number
  lost: number
  active: boolean
  seq: number
  t: number
}
export function relay(
  networks: { name: string; address: string }[],
  port: number,
  ttl = 120000,
  options: RelayOptions = {},
) {
  const rooms = new Set<Room>(),
    wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
  const tv = new TvAuth(options.tv)
  const isLocal =
    options.isLocal ??
    ((address: string) =>
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address))
  const send = (ws: WebSocket | undefined, m: object) => {
    if (ws?.readyState === 1) {
      if (ws.bufferedAmount > 65536) return ws.terminate()
      ws.send(JSON.stringify({ v: 1, ...m }))
    }
  }
  function issue(r: Room) {
    r.code = randomBytes(8).toString('hex')
    r.expires = Date.now() + ttl
    send(r.display.socket, {
      type: 'invite',
      code: r.code,
      networks,
      port,
      ttl,
    })
  }
  function connected(r: Room) {
    r.active = false
    for (const role of ['display', 'controller'] as const) {
      send(r[role].socket, { type: 'paired', key: r[role].key })
    }
  }
  const alive = new Set<WebSocket>()
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.delete(ws)) ws.terminate()
      else ws.ping()
    }
    for (const r of rooms) {
      if (!r.display.socket && Date.now() - r.lost > 30000) {
        rooms.delete(r)
        r.controller.socket?.close(4001)
        continue
      }
      if (r.display.socket && !r.controller.socket && Date.now() >= r.expires)
        issue(r)
    }
  }, 5000)
  timer.unref()
  function accept(ws: WebSocket, local: boolean) {
    let room: Room | undefined, role: Role
    alive.add(ws)
    ws.on('pong', () => alive.add(ws))
    ws.on('error', () => ws.terminate())
    const initial = setTimeout(() => {
      if (!room) ws.close(4000)
    }, 10000)
    const reject = () => {
      send(ws, { type: 'error', message: '配对已失效或设备已占用，请重新扫码' })
      ws.close(4001)
    }
    ws.on('message', (raw, binary) => {
      if (ws.readyState !== 1) return
      let m
      try {
        m = JSON.parse(raw.toString())
      } catch {
        return ws.close(1008)
      }
      if (binary || m?.v !== 1) return ws.close(1008)
      if (!room) {
        if (m.type !== 'pair' || !['controller', 'display'].includes(m.role))
          return reject()
        role = m.role
        let claimedKey: string | undefined
        if (role === 'display' && !local) {
          if (m.key) {
            if (!tv.isKey(m.key)) return reject()
          } else {
            claimedKey = tv.claim(m.code)
            if (!claimedKey) return reject()
          }
        }
        const previous =
          typeof m.key === 'string'
            ? [...rooms].find(
                (r) =>
                  r[role].key === m.key &&
                  (!r.lost || Date.now() - r.lost < 30000),
              )
            : undefined
        if (previous) {
          if (previous[role].socket) return reject()
          room = previous
        } else if (role === 'display') {
          // A TV key is only useful for reconnecting to its original room.
          if (!local && m.key) return reject()
          room = {
            display: { key: claimedKey ?? secret() },
            controller: { key: secret() },
            code: '',
            expires: 0,
            lost: 0,
            active: false,
            seq: -1,
            t: -1,
          }
          rooms.add(room)
        } else {
          room = [...rooms].find(
            (r) =>
              r.code &&
              r.code === m.code &&
              Date.now() < r.expires &&
              r.display.socket &&
              !r.controller.socket,
          )
          if (!room) return reject()
          room.controller.key = secret()
        }
        room[role].socket = ws
        room.lost = 0
        room.code = ''
        send(ws, { type: 'joined', key: room[role].key })
        if (room.display.socket && room.controller.socket) connected(room)
        else if (role === 'display') issue(room)
        else send(ws, { type: 'offline' })
        return
      }
      const other =
        room[role === 'controller' ? 'display' : 'controller'].socket
      if (role === 'display' && m.type === 'unpair') {
        room.controller.key = secret()
        other?.close(4001)
        return
      }
      if (!allowed(role, m)) return ws.close(1008)
      if (!other) return
      if (m.type === 'pause') room.active = false
      if (m.type === 'resume') {
        room.active = true
        room.seq = room.t = -1
      }
      if (m.type === 'sample') {
        if (!room.active || m.seq <= room.seq || m.tMs <= room.t) return
        room.seq = m.seq
        room.t = m.tMs
      }
      if (m.type === 'haptic' && !room.active) return
      send(other, m)
    })
    ws.on('close', () => {
      clearTimeout(initial)
      alive.delete(ws)
      if (!room || !rooms.has(room)) return
      room[role].socket = undefined
      room.active = false
      room.lost = Date.now()
      if (role === 'display') {
        room.code = ''
        send(room.controller.socket, { type: 'offline' })
      } else {
        send(room.display.socket, { type: 'offline' })
        if (room.display.socket) issue(room)
      }
    })
  }
  return {
    attach(server: Server, origins: string[], scheme: string) {
      server.on('upgrade', (req, socket, head) => {
        const origin = scheme + '://' + req.headers.host
        if (
          req.url !== '/ws' ||
          req.headers.origin !== origin ||
          !origins.includes(origin)
        )
          return socket.destroy()
        wss.handleUpgrade(req, socket, head, (ws) =>
          accept(ws, isLocal(req.socket.remoteAddress || '')),
        )
      })
    },
    issueTvCode() {
      return tv.issue()
    },
    tvStatus() {
      return tv.status()
    },
    revokeTv() {
      const revoked = new Set(tv.revoke())
      let count = 0
      for (const room of rooms) {
        if (!revoked.has(room.display.key)) continue
        count++
        room.display.key = secret()
        room.display.socket?.close(4001)
      }
      return count
    },
    close() {
      clearInterval(timer)
      for (const ws of wss.clients) ws.terminate()
      wss.close()
    },
  }
}
