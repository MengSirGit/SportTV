import { expect, test } from 'vitest'
import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import { Engine, gripHint } from '../motion/engine'
import { ArmControl } from '../motion/arm'
import { armDefaults } from '../motion/settings'
import { Aim, zones } from '../game/aim'
import { Drill } from '../game/drill'
import { table } from '../game/court'
import { Lab } from '../display/lab'
import type { Hand, Sample } from '../shared/protocol'

// World +X is right, +Y towards the monitor, +Z up. In the baseline
// portrait pose the lit screen (+Z of the phone) faces the player (-Y).
const x = new Vector3(1, 0, 0),
  z = new Vector3(0, 0, 1)
const rotation = (axis: Vector3, d: number) =>
  new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(d))
const grip = (face: number, yaw = 0) =>
  rotation(z, face - yaw).multiply(rotation(x, 90))
function sample(seq: number, q: Quaternion, peak = 0): Sample {
  const o = new Euler().setFromQuaternion(q, 'ZXY')
  const a = new Vector3(0, peak, 0).applyQuaternion(q.clone().invert())
  const w = z
    .clone()
    .multiplyScalar(peak ? -300 : 0)
    .applyQuaternion(q.clone().invert())
  return {
    v: 1,
    type: 'sample',
    seq,
    tMs: seq * 10,
    orientationTMs: seq * 10,
    screenAngle: 0,
    orientation: {
      alpha: (MathUtils.radToDeg(o.z) + 360) % 360,
      beta: MathUtils.radToDeg(o.x),
      gamma: MathUtils.radToDeg(o.y),
    },
    accel: { x: a.x, y: a.y, z: a.z },
    accelGravity: null,
    rotationRate: { alpha: w.z, beta: w.x, gamma: w.y },
  }
}
function setup(hand: Hand, face: number, roll = 0) {
  const e = new Engine({ ...armDefaults }, hand)
  let i = 0
  const hold = (q: Quaternion, n = 20, peak = 0) => {
    // Roll the device inside the same physical grip, after world movement.
    const phone = q.clone().multiply(rotation(z, roll))
    for (let j = 0; j < n; j++) e.feed(sample(i++, phone, peak))
  }
  hold(grip(face), 100)
  expect(e.base).toBeNull()
  expect(e.calibrationMs).toBe(990)
  hold(grip(face))
  expect(e.base?.linear).toBe(true)
  expect(e.x).toBeCloseTo(0)
  expect(e.yaw).toBeCloseTo(0)
  expect(e.pitch).toBeCloseTo(0)
  expect(e.roll).toBeCloseTo(0)
  return { e, hold, arm: e.swing as ArmControl }
}

test('turning the phone sideways only after calibration saturates reach', () => {
  for (const side of [-90, 90]) {
    const { e, hold } = setup('right', 0)
    hold(grip(side))
    expect(e.yaw).toBeCloseTo(-side)
    expect(e.x).toBe(-Math.sign(side))
  }
})

