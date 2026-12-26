import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import {
  FrameMonitor,
  getConnection,
  subscribeConnection,
  type FrameSnapshot,
} from './perf'

const emptyFrame: FrameSnapshot = {
  fps: 0,
  longFrames: 0,
  longFramesRecent: 0,
  worstFrameMs: 0,
  lastFrameMs: 0,
}

// Independent, dismissible TV performance overlay. It is mounted only when
// the TV shell or a developer opens the game with ?tvdiag=1, so the normal
// PC/phone game keeps its existing rendering path and layout.
export function TvPerf() {
  const [open, setOpen] = useState(true)
  const [frame, setFrame] = useState<FrameSnapshot>(emptyFrame)
  const connection = useSyncExternalStore(
    subscribeConnection,
    getConnection,
    () => null,
  )
  const frameRef = useRef(frame)
  const connectionRef = useRef(connection)
  frameRef.current = frame
  connectionRef.current = connection

  useEffect(() => {
    const monitor = new FrameMonitor()
    let id = 0
    let lastPush = 0
    const tick = (now: number) => {
      const snapshot = monitor.sample(now)
      if (now - lastPush >= 500) {
        lastPush = now
        setFrame(snapshot)
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)

    const history: unknown[] = []
    ;(window as any).__sporttvPerfHistory = history
    const recorder = window.setInterval(() => {
      history.push({
        t: Date.now(),
        ...frameRef.current,
        connection: connectionRef.current,
      })
      if (history.length > 600) history.shift()
    }, 1000)
    const toggle = () => setOpen((value) => !value)
    ;(window as any).__sporttvPerfToggle = toggle
    return () => {
      cancelAnimationFrame(id)
      window.clearInterval(recorder)
      if ((window as any).__sporttvPerfToggle === toggle)
        delete (window as any).__sporttvPerfToggle
      if ((window as any).__sporttvPerfHistory === history)
        delete (window as any).__sporttvPerfHistory
    }
  }, [])

  const rtt = connection?.rttMs
  const rows: [string, string][] = [
    [
      '渲染 FPS',
      `${frame.fps}（最新帧 ${frame.lastFrameMs.toFixed(1)} ms）`,
    ],
    [
      '长帧 > 25 ms',
      `${frame.longFrames} 次（最近 1 秒 ${frame.longFramesRecent}，最差 ${frame.worstFrameMs.toFixed(1)} ms）`,
    ],
    [
      '屏幕 / 视口',
      `${screen.width}×${screen.height} @ DPR ${devicePixelRatio} · 视口 ${innerWidth}×${innerHeight}`,
    ],
    [
      '手机采样率',
      connection
        ? connection.paired
          ? `${connection.motionHz} Hz 运动 / ${connection.orientationHz} Hz 姿态`
          : `未配对（${connection.motionHz} Hz 运动 / ${connection.orientationHz} Hz 姿态）`
        : '等待手机连接',
    ],
    ['姿态过旧次数', `${connection?.stalePoses ?? 0} 次`],
    [
      '网络 RTT',
      rtt === null || rtt === undefined ? '—' : `${Math.round(rtt)} ms`,
    ],
    [
      '断流 / 重连',
      `${connection?.disconnects ?? 0} / ${connection?.reconnects ?? 0}${connection?.lost ? ' · 当前断流' : ''}`,
    ],
    [
      '连接状态',
      connection
        ? `${connection.source} · ${connection.paired ? '已配对' : '未配对'} · ${connection.active ? '已启用' : '未启用'} · 主循环 ${connection.loopFps} fps`
        : '等待手机连接',
    ],
  ]

  const box: CSSProperties = {
    position: 'fixed',
    right: 16,
    bottom: 16,
    zIndex: 9999,
    width: 560,
    maxWidth: '92vw',
    padding: '12px 16px',
    borderRadius: 10,
    border: '1px solid #1fd1b2',
    background: 'rgba(8, 22, 30, 0.93)',
    color: '#f3f8fb',
    fontFamily: 'ui-monospace, Consolas, monospace',
    fontSize: 17,
    lineHeight: 1.35,
    textAlign: 'left',
    boxShadow: '0 6px 24px rgba(0,0,0,.45)',
  }
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          ...box,
          width: 'auto',
          cursor: 'pointer',
          color: '#1fd1b2',
          fontWeight: 700,
        }}
      >
        显示性能诊断
      </button>
    )
  return (
    <section aria-label="TV 性能诊断" style={box} data-testid="tv-perf">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 6,
        }}
      >
        <strong style={{ color: '#1fd1b2', fontSize: 19 }}>TV 性能诊断</strong>
        <button
          type="button"
          onClick={() => setOpen(false)}
          style={{
            fontSize: 16,
            padding: '4px 10px',
            cursor: 'pointer',
          }}
        >
          关闭诊断
        </button>
      </div>
      {rows.map(([label, value]) => (
        <div key={label} data-perf-row={label}>
          <span style={{ color: '#9fb3c8' }}>{label}：</span>
          {value}
        </div>
      ))}
      <div style={{ marginTop: 8, color: '#ffd166', fontSize: 14 }}>
        RTT 不等于动作到显示的总延迟，后者需慢动作录像另测。持续低帧率可在
        APK 设置页勾选“限制渲染分辨率（最多 1280 像素宽）”；默认画质不变。
      </div>
    </section>
  )
}
