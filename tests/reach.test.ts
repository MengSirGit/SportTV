import { expect, test } from 'vitest'
import { Vector3 } from 'three'
import { Reach, RangeGuide } from '../motion/reach'
import { ArmControl } from '../motion/arm'
import { Engine } from '../motion/engine'
import { armDefaults } from '../motion/settings'
import { simulated } from '../replay/sim'

test('a stroke keeps live movement while preserving contact origin and speed', () => {
  const arm = new ArmControl(armDefaults, 'right')
  let x = 0,
    events = 0
  for (let t = 0; t <= 600; t += 10) {
    const active = t >= 100 && t < 210
    x = arm.step(t, t < 150 ? 50 : -50, new Vector3(0, 0, active ? -30 : 0), 0, x)
    if (arm.hit) events++
    if (t === 140) {
      expect(arm.hit).toBe(true)
      expect(arm.origin).toBeCloseTo(1)
      expect(x).toBeCloseTo(1)
    }
    if (t === 150) {
      // Retraction is visible immediately even though the swing animation is
      // still playing. The contact snapshot stays at the lift-off side.
      expect(x).toBeCloseTo(-1)
      expect(arm.stroke).toBeGreaterThan(0)
      expect(arm.origin).toBeCloseTo(1)
    }
    if (t === 320) expect(arm.stroke).toBeGreaterThan(0.9)
  }
  expect(events).toBe(1)
  expect(arm.last).toBe('正手')
  expect(arm.speed).toBe('快挥')
})

test('lead is bounded, needs matching gyro and heading, and clears on a gap', () => {
  const r = new Reach()
  const degrees = (t: number, yaw: number, rate: number) =>
    r.track(t, yaw, rate, 1) * 47.4 + 2.6
  expect(degrees(0, 10, 100)).toBeCloseTo(10)
  expect(degrees(16, 12, 100)).toBeCloseTo(14.2)
  expect(degrees(32, 18, 800)).toBeCloseTo(21)
  expect(degrees(48, 17, 140)).toBeCloseTo(17)
  expect(degrees(64, 14, -160)).toBeCloseTo(11)
  expect(degrees(80, 14, 0)).toBeCloseTo(14)
  expect(degrees(220, 18, 160)).toBeCloseTo(18)
  r.interrupt()
  expect(degrees(236, 20, 160)).toBeCloseTo(20)
})

test('the phone uses signed yaw rate only for horizontal movement', () => {
  for (const side of [-1, 1]) {
    const e = new Engine({ ...armDefaults }, 'right')
    for (const s of simulated().samples.slice(0, 132)) {
      if (s.seq >= 130) {
        s.orientation!.gamma = -side * (s.seq - 129) * 2
        s.rotationRate!.gamma = -side * 200
      }
      e.feed(s)
    }
    expect(e.yaw).toBeCloseTo(side * 4)
    expect(e.x).toBeCloseTo((side * (7 - 2.6)) / 47.4)
  }
})

test('guided reach rejects short, wrong-side and interrupted samples and scales each side', () => {
  const guide = new RangeGuide()
  let t = 0
  function hold(yaw: number, steps = 32) {
    for (let i = 0; i < steps; i++) {
      t += 20
      const result = guide.step(t, yaw)
      if (result) return result
    }
  }
  hold(0)
  hold(-32)
  hold(10)
  hold(60, 16)
  t += 500
  hold(60, 16)
  expect(guide.stage).toBe(1)
  hold(55)
  expect(guide.stage).toBe(2)
  hold(-35)
  expect(guide.stage).toBe(3)
  const result = hold(0)
  expect(result).toEqual({ right: 55, left: 35 })
  const reach = new Reach()
  reach.range = result!
  expect(reach.track(0, 35, 0, 1)).toBeCloseTo(0.6183)
  expect(reach.track(16, -35, 0, 1)).toBe(-1)
  expect(reach.track(32, 55, 0, 1)).toBe(1)
  expect(reach.track(48, 2.5, 0, 1)).toBe(0)
})
