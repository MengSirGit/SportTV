import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import type { Role } from './protocol'

// Only TV display pages remember their reconnect key across a reload. A
// controller or the ordinary local display keeps its key in memory as before.
const tvKeyName = 'sporttv.tvDisplayKey'
const stored = {
  get(name: string) {
    try {
      return sessionStorage.getItem(name) ?? ''
    } catch {
      return ''
    }
  },
  set(name: string, value: string) {
    try {
      sessionStorage.setItem(name, value)
    } catch {
      /* Private mode or an embedded WebView without storage. */
    }
  },
  remove(name: string) {
    try {
      sessionStorage.removeItem(name)
    } catch {
      /* Nothing to clear. */
    }
  },
}
export function link(role: Role, notify: (m: any) => void, code = '') {
  let key = '',
    ws: WebSocket,
    done = false,
    timer = 0
  let tv = role === 'display' && (!!code || !!stored.get(tvKeyName))
  let joinCode = code
  if (tv) key = stored.get(tvKeyName)
  const send = (msg: object) => {
    if (ws?.readyState === 1 && ws.bufferedAmount < 32768)
      ws.send(JSON.stringify({ v: 1, ...msg }))
  }
  function connect() {
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws')
    ws.onopen = () => {
      if (!done) {
        send({ type: 'pair', role, code: joinCode, key: joinCode ? '' : key })
      }
    }
    ws.onmessage = (e) => {
      if (done) return
      const m = JSON.parse(e.data)
      if (m.key) {
        key = m.key
        if (tv) stored.set(tvKeyName, key)
      }
      if (m.type === 'joined') joinCode = ''
      if (m.type === 'ping')
        send({ type: 'pong', tMs: m.tMs, phoneMs: performance.now() })
      else notify(m)
    }
    ws.onclose = (e) => {
      if (done) return
      if (e.code === 4001 || e.code === 1008) {
        if (tv) {
          stored.remove(tvKeyName)
          tv = false
          try {
            // Android TV shell shows its setup screen with a recovery prompt;
            // ordinary desktop/mobile browsers simply do not define the bridge.
            ;(window as any).SportTvTv?.onAuthExpired?.()
          } catch {
            /* The bridge belongs to the optional Android TV WebView. */
          }
        }
        notify({ type: 'expired' })
        return
      }
      notify({ type: 'offline' })
      timer = window.setTimeout(connect, 1200)
    }
  }
  connect()
  return {
    send,
    close() {
      done = true
      clearTimeout(timer)
      ws.close()
    },
  }
}
export type Invite = {
  code: string
  networks: { name: string; address: string }[]
  port: number
}
export function Pair({ invite }: { invite?: Invite }) {
  const [ip, set] = useState(''),
    [qr, show] = useState('')
  // Prefer the address this page actually used. On a TV or another LAN
  // display that is the WLAN address, not whichever adapter came first.
  const preferred = invite?.networks.find(
    (network) => network.address === location.hostname,
  )?.address
  const address = ip || preferred || invite?.networks[0]?.address
  const url =
    address && invite
      ? 'https://' + address + ':' + invite.port + '/controller#' + invite.code
      : ''
  useEffect(() => {
    if (url) QRCode.toDataURL(url, { width: 224, margin: 2 }).then(show)
  }, [url])
  if (!invite) return <p>正在连接本地服务…</p>
  return (
    <section className="pair">
      {url && qr && <img width="180" src={qr} alt="手机配对二维码" />}
      <div>
        <h2>连接手机</h2>
        <p>
          电脑与手机连接同一 Wi-Fi，按 README 安装本机证书后用 Chrome 扫码。
        </p>
        {url ? (
          <>
            <select
              aria-label="选择网卡"
              value={address}
              onChange={(e) => set(e.target.value)}
            >
              {invite.networks.map((n) => (
                <option key={n.address} value={n.address}>
                  {n.name} · {n.address}
                </option>
              ))}
            </select>
            <p>{url.split('#')[0]}</p>
          </>
        ) : (
          <p>没有可用的局域网地址，联网后重启或使用 USB。</p>
        )}
        <small>一次性配对码 · 2 分钟自动更新</small>
        <strong data-testid="code">{invite.code}</strong>
      </div>
    </section>
  )
}
