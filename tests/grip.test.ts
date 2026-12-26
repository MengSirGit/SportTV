import { Vector3 } from 'three'
import { expect, test } from 'vitest'
import { Grip } from '../game/grip'

function rubber(grip: Grip) {
  return new Vector3(0, 0, 1).applyQuaternion(grip.rotation).z
}

function pivot(grip: Grip) {
  return new Vector3(0, -0.11, 0)
    .applyQuaternion(grip.rotation)
    .add(grip.position)
}

test('a shakehand grip exposes opposite rubbers and lowers the tip on backhand', () => {
  for (const hand of [1, -1] as const) {
    const grip = new Grip()
    grip.update(0, hand, hand, 0, false)
    const fore = new Vector3(0, 1, 0).applyQuaternion(grip.rotation)
    expect(rubber(grip)).toBeGreaterThan(0.8)
    grip.update(200, -hand, hand, 0, false)
    const back = new Vector3(0, 1, 0).applyQuaternion(grip.rotation)
    expect(rubber(grip)).toBeLessThan(-0.8)
    expect(fore.x).toBeGreaterThan(0)
    expect(back.x).toBeLessThan(0)
    expect(back.y).toBeLessThan(fore.y)
  }
})

test('the turn passes edge-on, ignores small jitters and respects a centre stroke', () => {
  const grip = new Grip()
  grip.update(0, 0.7, 1, 0, false)
  grip.update(70, -0.7, 1, 0, false)
  expect(Math.abs(rubber(grip))).toBeLessThan(0.1)
  grip.update(140, -0.7, 1, 0, false)
  grip.update(300, 0.02, 1, 0, false)
  expect(rubber(grip)).toBeLessThan(0)
  grip.update(460, 0, 1, 0.8, false)
  expect(rubber(grip)).toBeGreaterThan(0)
})

test('the ball touches the rubber opposite the visible face on either hand', () => {
  for (const hand of [1, -1] as const) {
    for (const fast of [false, true]) {
      const grip = new Grip()
      for (const side of [1, -1]) {
        grip.update(side === 1 ? 0 : 200, hand * side, hand, 1, fast)
        const spot = grip.contactPoint(new Vector3(), hand)
        const ball = grip.contactPoint(new Vector3(), hand, 0.021)
        expect(ball.z).toBeLessThan(spot.z)
        expect(spot.z).toBeLessThan(grip.position.z)
        expect(ball.distanceTo(spot)).toBeCloseTo(0.021, 8)
        // Undo the player's mirror and the wrist rotation to check the
        // actual contact surface in the exported model's coordinates.
        spot.x *= hand
        spot.sub(grip.position).applyQuaternion(grip.rotation.clone().invert())
        expect(spot.x).toBeCloseTo(0, 8)
        expect(spot.y).toBeCloseTo(0, 8)
        expect(spot.z).toBeCloseTo(-side * 0.0069, 8)
      }
    }
  }
})

test('the wrist drives inwards and forwards while the blade rotates around the grip', () => {
  for (const side of [1, -1]) {
    const grip = new Grip()
    grip.update(0, side, 1, 0, false)
    const ready = pivot(grip)
    for (const fast of [false, true]) {
      grip.update(200, side, 1, 1, fast)
      const move = pivot(grip).sub(ready)
      const expected = new Vector3(
        side === 1 ? -0.024 : 0.021,
        0.018,
        -0.137,
      ).multiplyScalar(fast ? 1.2 : 1)
      expect(move.distanceTo(expected)).toBeLessThan(1e-6)
      expect(rubber(grip) * side).toBeGreaterThan(0.8)
    }
    grip.update(450, side, 1, 0, false)
    expect(pivot(grip).distanceTo(ready)).toBeLessThan(1e-6)
  }
})
