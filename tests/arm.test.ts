import { expect, test } from 'vitest'
import { ArmControl } from '../motion/arm'
import { armDefaults, defaults, type Settings } from '../motion/settings'
import { Engine } from '../motion/engine'
import { Lab } from '../display/lab'
import { simulated, armDemo } from '../replay/sim'
import { decode } from '../replay/tape'
import { Vector3 } from 'three'

function startStroke(settings: Settings = armDefaults) {
  const arm = new ArmControl(settings, 'right')
  const state = { arm, x: 0, t: 0, hitAt: -1 }
  for (let t = 0; t <= 60; t += 10) {
    state.t = t
    state.x = arm.step(
      t,
      60,
      new Vector3(0, 0, t >= 10 && t <= 50 ? -30 : 0),
      0,
      state.x,
    )
    if (arm.hit) state.hitAt = t
  }
  return state
}

function tick(
  state: ReturnType<typeof startStroke>,
  angle: number,
  t: number,
  a = 0,
  spin = 0,
) {
  state.t = t
  state.x = state.arm.step(t, angle, new Vector3(0, 0, a), spin, state.x)
  return state.x
}

const expectedReach = (angle: number) => (angle - 2.6) / 47.4

test('the game can read raw peaks above the legacy lab meter limit', () => {
  const state = startStroke()
  expect(state.arm.peakMps2).toBe(30)
  tick(state, 0, 70, -60, 300)
  expect(state.arm.power).toBe(100)
  expect(state.arm.peakMps2).toBe(60)
  tick(state, 0, 90, -85, 300)
  expect(state.arm.peakMps2).toBe(85)
  tick(state, 0, 110, -25, 300)
  expect(state.arm.peakMps2).toBe(85)
})

test('reach grows on either side and holds without drift or a stroke', () => {
  for (const side of [-1, 1]) {
    const e = new Engine({ ...armDefaults, smooth: 0 }, 'right')
    for (const s of simulated(2).samples) {
      const angle =
        s.tMs < 1300 ? 0 : s.tMs < 1800 ? 25 : s.tMs < 30000 ? 60 : 0
      s.orientation!.gamma = -angle * side
      e.feed(s)
      expect(e.x).toBeCloseTo(
        side * Math.min(1, Math.max(0, angle - 2.6) / 47.4),
        5,
      )
      expect(e.swing.hit).toBe(false)
    }
  }
})

test('pitch does not steer, and heading wrap does not reverse the side', () => {
  const e = new Engine({ ...armDefaults, smooth: 0 }, 'right')
  for (const s of simulated(2).samples.slice(0, 150)) {
    if (s.seq >= 120) s.orientation!.beta = 65
    e.feed(s)
    expect(e.x).toBeCloseTo(0)
  }
  const a = new ArmControl(armDefaults, 'right')
  let x = 0
  for (const [i, angle] of [90, 160, 179, -175, -160, 176, 100].entries()) {
    x = a.step(100 + i * 16, angle, new Vector3(), 0, x)
    expect(x).toBe(1)
  }
})

test('arm demo uses the pre-stroke side, two speeds and mirrored handedness', () => {
  for (const hand of ['right', 'left'] as const) {
    const data = decode(JSON.stringify(simulated(armDemo, hand)))
    const e = new Engine(data.params, hand)
    const hits: string[] = []
    for (const s of data.samples) {
      e.feed(s)
      const arm = e.swing as ArmControl
      if (arm.hit) hits.push(arm.last + arm.speed)
      if (arm.hit) expect(e.x).toBeCloseTo(arm.origin)
    }
    expect(hits).toEqual(
      hand === 'right' ? ['正手慢挥', '反手快挥'] : ['反手慢挥', '正手快挥'],
    )
    expect(e.x).toBeCloseTo(0)
  }
})

test('one event per continuous stroke, fast peak upgrade, rearm after recovery', () => {
  const a = new ArmControl(armDefaults, 'right')
  let hits = 0,
    x = 0
  for (let t = 0; t < 3400; t += 10) {
    const active = (t >= 300 && t < 1700) || t >= 3000
    x = a.step(
      t,
      t < 2000 ? -45 : 45,
      new Vector3(0, 0, active ? (t > 390 && t < 650 ? -32 : -10) : 0),
      0,
      x,
    )
    if (a.hit) hits++
  }
  expect(hits).toBe(2)
  expect(a.speeds).toEqual([1, 1])
  expect(a.counts).toEqual([1, 1, 0])
})

