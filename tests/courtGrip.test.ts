import { expect, test, vi } from 'vitest'
import { Lab } from '../display/lab'
import { TrainingMotion } from '../game/trainingMotion'
import { Drill } from '../game/drill'
import type { Sample } from '../shared/protocol'

function frame(i: number, x = 0, spin = 0): Sample {
  return {
    type: 'sample',
    v: 1,
    seq: i,
    tMs: i * 10,
    orientationTMs: i * 10,
    orientation: { alpha: 0, beta: 0, gamma: -90 },
    screenAngle: 0,
    accel: { x, y: 0, z: 0 },
    accelGravity: null,
    rotationRate: { alpha: 0, beta: spin, gamma: 0 },
  }
}
function court() {
  const l = new Lab(),
    m = new TrainingMotion()
  const share = vi.fn((grip: Parameters<TrainingMotion['useGrip']>[0]) =>
    m.useGrip(grip),
  )
  l.onGripReady = share
  l.onMotionReset = (hand) => m.reset(hand)
  l.onMotionSample = (s, now) => m.feed(s, now)
  l.receive({ type: 'paired' })
  l.receive({ type: 'resume', hand: 'left', tMs: 0 })
  return { l, m, share }
}
test('ready grip shares one 600 ms window despite tremor and a brief spike', () => {
  const { l, m, share } = court()
  expect(m.enabled).toBe(true)
  for (let i = 0; i < 80; i++)
    l.receive(
      frame(i, i === 40 ? 1.05 : i % 2 ? 0.31 : -0.31, i % 10 === 0 ? 18 : 4),
    )
  expect(l.calibrating).toBe(true)
  expect(l.engine.calibrationMs).toBe(590)
  expect(m.engine.calibrated).toBe(false)
  l.receive(frame(80, -0.31, 18))
  expect(l.calibrating).toBe(false)
  expect(m.engine.calibrated).toBe(true)
  expect(m.engine.hand).toBe('left')
  expect(m.engine.calibrationSnapshot()?.noiseMs2).toBe(l.engine.base?.noise)
  expect(l.engine.base!.noise).toBeGreaterThan(0.18)
  l.receive(frame(81))
  expect(l.engine.a).not.toBeNull()
  expect(share).toHaveBeenCalledTimes(1)
  const g = new Drill(0, true)
  m.attach(g)
  expect(g.autoPlacement).toBe(true)
  m.switchTo(false)
  l.calibrate()
  expect(m.engine.calibrated).toBe(false)
  for (let i = 82; i <= 143; i++) l.receive(frame(i))
  expect(share).toHaveBeenCalledTimes(2)
  expect(m.engine.calibrated).toBe(true)
  expect(m.enabled).toBe(false)
})
test('button pose is excluded, gaps and turns reset, noisy intervals slide out', () => {
  const { l, m } = court()
  for (let i = 0; i <= 100; i++)
    l.receive({ ...frame(i), orientation: { alpha: 0, beta: 0, gamma: 0 } })
  expect(l.engine.calibrationMs).toBe(0)
  for (let i = 101; i <= 143; i++) l.receive(frame(i))
  expect(l.engine.calibrationMs).toBe(420)
  l.receive(frame(160))
  expect(l.engine.calibrationMs).toBe(0)
  for (let i = 161; i <= 196; i++) l.receive(frame(i))
  l.receive(frame(197, 0, 80))
  expect(l.engine.calibrationMs).toBe(0)
  for (let i = 198; i <= 258; i++) l.receive(frame(i, i < 208 ? 0.8 : 0))
  expect(m.engine.calibrated).toBe(false)
  expect(l.engine.calibrationMs).toBe(500)
  for (let i = 259; i <= 268; i++) l.receive(frame(i))
  expect(m.engine.calibrated).toBe(true)
})
test.each(['spin', 'force', 'vibration', 'stale', 'missing linear', 'drift'])(
  'no false ready during %s',
  (kind) => {
    const { l, m } = court()
    for (let i = 0; i <= 300; i++) {
      const s = frame(i)
      if (kind === 'spin') s.rotationRate!.beta = 18
      if (kind === 'force') s.accel!.x = 0.95
      if (kind === 'vibration') s.accel!.x = i % 2 ? 0.6 : -0.6
      if (kind === 'stale') s.orientationTMs = null
      if (kind === 'missing linear') s.accel = null
      if (kind === 'drift') s.orientation!.alpha = i * 0.06
      l.receive(s)
    }
    expect(l.engine.base).toBeNull()
    expect(m.engine.calibrated).toBe(false)
  },
)
test('gyro fallback is temporary and does not replace the default preference', () => {
  const { l, m } = court()
  for (let i = 0; i <= 95; i++) l.receive({ ...frame(i), rotationRate: null })
  expect(l.engine.base?.linear).toBe(true)
  expect(m.enabled).toBe(false)
  expect(m.missingGyro).toBe(true)
  l.receive({ type: 'calibrate', tMs: 960 })
  for (let i = 96; i <= 177; i++) l.receive(frame(i, 0.1, 2))
  expect(m.enabled).toBe(true)
  expect(m.engine.telemetry.rateDegS).toBeCloseTo(0)
  expect(m.engine.telemetry.accel!.y).toBeCloseTo(0)
})
