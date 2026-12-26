import { tape, mark } from './tape'
import { armDefaults, defaults } from '../motion/settings'
import type { Hand } from '../shared/protocol'
export const scenarios = [
  '右移 30 cm · 停 5 秒 · 归位',
  '左移 30 cm · 停 5 秒 · 归位',
  '静止',
  '转腕',
  '正反手挥拍',
  '丢帧',
  '横移接挥拍',
  '右移 · 去程偏差 +0.10 m/s²',
  '左右往返 10 轮',
  '手臂展开 · 右侧慢挥 / 左侧快挥',
] as const
export const armDemo = 9
export function simulated(kind = 0, hand: Hand = 'right') {
  const data = tape('模拟', scenarios[kind], hand, defaults)
  mark(data, 'calibrate')
  let t = 0
  function run(ms: number, x = 0, z = 0, rate = 0, gamma = 0) {
    for (let i = 0; i < ms; i += 10) {
      data.samples.push({
        v: 1,
        type: 'sample',
        tMs: t,
        orientationTMs: t,
        seq: data.samples.length,
        screenAngle: 0,
        accel: { x, y: 0, z },
        accelGravity: { x, y: 9.81, z },
        rotationRate: { alpha: 0, beta: 0, gamma: rate },
        orientation: { alpha: 0, beta: 90, gamma: gamma + (rate * i) / 1000 },
      })
      t += 10
    }
  }
  const move = (d: number) => {
    run(300, 2 * d)
    run(200)
    run(300, -2 * d)
    run(350)
  }
  function hit(d: number) {
    run(120, 4 * d, -5, 150 * d)
    run(120, -4 * d, 5, -150 * d, 18 * d)
    run(600)
  }
  run(1300)
  const d = kind === 1 ? -1 : 1
  switch (kind) {
    case armDemo:
      data.params = { ...armDefaults }
      for (const side of [1, -1]) {
        // For a portrait phone, negative gamma turns its forward axis right.
        run(600, 0, 0, -100 * side)
        run(500, 0, 0, 0, -60 * side)
        run(120, 0, side === 1 ? -12 : -35, 300 * side, -60 * side)
        run(120, 0, 5, -300 * side, -24 * side)
        run(600, 0, 0, 0, -60 * side)
        run(600, 0, 0, 100 * side, -60 * side)
        run(450)
      }
      break
    case 2:
      run(30000)
      break
    case 3:
      run(500, 0, 0, 60)
      run(500, 0, 0, 0, 30)
      run(1000, 0, 0, -60, 30)
      run(500, 0, 0, 60, -30)
      run(500)
      break
    case 4:
      hit(-1)
      hit(1)
      break
    case 5:
      run(130, 2)
      t += 700
      run(1200)
      break
    case 8:
      for (let i = 0; i < 10; i++)
        for (const sign of [1, -1]) {
          mark(data, sign === 1 ? '开始右移' : '开始左移', t)
          move(sign)
          mark(data, '停住', t)
          run(500)
          mark(data, '开始回程', t)
          move(-sign)
          mark(data, '已归位', t)
          run(300)
        }
      break
    default:
      mark(data, d > 0 ? '开始右移' : '开始左移', t)
      move(d)
      mark(data, '停住', t)
      run(5000)
      mark(data, '开始回程', t)
      if (kind === 6) hit(-1)
      move(-d)
      mark(data, '已归位', t)
      run(400)
  }
  if (kind === 7)
    for (const s of data.samples)
      if (s.tMs >= 1300 && s.tMs < 2100) s.accel!.x! += 0.1
  return data
}