for (const hand of ['left', 'right'] as const)
  for (const face of [-90, 90])
    for (const roll of [0, -90, 90]) {
      const name =
        hand +
        ' hand, screen ' +
        (face < 0 ? 'left' : 'right') +
        ', roll ' +
        roll +
        '°'
      test(
        name + ' centers, moves continuously and selects all six zones',
        () => {
          const { e, hold } = setup(hand, face, roll)
          const aim = new Aim()
          aim.pose(0, e.yaw, e.pitch, false)
          expect(aim.centered).toBe(true)
          let t = 0
          for (const direction of [-1, 1]) {
            let prev = 0
            for (let d = 0; d <= 40; d += 5) {
              hold(grip(face, d * direction))
              expect(e.yaw).toBeCloseTo(d * direction)
              expect(e.x * direction).toBeGreaterThanOrEqual(prev)
              expect(Math.abs(e.x)).toBeCloseTo(Math.max(0, d - 2.6) / 47.4)
              prev = e.x * direction
            }
            hold(grip(face))
            expect(e.x).toBeCloseTo(0)
          }
          for (const zone of zones) {
            const yaw = (zone.column - 1) * 15
            const q = grip(face, yaw).multiply(
              rotation(x, zone.short ? -15 : 0),
            )
            hold(q)
            expect(e.pitch).toBeCloseTo(zone.short ? -15 : 0)
            expect(e.yaw).toBeCloseTo(yaw)
            for (let i = 0; i < 5; i++)
              aim.pose((t += 20), e.yaw, e.pitch, false)
            expect(aim.zone).toBe(zone)
          }
          // Both lateral faces and both hands pin overshoot to either sideline
          // and the baseline, without changing the calibration.
          for (const [yaw, pitch] of [
            [-27, 0],
            [27, 0],
            [0, 15],
          ]) {
            hold(grip(face, yaw).multiply(rotation(x, pitch)))
            for (let i = 0; i < 8; i++)
              aim.pose((t += 20), e.yaw, e.pitch, false)
            expect(aim.zone).toBeDefined()
            if (yaw)
              expect(aim.point.x).toBeCloseTo(
                (Math.sign(yaw) * table.width) / 2,
                4,
              )
            else expect(aim.point.depth).toBeCloseTo(table.length / 2, 4)
          }
          // In the original face mode, tip movement must not change depth.
          hold(rotation(x, -15).multiply(grip(face)))
          expect(e.pitch).toBeCloseTo(0)
          expect(e.roll).toBeCloseTo(face < 0 ? 15 : -15)
          for (let i = 0; i < 5; i++) aim.pose((t += 20), e.yaw, e.pitch, false)
          expect(aim.zone).toBe(zones[1])
        },
      )
      test(
        name + ' retains stroke side, magnitude, timing and assisted recenter',
        () => {
          for (const direction of [-1, 1])
            for (const peak of [15, 80]) {
              const { e, hold, arm } = setup(hand, face, roll)
              const q = grip(face, 40 * direction)
              hold(q, 30)
              hold(q, 5, peak)
              expect(arm.hit).toBe(true)
              expect(arm.last).toBe(
                (hand === 'right') === direction > 0 ? '正手' : '反手',
              )
              expect(arm.peakMps2).toBeCloseTo(peak)
              const game = new Drill(0, true)
              game.aim.pose(0, 0, 0, false)
              game.swing(2550, arm.peakMps2)
              game.advance(2665, true)
              expect(game.impact?.grade).toBe('Perfect')
              expect(game.impact?.band).toBe(peak === 15 ? '轻击' : '重击')
              hold(q, 45)
              hold(grip(face, 10 * direction), 70)
              expect(e.x).toBeCloseTo(0)
              hold(grip(face, 25 * direction))
              expect(e.x).toBeCloseTo((direction * (15 - 2.6)) / 47.4)
            }
        },
      )
      test(
        name + ' unwraps yaw through the seam without reversing reach',
        () => {
          const { hold, arm, e } = setup(hand, face, roll)
          for (const angle of [40, 80, 120, 160, 179, 181, 190]) {
            hold(grip(face, angle))
            expect(arm.reach.angle).toBeCloseTo(angle)
            if (angle > 50) expect(e.x).toBe(1)
          }
        },
      )
    }

