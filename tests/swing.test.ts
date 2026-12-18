import { test, expect } from 'vitest'
import { Engine } from '../motion/engine'
import { defaults } from '../motion/settings'
import { simulated } from '../replay/sim'
import type { Hand, Sample } from '../shared/protocol'
function processFrames(
  kind: number,
  hand: Hand = 'right',
  modify?: (s: Sample) => void,
) {
  const e = new Engine(defaults, hand),
    hits: number[] = []
  let drift = 0
  for (const s of simulated(kind).samples) {
    modify?.(s)
    e.feed(s)
    if (e.swing.hit) hits.push(s.tMs)
    if (['挥拍', '随挥', '恢复'].includes(e.swing.phase))
      drift = Math.max(drift, Math.abs(e.x - e.swing.origin))
  }
  return { e, hits, drift }
}
test('two strokes, one feedback each, relative power and handedness', () => {
  const r = processFrames(4),
    l = processFrames(4, 'left')
  expect(r.hits).toHaveLength(2)
  expect(r.e.swing.counts).toEqual([1, 1, 0])
  expect(r.e.swing.last).toBe('反手')
  expect(l.e.swing.last).toBe('正手')
  expect(r.e.swing.power).toBeGreaterThan(0)
  expect(r.e.swing.power).toBeLessThanOrEqual(100)
  expect(r.drift).toBe(0)
})
test('stationary, wrist and lateral signals do not trigger', () => {
  for (const i of [0, 1, 2, 3]) expect(processFrames(i).hits).toHaveLength(0)
})
test('insufficient evidence and sustained stroke do not repeat', () => {
  const r = processFrames(4, 'right', (s) => {
    if (s.tMs >= 1300) {
      s.accel!.x = 0
      s.accel!.z = -6
      s.rotationRate!.gamma = 110
    }
  })
  expect(r.hits).toHaveLength(1)
  expect(r.e.swing.counts).toEqual([0, 0, 1])
})
test('lateral then stroke preserves position', () => {
  const r = processFrames(6)
  expect(r.hits).toHaveLength(1)
  expect(r.drift).toBe(0)
  expect(r.e.swing.origin).toBeCloseTo(0.6)
  expect(r.e.x).toBeCloseTo(0)
})
