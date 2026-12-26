import { gripPreparationMs, type Lab } from './lab'
import { readyGrip, sideGrip } from '../shared/gripGuide'
import { GripDiagram } from '../shared/GripDiagram'
import { gripHint } from '../motion/engine'

export function Calibration({ lab }: { lab: Lab }) {
  if (!lab.calibrating) return null
  const setup = lab.gripMs > 0
  const hint = !lab.lost && lab.params.mode === 'arm' && gripHint(lab.sample)
  const retry =
    lab.retry &&
    (lab.onGripReady
      ? lab.notice.startsWith(lab.retry)
      : lab.engine.calibrationMs < 300)
      ? lab.retry
      : ''
  const duration = lab.engine.calibrationTargetMs
  const ms = setup
    ? lab.gripMs
    : Math.max(0, duration - lab.engine.calibrationMs)
  const remaining = (Math.ceil(ms / 100) / 10).toFixed(1)
  return (
    <div className="grip-guide" role="status" aria-label="横握校准">
      <div>{lab.hand === 'left' ? '左手' : '右手'} · 横握校准</div>
      <GripDiagram />
      <strong>
        {lab.lost ? '信号中断' : setup ? '横握手机' : '保持静止'}
        {!lab.lost && (
          <span>
            {setup && lab.onGripReady
              ? ' · 到位即开始'
              : ' ' + remaining + ' 秒'}
          </span>
        )}
      </strong>
      <progress
        aria-label={setup ? '握拍准备' : '静止校准'}
        max={setup ? gripPreparationMs : duration}
        value={setup ? gripPreparationMs - ms : lab.engine.calibrationMs}
      />
      <p>
        横握手机，{sideGrip}
        <br />
        {readyGrip}
      </p>
      <b>
        {lab.lost
          ? '请检查手机连接，恢复后重新计时'
          : lab.notice.startsWith('缺线性')
            ? lab.notice
            : retry
              ? retry + ' · 自动重试'
              : hint || '回中和击球保持同一握法'}
      </b>
    </div>
  )
}
