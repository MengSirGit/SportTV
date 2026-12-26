import type { Hand } from '../shared/protocol'
import {
  defaultRange,
  validLimit,
  type RangeGuide,
  type ReachRange,
} from '../motion/reach'

function key(hand: Hand) {
  return 'sporttv.reach.' + hand
}

export function readRange(hand: Hand): ReachRange {
  try {
    const r = JSON.parse(localStorage.getItem(key(hand)) ?? 'null')
    if (r && validLimit(r.left) && validLimit(r.right))
      return { left: r.left, right: r.right }
  } catch {
    // Browser storage may be disabled.
  }
  return defaultRange
}

export function saveRange(hand: Hand, r: ReachRange) {
  try {
    localStorage.setItem(key(hand), JSON.stringify(r))
    return true
  } catch {
    return false
  }
}

const prompts = [
  '中央横握，保持静止',
  '向右自然展开，停住 →',
  '← 向左自然展开，停住',
  '回到中央，保持静止',
  '横移校准完成',
]

export function RangePanel({
  guide,
  range,
  yaw,
  stored,
  close,
  reset,
}: {
  guide: RangeGuide
  range: ReachRange
  yaw: number
  stored: boolean
  close: () => void
  reset: () => void
}) {
  const done = guide.stage === 4
  const side = guide.stage === 1 || guide.stage === 2
  return (
    <section className="range-panel" aria-label="横移校准">
      <div>横移校准　{done ? '✓' : guide.stage + 1 + ' / 4'}</div>
      <h2 aria-live="polite">{prompts[guide.stage]}</h2>
      {!done && (
        <progress value={guide.progress} max="1" aria-label="稳定时间" />
      )}
      <p>
        {done
          ? stored
            ? '已保存到此浏览器'
            : '已应用，本次有效'
          : side
            ? '保持横握，舒适地展开至少 18°，无需挥拍'
            : '长边水平，屏幕朝侧面，手腕放松'}
      </p>
      <div className="angles">
        <span>左 {guide.left || range.left}°</span>
        {!done && <strong>{Math.round(yaw)}°</strong>}
        <span>右 {guide.right || range.right}°</span>
      </div>
      <div className="game-actions">
        <button onClick={reset}>恢复默认</button>
        <button className={done ? 'connect' : ''} onClick={close}>
          {done ? '完成' : '取消'}
        </button>
      </div>
    </section>
  )
}
