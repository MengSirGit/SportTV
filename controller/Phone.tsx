import { useEffect, useRef, useState } from 'react'
import { link } from '../shared/link'
import {
  angles,
  vector,
  fresh,
  type Angles,
  type Hand,
  type DepthControl,
  isDepthControl,
  type Sample,
} from '../shared/protocol'
import { Rates } from '../shared/rates'
import { gripAfterTap, readyGrip, sideGrip } from '../shared/gripGuide'
import { GripDiagram } from '../shared/GripDiagram'
const depthKey = 'sporttv.depthControl'
function savedDepthControl(): DepthControl {
  try {
    const value = localStorage.getItem(depthKey)
    if (isDepthControl(value)) return value
  } catch {
    // Storage may be unavailable in a private browser.
  }
  return 'tip-left'
}
export function Phone() {
  const [depthControl, setDepthControl] = useState(savedDepthControl)
  const [paired, pair] = useState(false),
    [active, run] = useState(false),
    [status, set] = useState('等待配对'),
    [health, show] = useState('等待传感器'),
    [code, input] = useState(location.hash.slice(1)),
    [pulse, flash] = useState<{ id: string; hit: boolean }>()
  const conn = useRef<ReturnType<typeof link> | null>(null),
    live = useRef(false),
    vibrate = useRef(true),
    hand = useRef<Hand>('right'),
    connected = useRef(false)
  const seq = useRef(0),
    lastId = useRef(new Set<string>()),
    epoch = useRef(0)
  function pause(message: string, send = true) {
    epoch.current++
    if (send && live.current)
      conn.current?.send({ type: 'pause', tMs: performance.now() })
    live.current = false
    run(false)
    set(message)
    show('采集已停止')
  }
  function join(pin: string) {
    conn.current?.close()
    history.replaceState({}, '', location.pathname)
    set('配对中…')
    conn.current = link(
      'controller',
      (m) => {
        if (m.type === 'paired') {
          connected.current = true
          pair(true)
          pause('已就绪 · 请启用体感并校准', false)
        }
        if (['expired', 'offline'].includes(m.type)) {
          connected.current = false
          pair(false)
          pause(
            m.type === 'expired'
              ? '配对失效，请重新扫码'
              : '已掉线，等待重连或重新扫码',
            false,
          )
        }
        if (m.type === 'ready' && live.current) set('采集中 · 校准成功')
        if (m.type === 'error') set(m.message)
        if (m.type === 'calibrate' && live.current) set(gripAfterTap)
        if (m.type === 'haptic' && live.current && !lastId.current.has(m.id)) {
          lastId.current.add(m.id)
          flash({ id: m.id, hit: m.message === '命中' })
          const duration = m.band === '轻击' ? 18 : m.band === '重击' ? 60 : 35
          if (vibrate.current) navigator.vibrate?.(duration)
        }
      },
      pin,
    )
  }
  useEffect(() => {
    if (code) join(code)
    const visibility = (e: Event) => {
      if (document.hidden || e.type === 'pagehide')
        pause('已暂停 · 回到中央后重新校准')
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', visibility)
    return () => {
      conn.current?.close()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', visibility)
    }
  }, [])
  async function enable() {
    if (!isSecureContext)
      return set('连接不安全，请安装本机证书后通过 HTTPS 重开')
    if (!window.DeviceMotionEvent || !window.DeviceOrientationEvent)
      return set('传感器接口缺失，请换用 Android Chrome')
    const ticket = ++epoch.current
    try {
      const results = await Promise.all(
        [DeviceMotionEvent, DeviceOrientationEvent].map(
          (api: any) => api.requestPermission?.() ?? 'granted',
        ),
      )
      if (results.some((v) => v !== 'granted')) throw Error()
    } catch {
      return set('权限被拒，请在浏览器网站设置允许运动传感器后重试')
    }
    if (ticket !== epoch.current || document.hidden || !connected.current)
      return
    seq.current = 0
    live.current = true
    run(true)
    set(gripAfterTap)
    show('等待信号')
    conn.current?.send({
      type: 'resume',
      tMs: performance.now(),
      device: navigator.userAgent.slice(0, 512),
      hand: hand.current,
      depthControl,
    })
  }
  useEffect(() => {
    if (!active) return
    let orientation: Angles | null = null,
      orientationTMs: number | null = null,
      linear = false,
      gravity = false,
      gyro = false,
      last = performance.now()
    const rates = new Rates()
    const orient = (e: DeviceOrientationEvent) => {
      const o = { alpha: e.alpha, beta: e.beta, gamma: e.gamma }
      if (angles(o)) {
        orientation = o
        orientationTMs = performance.now()
      }
    }
    const motion = (e: DeviceMotionEvent) => {
      if (!live.current) return
      const xyz = (a: DeviceMotionEventAcceleration | null) =>
          a ? { x: a.x, y: a.y, z: a.z } : null,
        r = e.rotationRate
      const tMs = performance.now()
      const s: Sample = {
        v: 1,
        type: 'sample',
        seq: seq.current++,
        tMs,
        orientationTMs,
        orientation,
        accel: xyz(e.acceleration),
        accelGravity: xyz(e.accelerationIncludingGravity),
        rotationRate: r
          ? { alpha: r.alpha, beta: r.beta, gamma: r.gamma }
          : null,
        screenAngle: screen.orientation?.angle ?? 0,
      }
      linear = vector(s.accel)
      gravity = vector(s.accelGravity)
      gyro = angles(s.rotationRate)
      rates.add(s, tMs)
      if (fresh(s) && (linear || gravity || gyro)) last = tMs
      conn.current?.send(s)
    }
    const timer = setInterval(() => {
      const now = performance.now(),
        [a, b] = rates.read(now)
      show(
        '运动 ' +
          a +
          ' Hz · 姿态 ' +
          b +
          ' Hz · ' +
          (linear
            ? '线性加速度可用'
            : gravity
              ? '仅含重力 · 可移动，无法挥拍'
              : '缺线性信号') +
          (gyro ? '' : ' · 缺角速度'),
      )
      if (now - last > 2500) {
        const message = '缺少有效运动或姿态，请检查网站权限并重新启用'
        conn.current?.send({ type: 'error', message, tMs: now })
        pause(message)
      }
    }, 400)
    window.addEventListener('deviceorientation', orient)
    window.addEventListener('devicemotion', motion)
    return () => {
      clearInterval(timer)
      window.removeEventListener('deviceorientation', orient)
      window.removeEventListener('devicemotion', motion)
    }
  }, [active])
  return (
    <main className="phone">
      <b className="brand">
        SportTV <small>/ 手机控制器</small>
      </b>
      <section>
        <small>{paired ? '已配对' : '未连接'}</small>
        <h2>{status}</h2>
        <p>{health}</p>
        {active && pulse && (
          <span key={pulse.id} className="flash">
            {pulse.hit ? '回球命中' : '检测到挥拍'}
          </span>
        )}
        {active && (
          <p>
            保持横握，等球落台再挥拍。接球训练默认自动落点，攻深搓浅。
            使用原引擎时，前臂轻指左右。
            {depthControl === 'face'
              ? '屏幕略朝上打浅、略朝下打深。'
              : `屏幕朝${depthControl === 'tip-left' ? '左' : '右'}，抬高手机前端打深、压低打浅。`}
            红圈表示瞄到台外。
          </p>
        )}
      </section>
      {!paired ? (
        <>
          <input
            placeholder="输入电脑上的配对码"
            value={code}
            onChange={(e) => input(e.target.value.trim())}
          />
          <button onClick={() => join(code)}>配对</button>
        </>
      ) : (
        <>
          {!active ? (
            <>
              <GripDiagram />
              <p>
                启用或继续后看电脑，横握手机。{sideGrip}
                {readyGrip}
                稳住约半秒，看到校准成功后再挥拍，整局保持同一握法。请用腕带，清空周围空间。
              </p>
              <select
                aria-label="惯用手"
                defaultValue={hand.current}
                onChange={(e) => (hand.current = e.target.value as Hand)}
              >
                <option value="right">右手</option>
                <option value="left">左手</option>
              </select>
              <select
                aria-label="深浅控制"
                value={depthControl}
                onChange={(e) => {
                  const value = e.target.value
                  if (!isDepthControl(value)) return
                  setDepthControl(value)
                  try {
                    localStorage.setItem(depthKey, value)
                  } catch {
                    // Keep the choice for this session.
                  }
                }}
              >
                <option value="tip-left">抬压前端 · 屏幕朝左</option>
                <option value="tip-right">抬压前端 · 屏幕朝右</option>
                <option value="face">开合拍面 · 原方式</option>
              </select>
              <button className="primary" onClick={enable}>
                {status.includes('暂停') ? '继续并校准' : '启用体感'}
              </button>
            </>
          ) : (
            <>
              <button
                className="primary"
                onClick={() => {
                  set(gripAfterTap)
                  conn.current?.send({
                    type: 'calibrate',
                    tMs: performance.now(),
                  })
                }}
              >
                重新校准
              </button>
              <button onClick={() => pause('已暂停 · 继续时重新校准')}>
                暂停
              </button>
            </>
          )}
          <label>
            <input
              type="checkbox"
              defaultChecked={vibrate.current}
              onChange={(e) => (vibrate.current = e.target.checked)}
            />{' '}
            挥拍振动{' '}
            {typeof navigator.vibrate === 'function' ? '' : '（仅视觉反馈）'}
          </label>
        </>
      )}
      <a href="/diagnostics" target="_blank">
        连接诊断
      </a>
    </main>
  )
}
