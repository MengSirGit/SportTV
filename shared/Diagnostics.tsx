import { useEffect, useState } from 'react'

// This page is intentionally display/controller agnostic: the TV browser only
// needs rendering and networking, while the phone controller only needs
// sensors and WebSocket. Each check states which device needs it so a missing
// TV sensor or a missing phone WebGL context is not reported as a failure.
type Status = 'ok' | 'fail' | 'warn' | 'pending'
type Row = {
  label: string
  status: Status
  detail: string
  scope: string
}

const statusText: Record<Status, string> = {
  ok: '通过',
  fail: '不通过',
  warn: '需确认',
  pending: '检测中…',
}
const statusColor: Record<Status, string> = {
  ok: '#63e6a6',
  fail: '#ff7b72',
  warn: '#ffd166',
  pending: '#9fb3c8',
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function staticRow(
  label: string,
  isSupported: boolean,
  detail: string,
  scope: string,
  missing: 'fail' | 'warn' = 'fail',
): Row {
  return { label, status: isSupported ? 'ok' : missing, detail, scope }
}

function supported(test: () => unknown) {
  try {
    return !!test()
  } catch {
    return false
  }
}

function probeWebSocket(url: string) {
  return new Promise<{ ok: boolean; detail: string }>((resolve) => {
    let settled = false
    let ws: WebSocket | undefined
    let timer = 0
    const finish = (ok: boolean, detail: string) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      try {
        ws?.close()
      } catch {
        /* The socket has already closed. */
      }
      resolve({ ok, detail })
    }
    try {
      ws = new WebSocket(url)
      ws.onopen = () => finish(true, `已建立连接：${url}`)
      ws.onerror = () =>
        finish(
          false,
          `无法建立 ${url}。检查 5443 端口、WSS 证书信任、网络隔离或 Origin/Host。`,
        )
      ws.onclose = (event) => {
        if (!settled)
          finish(
            false,
            `连接被关闭（code ${event.code}）。检查服务是否运行、Origin/Host 是否匹配。`,
          )
      }
      timer = window.setTimeout(
        () => finish(false, `等待 ${url} 连接超时`),
        8000,
      )
    } catch (error) {
      finish(false, `无法创建 WebSocket：${errorText(error)}`)
    }
  })
}

function probeWebGL2(): { ok: boolean; detail: string } {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2')
    if (!gl)
      return {
        ok: false,
        detail:
          '无法创建 WebGL 2 上下文：电视/电脑浏览器或 GPU 驱动不支持，或硬件加速被禁用。电视可保留 HDMI 方案。',
      }
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = debug
      ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER)
    const version = gl.getParameter(gl.VERSION)
    const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    // A tiny clear + read-back catches contexts that exist but cannot draw.
    canvas.width = 2
    canvas.height = 2
    gl.clearColor(0.1, 0.2, 0.3, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    const pixel = new Uint8Array(4)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    const drew = pixel[3] === 255
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return {
      ok: drew,
      detail: `${String(version)} · ${String(renderer)} · 最大纹理 ${String(maxTexture)}${drew ? '' : ' · 清屏回读失败'}`,
    }
  } catch (error) {
    return { ok: false, detail: `WebGL 2 检测异常：${errorText(error)}` }
  }
}

type TvPending = {
  code: string
  expiresAt: number
  remainingMs: number
  attemptsLeft: number
}
type TvStatus = { pending: TvPending | null; activeDisplays: number }

