import { test, expect } from 'vitest'
import { Engine, integrate } from '../motion/engine'
import { analyze } from '../motion/compare'
import { defaults } from '../motion/settings'
import { simulated } from '../replay/sim'
test('exact constant acceleration segments and unequal sampling', () => {
  let p = { v: 0, x: 0 }
  for (const [seconds, a] of [
    [0.3, 2],
    [0.2, 0],
    [0.3, -2],
  ])
    for (const dt of [0.013, 0.047, seconds - 0.06])
      p = integrate(p.x, p.v, a, a, dt)
  expect(p.x).toBeCloseTo(0.3, 10)
  expect(p.v).toBeCloseTo(0, 10)
})
test('full pipeline, fixed orientation, mirror, 5 second hold and return', () => {
  for (const kind of [0, 1]) {
    const t = simulated(kind)
    for (const mode of ['A', 'B', 'C'] as const) {
      const result = analyze(t, { ...defaults, mode })
      expect(result.holdMs).toBe(5000)
      expect(result.side).toBeCloseTo(
        (kind ? -1 : 1) * { A: 0.6, B: 0, C: 0.5 }[mode],
        2,
      )
      expect(result.drift).toBeLessThan(0.001)
      expect(result.home).toBeLessThan(0.001)
      expect(analyze(t, { ...defaults, mode })).toEqual(result)
    }
  }
})
test('bias, jitter, out-of-order, missing and stale data freeze', () => {
  const e = new Engine(defaults, 'right'),
    data = simulated()
  for (const s of data.samples) {
    s.accel!.x! += 0.18
    if (s.seq % 2) s.tMs += 3
    if (s.seq === 159) {
      expect(e.feed({ ...s, seq: 12 })).toBe(false)
    }
    e.feed(s)
  }
  expect(e.base?.bias[0]).toBeCloseTo(0.18)
  expect(Math.abs(e.x)).toBeLessThan(0.02)
  const last = data.samples.at(-1)!,
    frozen = e.x
  expect(e.feed({ ...last, tMs: 10000, seq: 2000 })).toBe(false)
  expect(
    e.feed({
      ...last,
      tMs: 10010,
      seq: 2001,
      accel: null,
      orientationTMs: 10010,
    }),
  ).toBe(false)
  expect(e.feed({ ...last, tMs: 10020, seq: 2002, orientationTMs: 9000 })).toBe(
    false,
  )
  expect(e.x).toBe(frozen)
})
test('wrap, no gravity substitution, B still available', () => {
  const e = new Engine({ ...defaults, mode: 'B' }, 'right')
  for (const s of simulated().samples) {
    s.accel = null
    s.orientation!.alpha = s.tMs > 1250 ? 1 : 359
    e.feed(s)
  }
  expect(e.base?.linear).toBe(false)
  expect(Math.abs(e.yaw)).toBeCloseTo(2)
  expect(e.x).toBeCloseTo(0)
})
test('rotation follows in B only and missing frames do not integrate', () => {
  expect(
    analyze(simulated(3), { ...defaults, mode: 'B' }).peak,
  ).toBeGreaterThan(0.8)
  for (const mode of ['A', 'C'] as const)
    expect(analyze(simulated(3), { ...defaults, mode }).peak).toBe(0)
  expect(analyze(simulated(5), defaults).peak).toBeLessThan(0.05)
})
test('T1 static, T2 slow mirror and T4 ten cycles without reset', () => {
  expect(analyze(simulated(2), defaults).peak).toBe(0)
  for (const mode of ['A', 'C'] as const) {
    const result = analyze(simulated(8), { ...defaults, mode })
    expect(result.trials).toHaveLength(20)
    expect(result.trials.every((t) => t.home !== null && t.home < 0.001)).toBe(
      true,
    )
    for (const kind of [0, 1]) {
      const slow = simulated(kind)
      for (const s of slow.samples) {
        s.orientationTMs = s.tMs *= 2
        s.accel!.x! /= 4
      }
      expect(analyze(slow, { ...defaults, mode }).side).toBeCloseTo(
        (kind ? -1 : 1) * (mode === 'A' ? 0.6 : 0.5),
        2,
      )
    }
  }
})