for (const hand of ['left', 'right'] as const)
  for (const face of [-90, 90])
    for (const roll of [-90, 90])
      test(`tip elevation controls depth for ${hand} hand, face ${face}, top ${roll}`, () => {
        const { e, hold, arm } = setup(hand, face, roll)
        const screen = face < 0 ? 'left' : 'right'
        const aim = new Aim()
        let t = 0
        function point(tip: number, yaw = 0, twist = 0) {
          // Physical lift around world right, then yaw around world up.
          hold(
            rotation(z, -yaw)
              .multiply(rotation(x, tip))
              .multiply(grip(face))
              .multiply(rotation(x, twist)),
          )
          const depth = e.tipElevation(screen)
          expect(depth).toBeCloseTo(tip)
          for (let i = 0; i < 15; i++)
            aim.phonePose((t += 20), e.yaw, e.pitch, arm, depth)
        }
        point(0)
        point(-15)
        expect(e.pitch).toBeCloseTo(0)
        expect(aim.point.depth).toBeCloseTo(0.4)
        point(10)
        expect(aim.point.depth).toBeCloseTo(1.297)
        point(14)
        expect(aim.point.depth).toBeCloseTo(table.length / 2, 8)
        expect(aim.zone).toBe(zones[1])
        point(0, -16, -12)
        expect(aim.zone).toBe(zones[0])
        expect(aim.point.depth).toBeCloseTo(1.04)
        point(-15, 16)
        expect(aim.zone).toBe(zones[5])
        aim.reset()
        point(6)
        expect(aim.point.depth).toBeCloseTo(1.04)
        point(-9)
        expect(aim.point.depth).toBeCloseTo(0.4)
      })

test('a tilted resting face can turn through the heading seam without changing tip elevation', () => {
  const e = new Engine(armDefaults, 'right')
  const tilted = grip(90).multiply(rotation(x, -20)).multiply(rotation(z, 90))
  for (let i = 0; i < 120; i++) e.feed(sample(i, tilted))
  for (let i = 120; i <= 305; i++) {
    const q = rotation(z, 120 - i).multiply(tilted)
    e.feed(sample(i, q))
    expect(e.tipElevation('right')).toBeCloseTo(0)
  }
})

test('grip hints distinguish a flat screen, upright phone and landscape side grip without gating calibration', () => {
  expect(gripHint()).toBe('')
  expect(gripHint(sample(0, new Quaternion()))).toMatch(/立起来/)
  expect(gripHint(sample(0, grip(90)))).toMatch(/横过来/)
  for (const roll of [-90, 90])
    expect(gripHint(sample(0, grip(-90).multiply(rotation(z, roll))))).toBe(
      '横握到位',
    )
})

for (const roll of [-100, -90, 90, 80])
  test(
    'landscape ' +
      roll +
      '° keeps calibrated axes and gyro lead through auto-rotation',
    () => {
      const e = new Engine({ ...armDefaults }, 'right')
      const frame = (seq: number, yaw: number, pitch: number, rate = 0) => {
        const q = grip(90, yaw)
          .multiply(rotation(x, pitch))
          .multiply(rotation(z, roll))
        const s = sample(seq, q)
        s.screenAngle = [0, 90, 270, 0][Math.floor(seq / 30) % 4]
        const w = z
          .clone()
          .multiplyScalar(-rate)
          .applyQuaternion(q.clone().invert())
        s.rotationRate = { alpha: w.z, beta: w.x, gamma: w.y }
        e.feed(s)
      }
      for (let i = 0; i <= 100; i++) frame(i, 0, 0)
      expect(e.base).toBeTruthy()
      for (let i = 101; i <= 120; i++) frame(i, 0, 0)
      expect(e.roll).toBeCloseTo(0)
      frame(121, 10, 0, 150)
      expect(e.yaw).toBeCloseTo(10)
      expect(e.x).toBeCloseTo((10 + 3 - 2.6) / 47.4)
      for (let i = 122; i <= 220; i++) {
        frame(i, -12, -9)
        if (i < 145) continue
        expect(e.yaw).toBeCloseTo(-12)
        expect(e.pitch).toBeCloseTo(-9)
        expect(e.roll).toBeCloseTo(0)
      }
    },
  )