function TvControl() {
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(
    location.hostname,
  )
  const [status, setStatus] = useState<TvStatus | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [supported, setSupported] = useState(true)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    if (!local) return
    let cancelled = false
    const refresh = async () => {
      try {
        const response = await fetch('/api/tv/status', { cache: 'no-store' })
        if (cancelled) return
        if (response.status === 404) {
          setSupported(false)
          return
        }
        if (response.ok) setStatus((await response.json()) as TvStatus)
      } catch {
        /* The service may be restarting; the next poll retries. */
      }
    }
    refresh()
    const poll = window.setInterval(refresh, 2000)
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      cancelled = true
      window.clearInterval(poll)
      window.clearInterval(tick)
    }
  }, [local])

  if (!local) return null
  const act = async (path: string) => {
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch(path, { method: 'POST' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        setMessage(body.error ?? `请求失败（HTTP ${response.status}）`)
      } else if (path === '/api/tv/code') {
        setStatus((current) => ({
          pending: body as TvPending,
          activeDisplays: current?.activeDisplays ?? 0,
        }))
        setNow(Date.now())
        setMessage('授权码已生成：请在 Android TV 的 SportTV 应用输入。')
      } else if (path === '/api/tv/revoke') {
        setMessage(`已撤销 ${body.revoked ?? 0} 个电视显示端。`)
        const next = await fetch('/api/tv/status', { cache: 'no-store' })
        if (next.ok) setStatus((await next.json()) as TvStatus)
      }
    } catch (error) {
      setMessage(`无法连接本机服务：${errorText(error)}`)
    } finally {
      setBusy(false)
    }
  }
  const pending = status?.pending ?? null
  const remaining = pending
    ? Math.max(0, Math.ceil((pending.expiresAt - now) / 1000))
    : 0
  const lanHost =
    location.hostname === 'localhost' || location.hostname === '127.0.0.1'
      ? '<电脑局域网 IPv4>'
      : location.hostname
  return (
    <section>
      <h2>Android TV 显示端授权（仅本机可见）</h2>
      {!supported ? (
        <p>当前运行的服务还不支持电视授权；请重启电脑上的 SportTV 服务后再打开本页。</p>
      ) : (
        <>
          <p>
            电视 APK 的服务器地址填 <b>https://{lanHost}:5443</b>
            ，并输入下方授权码。授权码独立于手机配对码，2 分钟内一次性使用，最多尝试 5
            次；手机仍用浏览器扫码配对。
          </p>
          <p>
            <button onClick={() => act('/api/tv/code')} disabled={busy}>
              {pending ? '重新生成授权码' : '生成电视授权码'}
            </button>{' '}
            <button
              onClick={() => act('/api/tv/revoke')}
              disabled={busy || (!status?.activeDisplays && !pending)}
            >
              撤销电视显示端
            </button>
          </p>
          {pending && (
            <p>
              <strong
                data-testid="tv-code"
                style={{ fontSize: '32px', letterSpacing: '4px' }}
              >
                {pending.code}
              </strong>{' '}
              剩余 {remaining} 秒 · 剩余尝试 {pending.attemptsLeft} 次
            </p>
          )}
          <p>当前已授权在线的电视显示端：{status?.activeDisplays ?? 0}</p>
          {message && <p aria-live="polite">{message}</p>}
          <p>
            <small>
              电视连接后请查看电视画面上的手机二维码；不要扫电脑上另一个本地显示页面的二维码。
              撤销会立刻断开所有通过电视授权接入的显示端。
            </small>
          </p>
        </>
      )}
    </section>
  )
}

