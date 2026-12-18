import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import type { Role } from './protocol'
export function link(role: Role, notify: (m: any) => void, code = '') {
  let key = '',
    ws: WebSocket,
    done = false,
    timer = 0
  const send = (msg: object) => {
    if (ws?.readyState === 1 && ws.bufferedAmount < 32768)
      ws.send(JSON.stringify({ v: 1, ...msg }))
  }
  function connect() {
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws')
    ws.onopen = () => {
      if (!done) send({ type: 'pair', role, code, key })
    }
    ws.onmessage = (e) => {
      if (done) return
      const m = JSON.parse(e.data)
      if (m.key) key = m.key
      if (m.type === 'ping') send({ type: 'pong', tMs: m.tMs })
      else notify(m)
    }
    ws.onclose = (e) => {
      if (done) return
      if (e.code === 4001 || e.code === 1008) {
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
  const address = ip || invite?.networks[0]?.address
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
export function Diagnostics() {
  return (
    <main>
      <h1>连接诊断</h1>
      <p>
        {location.origin} ·{' '}
        {window.isSecureContext ? '安全上下文' : '需可信 HTTPS'}
      </p>
      <p>
        运动接口 {String(!!window.DeviceMotionEvent)} / 姿态接口{' '}
        {String(!!window.DeviceOrientationEvent)} / 振动{' '}
        {String(!!navigator.vibrate)}
      </p>
      <p>{navigator.userAgent}</p>
      <a href="/controller">手机端</a> · <a href="/">电脑端</a>
    </main>
  )
}
