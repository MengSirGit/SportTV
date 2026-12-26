import { Engine } from './engine'
import type { Settings } from './settings'
import { Replay, type Tape } from '../replay/tape'
type Trial = {
  side: number | null
  meters: number | null
  drift: number | null
  home: number | null
  holdMs: number | null
}
const empty = (): Trial => ({
  side: null,
  meters: null,
  drift: null,
  home: null,
  holdMs: null,
})
export function analyze(data: Tape, params: Settings) {
  let e = new Engine(params, data.hand),
    anchor: number | null = null,
    peak = 0,
    start = -1,
    invalid = 0,
    valid = false
  let row = empty()
  const trials: Trial[] = []
  const replay = new Replay(data)
  let paused = false
  replay.advance(
    Infinity,
    (s) => {
      if (paused) return
      valid =
        e.feed(s) &&
        !!e.base &&
        (e.base.linear || params.mode === 'B' || params.mode === 'arm')
      if (!valid) {
        if (e.base) invalid++
        if (anchor !== null) {
          row.drift = null
          anchor = null
        }
        return
      }
      peak = Math.max(peak, Math.abs(e.x))
      if (anchor !== null)
        row.drift = Math.max(row.drift ?? 0, Math.abs(e.x - anchor))
    },
    (m) => {
      if (m.name === 'calibrate' || m.name === 'resume') {
        e = new Engine(params, data.hand)
        anchor = null
        paused = false
        valid = false
      }
      if (m.name === 'pause') paused = true
      if (m.name === '开始回程') {
        if (anchor !== null) row.holdMs = m.tMs - start
        anchor = null
      }
      if (m.name === '开始左移' || m.name === '开始右移') {
        anchor = null
        if (row.side !== null || row.home !== null) {
          trials.push(row)
          row = empty()
        }
      }
      if (!valid) return
      if (m.name === '停住') {
        row.side = anchor = e.x
        row.meters = e.meters
        start = m.tMs
      }
      if (m.name === '已归位') {
        row.home = Math.abs(e.x)
        anchor = null
      }
    },
  )
  if (row.side !== null || row.home !== null) trials.push(row)
  return { ...row, peak, final: e.x, trials, invalid }
}
export function quality(t: Tape) {
  function sorted(key: keyof Tape['stats'][number]) {
    return t.stats
      .map((s) => s[key])
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b)
  }
  const percentile = (a: number[], p = 0.5) =>
    a[Math.ceil(a.length * p) - 1]?.toFixed(1) ?? '—'
  const rtt = sorted('rtt')
  return (
    '运动 / 姿态中位数 ' +
    percentile(sorted('motion')) +
    ' / ' +
    percentile(sorted('orientation')) +
    ' Hz · RTT 中位数 / P95 ' +
    percentile(rtt) +
    ' / ' +
    percentile(rtt, 0.95) +
    ' ms · 渲染中位数 ' +
    percentile(sorted('fps')) +
    ' FPS'
  )
}
