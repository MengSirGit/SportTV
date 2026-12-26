import { zoneAt } from './aim'
import { perfectCenter, defaults, type TrainingMotion } from './trainingMotion'
import { timingGrade } from './timing'
import './motionPanel.css'

const specs = [
  ['sensitivity', '时机对方向的影响', 0.4, 1.6, 0.05],
  ['gain', '力度倍率', 0.5, 1.5, 0.05],
  ['trim', '时机补偿', -150, 150, 5],
] as const
function timing(ms: number) {
  const diff = Math.round(ms - perfectCenter)
  return [
    timingGrade(ms) ?? '窗外',
    diff === 0 ? '正点' : (diff < 0 ? '早 ' : '晚 ') + Math.abs(diff) + ' ms',
  ].join(' · ')
}
function signed(n: number) {
  return (n > 0 ? '+' : '') + n
}
export function MotionPanel({
  motion: m,
  phone,
  ball,
  close,
  update,
}: {
  motion: TrainingMotion
  phone: boolean
  ball: number
  close: () => void
  update: () => void
}) {
  const a = m.alpha,
    b = m.legacy
  const shot = (r: TrainingMotion['legacy']) =>
    r ? (
      <>
        <strong>
          #{r.ball} {r.label} · {Math.round(r.power * 100)}%
        </strong>
        <span>{timing(r.ms)}</span>
        <span>
          {r.direction} · {zoneAt(r.aim.x, -r.aim.depth)?.label ?? '出界'}
        </span>
        <span>
          {r.aim.x.toFixed(2)} / {r.aim.depth.toFixed(2)} m
        </span>
      </>
    ) : (
      <span>等待挥拍</span>
    )
  return (
    <aside className="motion-panel" aria-label="训练体感调试">
      <header>
        <strong>体感调试</strong>
        <small>接球训练 · 第 {ball} 球</small>
        <button aria-label="收起体感调试" onClick={close}>
          ×
        </button>
      </header>
      {!phone ? (
        <p>
          当前使用鼠标或遥控器。退出训练并连接手机后，重新进入「接球训练」即可对照两套引擎。
        </p>
      ) : (
        <>
          <div className="motion-choice" role="group" aria-label="控制引擎">
            {[false, true].map((v) => (
              <button
                key={String(v)}
                aria-pressed={m.enabled === v}
                disabled={v && !m.engine.calibrated}
                onClick={() => {
                  m.switchTo(v)
                  update()
                }}
              >
                {v ? '新引擎 · 2.1' : '原引擎'}
              </button>
            ))}
          </div>
          <div className="motion-state">
            {m.missingGyro
              ? '缺角速度 · 暂用原引擎，恢复后请回中'
              : m.engine.calibrated
                ? m.synced
                  ? '时钟已同步'
                  : '按到帧时间估算'
                : '新引擎 · ' + m.engine.status}
          </div>
          <div className="motion-readings">
            <div>
              <small>原引擎 · 触发</small>
              {shot(b)}
            </div>
            <div>
              <small>新引擎 · 自动落点</small>
              {shot(a)}
            </div>
          </div>
          <div className="motion-vector">
            <span>
              原始力度 <b>{a ? Math.round(a.rawPower * 100) + '%' : '—'}</b>
            </span>
            <span>
              确认 <b>{a ? a.delay + ' ms' : '—'}</b>
            </span>
          </div>
          <div className="motion-note">
            {m.note || '仅所选引擎击球，按球号对照'}
          </div>
        </>
      )}
      <div className="motion-adjust">
        <strong>新引擎参数</strong>
        <button
          onClick={() => {
            m.tuning = { ...defaults }
            update()
          }}
        >
          恢复默认
        </button>
      </div>
      {specs.map(([key, label, min, max, step]) => (
        <label key={key}>
          {label}
          <span className="value">
            {key === 'trim'
              ? signed(m.tuning[key]) + ' ms'
              : m.tuning[key].toFixed(2) + '×'}
          </span>
          <input
            aria-label={label}
            type="range"
            min={min}
            max={max}
            step={step}
            value={m.tuning[key]}
            onChange={(e) => {
              m.tuning[key] = Number(e.target.value)
              update()
            }}
          />
        </label>
      ))}
      <footer>
        时机控制线路，攻搓决定深浅，力度控制球速。补偿为负时提前，为正时延后。
      </footer>
    </aside>
  )
}