test('phone setup excludes the button pose, retries after movement and resets on resume and recenter', () => {
  const l = new Lab()
  const horizontal = grip(90).multiply(rotation(z, -90))
  l.receive({ type: 'paired' })
  l.receive({ type: 'resume', hand: 'left', tMs: 0 })
  for (let i = 0; i < 150; i++) l.receive(sample(i, grip(0)))
  expect(l.engine.base).toBeNull()
  expect(l.engine.calibrationMs).toBe(0)
  for (let i = 150; i <= 200; i++) l.receive(sample(i, horizontal))
  expect(l.engine.calibrationMs).toBe(500)
  l.receive(sample(201, horizontal, 10))
  expect(l.engine.calibrationMs).toBe(0)
  expect(l.retry).toMatch(/移动/)
  for (let i = 202; i < 310; i++) l.receive(sample(i, horizontal))
  expect(l.engine.x).toBeCloseTo(0)
  expect(l.calibrating).toBe(false)
  expect(l.retry).toBe('')
  expect(l.message).toMatch(/校准成功/)
  l.receive({ type: 'pause', tMs: 3100 })
  l.receive({ type: 'resume', hand: 'left', tMs: 3200 })
  expect(l.gripMs).toBe(1500)
  for (let i = 320; i < 580; i++) l.receive(sample(i, horizontal))
  expect(l.engine.yaw).toBeCloseTo(0)
  l.receive({ type: 'calibrate', tMs: 5800 })
  expect(l.gripMs).toBe(1500)
  for (let i = 580; i < 840; i++) l.receive(sample(i, horizontal))
  expect(l.engine.base?.linear).toBe(true)
  l.calibrate()
  expect(l.calibrating).toBe(true)
  for (let i = 840; i <= 950; i++) l.receive(sample(i, horizontal))
  expect(l.engine.yaw).toBeCloseTo(0)
  expect(l.engine.base?.linear).toBe(true)
})

test('hand tremor and brief sensor spikes no longer reset the horizontal grip', () => {
  const e = new Engine(armDefaults, 'right')
  const phone = grip(90).multiply(rotation(z, 90))
  for (let i = 0; i <= 100; i++) {
    const s = sample(i, phone)
    s.accel!.x = i === 30 ? 1.05 : i % 2 ? 0.31 : -0.31
    s.rotationRate!.beta = i % 10 === 0 ? 18 : 4
    e.feed(s)
    expect(e.calibrationMs).toBe(i * 10)
  }
  expect(e.base?.noise).toBeGreaterThan(0.18)
  expect(e.base?.bias[0]).toBeCloseTo(0.01, 2)
  e.feed(sample(101, phone))
  expect(e.yaw).toBeCloseTo(0)
  expect(e.pitch).toBeCloseTo(0)
  expect(e.swing.hit).toBe(false)
})

test('sustained rotation, acceleration or severe vibration cannot pass as tremor', () => {
  const phone = grip(-90).multiply(rotation(z, -90))
  for (const kind of ['spin', 'push', 'vibration', 'turn']) {
    const e = new Engine(armDefaults, 'right')
    for (let i = 0; i <= 110; i++) {
      const s = sample(
        i,
        kind === 'turn' ? rotation(z, i * 0.06).multiply(phone) : phone,
      )
      if (kind === 'spin') s.rotationRate!.beta = 18
      if (kind === 'push') s.accel!.x = 0.95
      if (kind === 'vibration') s.accel!.x = i % 2 ? 0.6 : -0.6
      e.feed(s)
    }
    expect(e.base).toBeNull()
  }
})

test('unstable noise and gaps reset the displayed stable duration', () => {
  const e = new Engine(armDefaults, 'left')
  for (let i = 0; i <= 100; i++) {
    const s = sample(i, grip(-90))
    // Sustained movement across the window, not high-frequency hand tremor.
    s.accel!.x = i < 50 ? 0.19 : -0.19
    e.feed(s)
  }
  expect(e.status).toMatch(/抖动/)
  expect(e.calibrationMs).toBe(0)
  for (let i = 101; i <= 160; i++) e.feed(sample(i, grip(-90)))
  expect(e.calibrationMs).toBe(590)
  expect(e.feed(sample(175, grip(-90)))).toBe(false)
  expect(e.calibrationMs).toBe(0)
  expect(e.base).toBeNull()
})
