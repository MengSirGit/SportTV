import { useEffect, useState } from 'react'
import { Lab } from './lab'
import { Calibration } from './Calibration'
import { Pair } from '../shared/link'
import { Chart } from './Chart'
import { Recorder } from './Recorder'
import { Stage } from './Stage'
import { Controls, Compare } from './Controls'
import { ArmControl } from '../motion/arm'
import { armDemo } from '../replay/sim'
export function Desk() {
  const [l] = useState(() => new Lab()),
    [, tick] = useState(0),
    [open, set] = useState(true)
  useEffect(() => {
    const close = l.start(),
      id = setInterval(() => tick((n) => n + 1), 60)
    return () => {
      clearInterval(id)
      close()
    }
  }, [l])
  const now = performance.now(),
    [a, b] = l.rates.read(now),
    e = l.engine,
    arm = e.swing instanceof ArmControl ? e.swing : null
  const metrics = [
    ['横向加速度', e.a?.toFixed(2) ?? '—', 'm/s²'],
    ['估算速度', e.v.toFixed(2), 'm/s'],
    ['横向位置', (100 * e.x).toFixed(1), '%'],
    [
      '偏航 / 俯仰 / 滚转',
      [e.yaw, e.pitch, e.roll].map((n) => Math.round(n)).join(' / '),
      '°',
    ],
  ]
  return (
    <main>
      <header>
        <b className="brand">SportTV</b>
        <span className="subtitle">体感球拍实验室</span>
        <a href="/">海岛球场</a>
        <span className="tag">
          {l.source}
          {l.recording ? ' · 录制中' : ''}
        </span>
        <button
          disabled={!l.active || l.source !== '真机'}
          onClick={() => l.calibrate()}
        >
          重新校准
        </button>
        {l.source !== '真机' ? (
          <button
            className="primary"
            onClick={() => {
              l.live()
              set(true)
            }}
          >
            切回手机
          </button>
        ) : (
          <>
            {!l.paired && (
              <button onClick={() => l.simulate(arm ? armDemo : 0)}>
                {arm ? '演示左右挥拍' : '试跑 30 cm 模拟'}
              </button>
            )}
            <button
              className="primary"
              disabled={l.recording}
              title={l.paired ? '断开当前控制器并显示新二维码' : '显示配对信息'}
              onClick={() => {
                if (l.paired) {
                  l.conn?.send({ type: 'unpair' })
                  set(true)
                } else set(!open)
              }}
            >
              {l.paired ? '手机已连接 · 换机' : open ? '收起配对' : '连接手机'}
            </button>
          </>
        )}
      </header>
      <div className="stats">
        <span className={'dot ' + (l.paired ? '' : 'off')}>
          {l.paired ? '已配对' : '未连接'}
        </span>
        <span>
          运动 <b>{a} Hz</b>
        </span>
        <span>
          姿态 <b>{b} Hz</b>
        </span>
        <span>
          RTT <b>{l.rtt?.toFixed(1) ?? '—'} ms</b>
        </span>
        <span>
          渲染 <b>{l.fps} FPS</b>
        </span>
        <span>
          最近数据 <b>{l.last < 0 ? '—' : Math.round(now - l.last)} ms</b>
        </span>
        <a href="/diagnostics" target="_blank">
          连接诊断 ↗
        </a>
      </div>
      {l.error && (
        <p role="alert" onClick={() => (l.error = '')}>
          {l.error} ×
        </p>
      )}
      <Calibration lab={l} />
      <div className="workspace">
        <div className="stack">
          {open && !l.paired && l.source === '真机' && (
            <Pair invite={l.invite} />
          )}
          <Stage lab={l} />
          {!arm && (
            <section>
              <div className="metrics">
                {metrics.map(([name, value, unit]) => (
                  <div key={name}>
                    <small>{name}</small>
                    <strong>
                      {value} <small>{unit}</small>
                    </strong>
                  </div>
                ))}
              </div>
              <Chart points={l.history} />
            </section>
          )}
          <Recorder lab={l} />
          {!arm && <Compare lab={l} />}
        </div>
        <div className="stack">
          <section>
            <h3>
              挥拍检测{' '}
              <small>
                {(l.source === '真机' ? l.hand : l.data?.hand) === 'left'
                  ? '左手'
                  : '右手'}{' '}
                · {e.swing.phase}
              </small>
            </h3>
            {arm ? (
              <>
                <div className="verdict" aria-live="polite">
                  {arm.last === '—'
                    ? '等待挥拍'
                    : arm.last + ' · ' + arm.verdict}
                </div>
                <div className="sides">
                  <span>
                    正手 <b>{arm.counts[0]}</b>　反手 <b>{arm.counts[1]}</b>
                  </span>
                  <span>
                    慢挥 <b>{arm.speeds[0]}</b>　快挥 <b>{arm.speeds[1]}</b>
                  </span>
                </div>
                <small>按起拍侧判断正反手，校准后清零。</small>
                <div className="pose-angles" aria-label="相对校准姿态">
                  <span>偏航 {e.yaw.toFixed(1)}°</span>
                  <span>俯仰 {e.pitch.toFixed(1)}°</span>
                  <span>滚转 {e.roll.toFixed(1)}°</span>
                </div>
              </>
            ) : (
              <>
                <div className="row">
                  上次动作 <b>{e.swing.last}</b>　力度 <b>{e.swing.power}</b>
                </div>
                <progress max="100" value={e.swing.power} />
                <div className="row">
                  {['正手', '反手', '未判定'].map((name, i) => (
                    <span key={name}>
                      {name} <b>{e.swing.counts[i]}</b>
                    </span>
                  ))}
                </div>
                <p>反馈表示检测到挥拍。校准会清空计数。</p>
              </>
            )}
          </section>
          <Controls lab={l} />
        </div>
      </div>
    </main>
  )
}
