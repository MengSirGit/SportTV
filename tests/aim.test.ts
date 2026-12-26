import { expect, test } from 'vitest'
import { Aim, arrowPoint, zoneAt, zones } from '../game/aim'
import { Drill } from '../game/drill'
import { ArmControl } from '../motion/arm'
import { armDefaults } from '../motion/settings'
import { Vector3 } from 'three'

function phoneShot() {
  const arm = new ArmControl(armDefaults, 'right')
  const drill = new Drill(0, true)
  const pose = (t: number, yaw: number, pitch: number, accel = 0, spin = 0) => {
    arm.step(t, yaw, new Vector3(0, 0, -accel), spin, 0)
    if (drill.canAim) drill.aim.phonePose(t, yaw, pitch, arm)
    if (arm.hit) drill.swing(t, arm.peakMps2)
  }
  pose(1800, 0, 0)
  return { drill, pose }
}

test('the preview follows moderate motion while a swing commits to its pre-windup point', () => {
  for (const side of [-1, 1]) {
    const { drill, pose } = phoneShot()
    for (let t = 1820; t <= 2220; t += 20) pose(t, side * 21, 9)
    const aimed = { ...drill.placement }
    expect(drill.zone).toBeDefined()
    pose(2240, side * 25, 14, 0.8, 80)
    // Acceleration crosses the windup threshold on the next sample. Its live
    // coordinate, not an older resting point, is what the shot must remember.
    const target = { ...drill.placement }
    pose(2260, side * 29, 19, 1.6, 110)
    for (let t = 2280; t <= 2440; t += 20) {
      pose(t, side * 38, 25, t === 2340 ? 0 : 4, 70)
      // Sub-threshold movement is aiming, not a reason to freeze the preview.
      expect(drill.placement).not.toEqual(aimed)
      expect(drill.locked).toBe(false)
    }
    for (let t = 2460; t <= 2500; t += 20) {
      pose(t, -60, -20, 35, 320)
      // The recognised backswing restores the pre-windup point and stays there.
      expect(drill.placement).toEqual(target)
    }
    expect(drill.locked).toBe(true)
    drill.advance(2700, true)
    expect(drill.impact?.grade).toBe('Perfect')
    // The return uses the frozen shot point; afterwards the live marker is
    // already free to prepare the next ball.
    expect(drill.bounce.point.x).toBeCloseTo(target.x)
    expect(drill.bounce.point.z).toBeCloseTo(-target.depth)
    expect(drill.bounce.out).toBe(false)
    expect(drill.aimingNext).toBe(true)
    expect(drill.locked).toBe(false)
  }
})

test('residual motion still allows the next ball to center before fine aiming', () => {
  const { drill, pose } = phoneShot()
  drill.aim.reset()
  pose(1820, -40, 10, 3, 150)
  expect(drill.centering).toBe(false)
  for (let t = 1840; t <= 2060; t += 20) pose(t, -24, -5, 0.6, 55)
  expect(drill.zone).toBe(zones[5])
})

test('an aborted windup releases aim, overshoot stays on the table and reset clears history', () => {
  const { drill, pose } = phoneShot()
  for (let t = 1820; t <= 2040; t += 20) pose(t, -14, -10)
  const before = drill.placement
  pose(2060, 28, 12, 3)
  pose(2140, 28, 12)
  expect(drill.placement).not.toEqual(before)
  expect(drill.locked).toBe(false)
  for (let t = 2160; t <= 2380; t += 20) pose(t, 28, 0)
  expect(drill.zone).toBe(zones[2])
  pose(2400, 0, 0, 5, 100)
  expect(drill.locked).toBe(false)
  expect(drill.zone).toBeDefined()
  drill.aim.reset()
  pose(2420, -17, 0)
  expect(drill.aim.centered).toBe(true)
  expect(drill.zone).toBe(zones[1])
})

function ready(yaw = 0, pitch = 0) {
  const aim = new Aim()
  for (let t = 0; t <= 100; t += 20) aim.pose(t, yaw, pitch, false)
  expect(aim.centered).toBe(true)
  return aim
}

test('each stable pose, projected point and arrow combination addresses the same zone', () => {
  for (const zone of zones) {
    const aim = ready()
    const yaw = (zone.column - 1) * 16
    const pitch = zone.short ? -13 : 0
    for (let t = 120; t <= 200; t += 20) aim.pose(t, yaw, pitch, false)
    expect(aim.zone).toBe(zone)
    expect(zoneAt(zone.x, -zone.depth)).toBe(zone)
    const col =
      zone.column === 1
        ? zones[1]
        : arrowPoint(zones[1], zone.column === 0 ? 'ArrowLeft' : 'ArrowRight')
    const aimKey = zone.short ? arrowPoint(col, 'ArrowDown') : col
    expect(zoneAt(aimKey.x, -aimKey.depth)).toBe(zone)
  }
  expect(zoneAt(0.9, -0.5)).toBeUndefined()
  expect(zoneAt(0, 0.1)).toBeUndefined()
  expect(zoneAt(0, -1.4)).toBeUndefined()
})