export function Diagnostics() {
  const [rows, setRows] = useState<Row[]>([])
  const [scanning, setScanning] = useState(true)
  const [round, setRound] = useState(0)

  useEffect(() => {
    let cancelled = false
    setScanning(true)
    const run = async () => {
      const secure = window.isSecureContext
      const connection = (navigator as any).connection
      const path = location.pathname + location.search
      const wsUrl = location.origin.replace(/^http/, 'ws') + '/ws'

      const pagePromise = (async (): Promise<Row> => {
        const started = performance.now()
        try {
          const response = await fetch(path, { cache: 'no-store' })
          const body = await response.text()
          const elapsed = Math.round(performance.now() - started)
          return {
            label: '页面与脚本加载',
            status: response.ok && body.length > 0 ? 'ok' : 'fail',
            detail: `HTTP ${response.status} · ${elapsed} ms · ${body.length} 字节 · 前端脚本已运行`,
            scope: '显示端/手机共用',
          }
        } catch (error) {
          return {
            label: '页面与脚本加载',
            status: 'fail',
            detail: `请求 ${path} 失败：${errorText(error)}`,
            scope: '显示端/手机共用',
          }
        }
      })()

      const [page, ws, gl] = await Promise.all([
        pagePromise,
        probeWebSocket(wsUrl),
        Promise.resolve(probeWebGL2()),
      ])
      if (cancelled) return

      const list: Row[] = [
        {
          label: '安全上下文 / HTTPS',
          status: secure ? 'ok' : 'warn',
          detail: secure
            ? 'isSecureContext = true（HTTPS 或 localhost）'
            : 'isSecureContext = false：手机体感与传感器权限需要可信 HTTPS；仅用电脑 HDMI 时可忽略。',
          scope: '手机控制器必需；显示端可选',
        },
        page,
        {
          label: 'WebSocket /ws',
          status: ws.ok ? 'ok' : 'fail',
          detail: ws.detail,
          scope: '显示端与手机配对必需',
        },
        {
          label: 'WebGL 2',
          status: gl.ok ? 'ok' : 'fail',
          detail: gl.detail,
          scope: '显示端必需；手机控制器不需要',
        },
        staticRow(
          'ResizeObserver',
          supported(() => typeof ResizeObserver === 'function'),
          '球场画布在窗口/全屏尺寸变化时重新渲染，电视显示端需要。',
          '显示端必需',
        ),
        staticRow(
          'requestAnimationFrame',
          supported(() => typeof requestAnimationFrame === 'function'),
          '球路和球拍逐帧更新需要。',
          '显示端必需',
        ),
        staticRow(
          'HTMLDialogElement.showModal',
          supported(
            () =>
              typeof HTMLDialogElement === 'function' &&
              typeof HTMLDialogElement.prototype.showModal === 'function',
          ),
          '「连接手机」配对弹窗使用原生 dialog；缺失会影响手机配对入口。',
          '显示端（连接手机）必需',
        ),
        staticRow(
          'CanvasRenderingContext2D.roundRect',
          supported(
            () =>
              typeof CanvasRenderingContext2D.prototype.roundRect === 'function',
          ),
          '生成球场和球拍纹理时使用；缺失可能导致加载球场失败。',
          '显示端必需',
        ),
        staticRow(
          'PointerEvent',
          supported(() => typeof PointerEvent === 'function'),
          '鼠标/触屏试挥使用指针事件；电视遥控器激活按钮可不依赖它。',
          '可选（键鼠试挥）',
          'warn',
        ),
        staticRow(
          'AudioContext',
          supported(() => typeof AudioContext !== 'undefined'),
          '击球和落台音效使用；缺失时游戏静音仍可玩。',
          '可选（音效）',
          'warn',
        ),
        staticRow(
          'Fullscreen API',
          supported(
            () =>
              document.fullscreenEnabled === true &&
              typeof document.documentElement.requestFullscreen === 'function',
          ),
          '右上角全屏按钮使用；不可用时可用浏览器全屏或 HDMI，不影响基本游玩。',
          '可选（显示端）',
          'warn',
        ),
        staticRow(
          'localStorage',
          supported(() => {
            void window.localStorage.length
            return true
          }),
          '保存横移校准范围；不可用时只影响保存设置，不影响游戏启动。',
          '可选',
          'warn',
        ),
        staticRow(
          'crypto.randomUUID',
          supported(() => typeof crypto?.randomUUID === 'function'),
          '实验室/命中反馈消息去重使用；显示端主流程建议支持。',
          '可选（反馈/实验室）',
          'warn',
        ),
        staticRow(
          'DeviceMotionEvent（线性加速度）',
          supported(() => typeof window.DeviceMotionEvent !== 'undefined'),
          '手机控制器采集挥拍需要；电视显示端不需要运动传感器。',
          '仅手机控制器需要',
          'warn',
        ),
        staticRow(
          'DeviceOrientationEvent（姿态）',
          supported(() => typeof window.DeviceOrientationEvent !== 'undefined'),
          '手机控制器校准和瞄准需要；电视显示端不需要姿态传感器。',
          '仅手机控制器需要',
          'warn',
        ),
        staticRow(
          'navigator.vibrate',
          supported(() => typeof navigator.vibrate === 'function'),
          '手机命中振动可选；不支持时仍有视觉和声音反馈。',
          '仅手机控制器可选',
          'warn',
        ),
        {
          label: '屏幕与视口',
          status: 'ok',
          detail: `screen ${screen.width}×${screen.height} · viewport ${innerWidth}×${innerHeight} · DPR ${devicePixelRatio} · colorDepth ${screen.colorDepth}`,
          scope: '参考信息',
        },
      ]
      if (connection) {
        list.push({
          label: '网络估计（浏览器自报）',
          status: 'ok',
          detail: `${connection.effectiveType ?? '未知'} · downlink ${connection.downlink ?? '未知'} Mb/s · rtt ${connection.rtt ?? '未知'} ms`,
          scope: '参考信息，不等于动作到显示延迟',
        })
      }
      setRows(list)
      setScanning(false)
    }
    run().catch((error) => {
      if (!cancelled) {
        setRows((current) => [
          ...current,
          {
            label: '诊断脚本异常',
            status: 'fail',
            detail: errorText(error),
            scope: '诊断页',
          },
        ])
        setScanning(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [round])

  const failed = rows.filter((row) => row.status === 'fail').length
  return (
    <main className="diagnostics">
      <h1>SportTV 连接诊断</h1>
      <p>
        {location.origin} · {navigator.userAgent}
      </p>
      <p>
        电视显示端只需要页面脚本、WebGL 2 和 WebSocket；手机控制器只需要可信
        HTTPS、传感器接口和 WebSocket。手机不需要 WebGL 2，电视不需要运动传感器。
        本页在桌面 Chrome 上通过不代表电视浏览器已通过，请用电视/手机实际打开本页复核。
      </p>
      <p>
        注意：DeviceMotionEvent / DeviceOrientationEvent / navigator.vibrate
        只检测接口是否存在；桌面 Chrome 也可能显示“通过”，是否存在真实传感器数据必须在手机上启用后观察。
      </p>
      <table>
        <thead>
          <tr>
            <th>检测项</th>
            <th>结果</th>
            <th>说明</th>
            <th>适用范围</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.label + index}>
              <td>{row.label}</td>
              <td
                style={{
                  color: statusColor[row.status],
                  whiteSpace: 'nowrap',
                }}
              >
                <b>{statusText[row.status]}</b>
              </td>
              <td>{row.detail}</td>
              <td>{row.scope}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <TvControl />
      <p aria-live="polite">
        {scanning
          ? '正在检测当前浏览器能力…'
          : failed
            ? `有 ${failed} 项检测不通过，请按“适用范围”判断是否影响当前设备，并把上表内容反馈给开发。`
            : '显示端必需能力未发现失败项；手机传感器仍需在手机上单独确认。'}
      </p>
      <p>
        <button
          onClick={() => setRound((value) => value + 1)}
          disabled={scanning}
        >
          重新检测
        </button>{' '}
        <a href="/game">打开球场（电视/电脑显示端）</a> ·{' '}
        <a href="/controller">打开手机控制器</a> · <a href="/">返回电脑端</a>
      </p>
      <p>
        <small>
          提示：证书需要先由用户核对指纹并在设备上信任，不能通过忽略证书错误绕过。
          HDMI 路径由电脑 Chrome 渲染，电视不需要安装证书、打开浏览器或联网。
        </small>
      </p>
    </main>
  )
}