test('short rest allows a slow shot after a fast shot; gaps cancel candidates', () => {
  const a = new ArmControl(armDefaults, 'right')
  let x = 0
  for (let t = 0; t < 1400; t += 10) {
    if (t === 230) a.interrupt()
    const z =
      t >= 200 && t < 250
        ? -12
        : t >= 300 && t < 400
          ? -40
          : t >= 1100 && t < 1200
            ? -10
            : 0
    x = a.step(t, t < 700 ? 45 : -45, new Vector3(0, 0, z), 0, x)
    if (t < 300) expect(a.hit).toBe(false)
  }
  expect(a.speeds).toEqual([1, 1])
  expect(a.counts).toEqual([1, 1, 0])
  expect(a.last).toBe('反手')
})

test('post-stroke recovery stays live, then recenters only after the hand stops', () => {
  const s = startStroke()
  expect(s.hitAt).toBe(50)
  expect(s.x).toBeCloseTo(1)
  // Staying extended is still an intentional aim, not a reason to recenter.
  for (let t = 70; t <= 400; t += 10) tick(s, 60, t)
  expect(s.x).toBeCloseTo(1)
  expect(s.arm.phase).not.toBe('辅助回中')

  // Inward movement is shown immediately; there is no contact-frame hold.
  const inwardAt = 410
  tick(s, 40, inwardAt)
  expect(s.x).toBeCloseTo(expectedReach(40))
  expect(s.arm.phase).not.toBe('辅助回中')
  let sawAssist = false
  for (let t = 420; t <= 1000; t += 10) {
    tick(s, 40, t)
    if (s.arm.phase === '辅助回中') sawAssist = true
  }
  expect(sawAssist).toBe(true)
  expect(s.x).toBeCloseTo(0)
  expect(s.arm.reach.angle).toBeCloseTo(0)

  // The resting pose is now neutral: reaching back out is measured from it,
  // rather than jumping back to the pre-stroke calibration.
  tick(s, 60, 1010)
  expect(s.x).toBeCloseTo(expectedReach(20))
  expect(s.arm.phase).not.toBe('辅助回中')
})

test('auto-recenter can be disabled and active reach cancels it immediately', () => {
  const off = startStroke({ ...armDefaults, assist: false })
  tick(off, 40, 410)
  for (let t = 420; t <= 1000; t += 10) tick(off, 40, t)
  expect(off.x).toBeCloseTo(expectedReach(40))
  expect(off.arm.phase).not.toBe('辅助回中')

  const on = startStroke()
  tick(on, 40, 410)
  let t = 420
  for (; t <= 700; t += 10) {
    tick(on, 40, t)
    if (on.arm.phase === '辅助回中') break
  }
  expect(on.arm.phase).toBe('辅助回中')
  // Expanding again while the glide is still running takes over at once.
  tick(on, 65, t + 10)
  expect(on.arm.phase).toBe('展开')
  expect(on.x).toBeCloseTo(expectedReach(25))
})

test('a retracted, live position is used for the next stroke and its side', () => {
  const s = startStroke({ ...armDefaults, assist: false })
  tick(s, -40, 70)
  expect(s.x).toBeCloseTo(-expectedReach(40))
  let t = 80
  for (; t < 700; t += 10) tick(s, -40, t)
  for (; t <= 740; t += 10) tick(s, -40, t, -30)
  expect(s.arm.last).toBe('反手')
  expect(s.arm.origin).toBeCloseTo(s.x)
  expect(s.x).toBeCloseTo(-expectedReach(40))
})

test('default lab records arm settings, old tapes remain readable', () => {
  const l = new Lab()
  l.receive({ type: 'resume', hand: 'right', device: 'test' })
  l.record()
  for (const s of simulated(armDemo).samples) l.receive(s)
  l.stop()
  const data = decode(JSON.stringify(l.data))
  expect(data.params).toEqual(armDefaults)
  expect(data.events.filter((e) => e.name === 'haptic')).toHaveLength(2)
  expect(decode(JSON.stringify(simulated())).params).toEqual(defaults)
  expect(() =>
    decode(JSON.stringify({ ...data, params: { ...data.params, fast: 0 } })),
  ).toThrow()
})