test('the first usable sample anchors a continuous pointing gesture without a hold', () => {
  const aim = new Aim()
  aim.pose(0, -85, 10, true)
  aim.pose(20, 20, 85, false)
  expect(aim.centered).toBe(false)
  aim.pose(40, 40, -15, false)
  expect(aim.centered).toBe(true)
  for (let i = 1; i <= 10; i++)
    aim.pose(40 + 20 * i, 40 - 2 * i, -15 - i * 1.5, false)
  expect(aim.zone).toBe(zones[3])
  expect(aim.point.x).toBeLessThan(0)
  for (let t = 260; t <= 400; t += 20) aim.pose(t, 100, 20, true)
  expect(aim.zone).toBe(zones[3])
})

test('moderate aiming acceleration and spin keep the live preview responsive', () => {
  const arm = new ArmControl(armDefaults, 'right')
  const aim = new Aim()
  let x = 0
  const step = (t: number, yaw: number, accel = 0, spin = 0) => {
    x = arm.step(t, yaw, new Vector3(0, 0, -accel), spin, x)
    aim.phonePose(t, yaw, 0, arm)
  }
  for (let t = 0; t <= 100; t += 20) step(t, 0)
  for (let t = 120; t <= 240; t += 20) step(t, 18, 3, 70)
  expect(arm.hit).toBe(false)
  expect(arm.phase).not.toBe('引拍')
  expect(arm.preparing).toBe(true)
  expect(aim.point.x).toBeGreaterThan(0.5)
  expect(aim.zone).toBe(zones[2])
})

test('aim resumes on the first sample after a hit instead of waiting for follow-through', () => {
  const arm = new ArmControl(armDefaults, 'right')
  const aim = new Aim()
  let x = 0,
    t = 0
  const step = (yaw: number, accel = 0, spin = 0) => {
    t += 20
    x = arm.step(t, yaw, new Vector3(0, 0, -accel), spin, x)
    aim.phonePose(t, yaw, 0, arm)
  }
  for (let i = 0; i < 8; i++) step(0)
  for (let i = 0; i < 12; i++) step(-18)
  let hit = false
  for (let i = 0; i < 6 && !hit; i++) {
    step(-18, 35, 320)
    hit = arm.hit
  }
  expect(hit).toBe(true)
  const aimed = { ...aim.point }
  expect(aimed.x).toBeLessThan(-0.5)
  // The next sample belongs to the follow-through animation, not a new swing.
  step(18)
  expect(arm.stroke).toBeGreaterThan(0)
  expect(arm.phase).not.toBe('引拍')
  expect(aim.point.x).toBeGreaterThan(0)
  expect(aim.point.x - aimed.x).toBeGreaterThan(0.5)
})

test('a late recovery cannot consume the feed or the time to aim', () => {
  const game = new Drill(0, true)
  for (let t = 0; t <= 2600; t += 20) {
    game.aim.pose(t, 60, 0, true)
    game.advance(t, true)
  }
  expect(game.phase).toBe('ready')
  expect(game.ball()).toBeUndefined()
  game.swing(2600, 80)
  expect(game.locked).toBe(false)
  game.aim.pose(2620, 34, -8, false)
  expect(game.centering).toBe(false)
  for (let t = 2640; t <= 2800; t += 20) game.aim.pose(t, 48, -8, false)
  expect(game.zone).toBe(zones[2])
  game.advance(2949, true)
  expect(game.phase).toBe('ready')
  game.advance(2950, true)
  expect(game.phase).toBe('feed')
  const shot = { ...game.placement }
  game.swing(3550, 15)
  game.advance(3850, true)
  expect(game.result).toBe('慢挥')
  expect(game.placements[2]).toBe(1)
  expect(game.bounce.point.x).toBeCloseTo(shot.x)
})

test('pause clears the phone reference and resumes with the new grip', () => {
  const game = new Drill(0, true)
  game.aim.pose(100, 34, 0, false)
  game.advance(600, false)
  game.advance(1800, true)
  expect(game.centering).toBe(true)
  game.aim.pose(1900, -24, 0, false)
  for (let t = 1920; t <= 2000; t += 20) game.aim.pose(t, -10, 0, false)
  expect(game.zone).toBe(zones[2])
})

test('a naturally right-facing grip can point left while still facing right', () => {
  const aim = ready(42, -17)
  aim.pose(120, 40, -18, false)
  expect(aim.point.x).toBe(0)
  aim.pose(140, 36, -21, false)
  const x = aim.point.x
  expect(x).toBeLessThan(0)
  expect(aim.zone).toBe(zones[1])
  aim.pose(160, 33, -24, false)
  expect(aim.point.x).toBeLessThan(x)
  expect(aim.point.depth).toBeLessThan(zones[1].depth)
  for (let t = 180; t <= 260; t += 20) aim.pose(t, 28, -29, false)
  expect(aim.zone).toBe(zones[3])
  for (let t = 280; t <= 360; t += 20) aim.pose(t, 42, -17, false)
  expect(aim.zone).toBe(zones[1])
})

test('heading wraparound does not invert a small turn', () => {
  const aim = ready(175)
  for (let t = 120; t <= 200; t += 20) aim.pose(t, -171, 0, false)
  expect(aim.zone).toBe(zones[2])
  for (let t = 220; t <= 300; t += 20) aim.pose(t, 162, 0, false)
  expect(aim.zone).toBe(zones[0])
})

test('the last visible point freezes during the swing, including invalid or stale samples', () => {
  const aim = ready()
  for (const t of [120, 160, 270, 310]) aim.pose(t, 20, -15, false)
  const before = { ...aim.point }
  expect(aim.zone).toBe(zones[5])
  aim.pose(300, 0, 0, false)
  aim.pose(315, 0, 85, false)
  for (let t = 320; t <= 720; t += 20) aim.pose(t, -24, 3, true)
  expect(aim.point).toEqual(before)
  for (let t = 740; t <= 800; t += 20) aim.pose(t, 0, 0, false)
  expect(aim.zone).toBe(zones[1])
})

test('only an accepted swing locks the preview, including during a late speed upgrade', () => {
  const game = new Drill(0)
  game.swing(2000, 15)
  expect(game.canAim).toBe(true)
  game.aim.point = zones[5]
  game.swing(2400, 15)
  expect(game.canAim).toBe(false)
  game.aim.point = zones[0]
  game.swing(2500, 15)
  game.trackPeak(2600, 80)
  game.advance(2700, true)
  expect(game.result).toBe('快挥')
  expect(game.zone).toBe(zones[5])
  expect(game.bounce.point.x).toBeCloseTo(zones[5].x)
  expect(game.bounce.point.z).toBeCloseTo(-zones[5].depth)
  expect(game.placements).toEqual([0, 0, 0, 0, 0, 1])
  game.advance(3850, true)
  expect(game.canAim).toBe(true)
  expect(game.locked).toBe(false)
})

test('phone keeps aiming across a next feed and resets the reference after a miss', () => {
  const game = new Drill(0, true)
  expect(game.centering).toBe(true)
  for (let t = 0; t <= 100; t += 20) game.aim.pose(t, 30, 0, false)
  expect(game.centering).toBe(false)
  for (let t = 120; t <= 200; t += 20) game.aim.pose(t, 44, -12, false)
  const shot = { ...game.placement }
  game.swing(2500, 80)
  expect(game.zone).toBe(zones[5])
  game.advance(2800, true)
  expect(game.placements[5]).toBe(1)
  expect(game.bounce.point.x).toBeCloseTo(shot.x)
  expect(game.aimingNext).toBe(true)
  game.advance(3850, true)
  // The next feed keeps the same reference and target instead of snapping to
  // a new centre the moment the AI returns the ball.
  expect(game.centering).toBe(false)
  expect(game.zone).toBe(zones[5])
  game.advance(6000, true)
  expect(game.result).toBe('未挥拍')
  game.advance(6750, true)
  expect(game.centering).toBe(true)
  expect(game.zone).toBe(zones[1])
})

test('phone aim for the next ball goes live at contact without waiting for the return', () => {
  const game = new Drill(0, true)
  for (let t = 0; t <= 100; t += 20) game.aim.pose(t, 0, 0, false)
  for (let t = 120; t <= 200; t += 20) game.aim.pose(t, 16, 0, false)
  expect(game.zone).toBe(zones[2])
  game.swing(2500, 80)
  game.advance(2700, true)
  expect(game.placements[2]).toBe(1)
  expect(game.aimingNext).toBe(true)
  expect(game.canAim).toBe(true)
  expect(game.locked).toBe(false)
  expect(game.centering).toBe(false)
  // This pose is delivered while the previous ball is still flying back.
  game.aim.pose(2720, 30, 0, false)
  for (let t = 2740; t <= 2840; t += 20) game.aim.pose(t, -16, 0, false)
  expect(game.zone).toBe(zones[0])
})

test('recalibration before contact discards the previous lock and pose', () => {
  const game = new Drill(0)
  game.aim.point = zones[3]
  game.swing(2500, 80)
  game.advance(2520, false)
  expect(game.canAim).toBe(false)
  game.advance(5000, true)
  expect(game.canAim).toBe(true)
  expect(game.zone).toBe(zones[1])
  expect(game.placements.reduce((a, b) => a + b)).toBe(0)
})
