import { expect, test } from 'vitest'
import { Drill, incoming, outgoing, landingTime, total } from '../game/drill'
import { table } from '../game/court'
import { autoPosition } from '../game/autoPosition'
import { Grip } from '../game/grip'
import { zones } from '../game/aim'
import { baseFlightSeconds, powerFromPeak } from '../game/power'

test('all feeds arrive before the bounce, mirror grip and recover without steering', () => {
  for (const hand of [1, -1] as const) {
    const game = new Drill(0)
    const grip = new Grip()
    for (let i = 0; i < total; i++) {
      const launch = 1800 + i * 2900
      const target = game.target
      for (let t = 0; t <= 2000; t += 20) {
        game.advance(launch + t, true)
        const x = game.paddleX
        const face = grip.update(launch + t, x, hand, game.stroke, false)
        expect(Math.abs(x)).toBeLessThanOrEqual(Math.abs(target))
        if (t === 0 || t >= 1860) expect(x).toBeCloseTo(0)
        if (t >= 540 && t <= 1200) {
          expect(x).toBeCloseTo(target)
          expect(face).toBe(target * hand > 0 ? 0 : 1)
        }
      }
      expect(game.result).toBe('未挥拍')
      game.advance(launch + 2050, true)
    }
    expect(game.hits).toBe(0)
    expect(game.paddleX).toBe(0)
  }
  expect(autoPosition(0.6, 0.27)).toBeCloseTo(0.3)
})

test('timing boundaries allow a late speed upgrade and align peak drive with contact', () => {
  for (const t of [540, 760, 865, 980]) {
    const game = new Drill(0)
    game.swing(1800 + t, 15)
    const contact = 1800 + Math.max(t + 90, 865)
    game.advance(contact - 1, true)
    expect(game.result).toBeUndefined()
    game.trackPeak(contact, 80)
    game.advance(contact, true)
    expect(game.result).toBe('快挥')
    expect(game.stroke).toBeCloseTo(1)
    expect(game.ball()!.distanceTo(game.impact!.point)).toBeCloseTo(0)
    expect(game.paddleX).toBe(game.target)
  }
})

test('the feed and both returns clear the net and bounce on the proper sides', () => {
  const feed = incoming(0.72, 0)
  expect(feed.z).toBeLessThan(-table.length / 2)
  const bounce = incoming(0.72, 0.6)
  expect(bounce.y).toBeCloseTo(table.height + 0.021)
  expect(bounce.z).toBeGreaterThan(0)
  expect(bounce.z).toBeLessThan(table.length / 2)
  expect(
    incoming(0.72, (0.6 * -feed.z) / (bounce.z - feed.z)).y,
  ).toBeGreaterThan(table.height + table.netHeight + 0.021)
  expect(incoming(0.72, 0.61).y).toBeGreaterThan(bounce.y)
  for (const time of [0.865, 0.98, 1.07]) {
    const from = incoming(0.72, time)
    expect(from.z).toBeGreaterThan(table.length / 2)
    for (const zone of zones) {
      const slow = landingTime(0, from, zone)
      const fast = landingTime(1, from, zone)
      expect(fast).toBeLessThan(slow)
      for (const t of [fast, slow]) {
        expect(outgoing(from, zone, t, 0)).toEqual(from)
        const land = outgoing(from, zone, t, t)
        const net = outgoing(from, zone, t, (t * from.z) / (from.z - land.z))
        expect(net.z).toBeCloseTo(0)
        expect(net.y).toBeGreaterThanOrEqual(
          table.height + table.netHeight + 0.021 + 0.03 - 1e-9,
        )
        expect(land.x).toBeCloseTo(zone.x)
        expect(land.z).toBeCloseTo(-zone.depth)
        expect(land.z).toBeLessThan(0)
        expect(land.z).toBeGreaterThan(-table.length / 2)
        expect(Math.abs(land.x)).toBeLessThan(table.width / 2)
        expect(land.y).toBeCloseTo(bounce.y)
        expect(outgoing(from, zone, t, t + 0.01).y).toBeGreaterThan(land.y)
      }
    }
  }
})

test('continuous power survives the old fast boundary and stays independent of timing', () => {
  let previous = Infinity
  for (const peak of [7.5, 15, 20, 25.9, 26, 26.1, 35, 60, 80, 120]) {
    const times = []
    for (const ms of [660, 750]) {
      const game = new Drill(0)
      game.swing(1800 + ms, peak)
      game.advance(2665, true)
      const shot = game.impact!
      expect(shot.power).toBeCloseTo(powerFromPeak(peak))
      expect(shot.grade).toBe(ms === 750 ? 'Perfect' : 'Good')
      expect(game.perfects).toBe(ms === 750 ? 1 : 0)
      expect(game.result).toBe(peak >= 26 ? '快挥' : '慢挥')
      expect(game.bounce.point.x).toBeCloseTo(0)
      times.push(-game.bounce.age)
    }
    expect(times[0]).toBe(times[1])
    expect(times[0]).toBeLessThan(previous)
    previous = times[0]
  }
})

test('only peaks received by contact affect a slow frame and the following ball starts fresh', () => {
  const game = new Drill(0)
  game.swing(2500, 15)
  game.trackPeak(2580, 35)
  game.trackPeak(2600, 20)
  game.trackPeak(2666, 100)
  game.advance(2770, true)
  expect(game.impact?.band).toBe('正常')
  expect(game.impact?.power).toBeCloseTo(powerFromPeak(35))
  game.trackPeak(2800, 120)
  game.advance(3850, true)
  expect(game.impact).toBeUndefined()
  game.swing(5400, 15)
  game.advance(5650, true)
  expect(game.impact?.power).toBeCloseTo(0.25)
  expect(game.impact?.band).toBe('轻击')
  expect(game.perfects).toBe(2)
})

test('a short hard shot respects the net and both bounces fire once per feed', () => {
  const game = new Drill(0)
  const events: boolean[] = []
  game.onBounce = (far) => events.push(far)
  game.aim.point = zones[3]
  game.swing(2340, 120)
  for (let t = 2350; t < 3800; t += 10) game.advance(t, true)
  expect(events).toEqual([false, true])
  expect(game.impact?.grade).toBe('Good')
  expect(game.impact?.band).toBe('重击')
  const flight = game.impact!.age - game.bounce.age
  expect(flight).toBeGreaterThan(baseFlightSeconds(1))
  expect(game.bounce.point.z).toBeCloseTo(-zones[3].depth)
  game.advance(3850, true)
  game.advance(5300, true)
  game.advance(6100, true)
  expect(events).toEqual([false, true, false])
  expect(game.impact).toBeUndefined()
})

test('a missed ball drops out of sight after the contact window', () => {
  const game = new Drill(0)
  expect(game.strikePoint).toBeUndefined()
  expect(game.ball(1.21)!.y).toBeLessThan(game.ball(0.98)!.y)
  expect(game.ball(1.23)).toBeUndefined()
})

test('only timing determines whether a stroke reaches the ball', () => {
  for (const [time, reason] of [
    [300, '挥早了'],
    [539, '挥早了'],
    [981, '挥晚了'],
    [-200, '未挥拍'],
  ] as const) {
    const game = new Drill(0)
    game.swing(1800 + time, 15)
    game.advance(3050, true)
    expect(game.result).toBe(reason)
    expect(game.hits).toBe(0)
  }
})

test('a late speed peak counts once even if a frame skips contact', () => {
  const game = new Drill(0)
  game.swing(2490, 15)
  game.advance(2530, true)
  expect(game.phase).toBe('drive')
  game.trackPeak(2600, 80)
  game.advance(2920, true)
  expect(game.result).toBe('快挥')
  expect(game.ball()!.z).toBeLessThan(0)
  game.swing(2940, 15)
  game.advance(3100, true)
  expect(game.results).toEqual(['快挥'])
})

test('pausing retries unanswered balls and preserves resolved ones', () => {
  const game = new Drill(0)
  game.swing(2500, 80)
  game.advance(2510, false)
  expect(game.phase).toBe('paused')
  expect(game.ball()).toBeUndefined()
  game.advance(15000, true)
  expect(game.phase).toBe('ready')
  expect(game.number).toBe(1)
  game.advance(17100, true)
  expect(game.result).toBe('未挥拍')
  game.advance(17200, false)
  game.advance(22000, true)
  expect(game.number).toBe(2)
  expect(game.results).toEqual(['未挥拍'])
})

test('a full drill tracks hits, streaks and completion', () => {
  const game = new Drill(0)
  for (let i = 0; i < total; i++) {
    const launch = 1800 + i * 2900
    if (i !== 4) game.swing(launch + 710, 15)
    game.advance(launch + 1300, true)
    game.advance(launch + 2050, true)
  }
  expect(game.done).toBe(true)
  expect(game.results.length).toBe(10)
  expect(game.best).toBe(5)
  expect(game.hits).toBe(9)
  expect(game.ball()).toBeUndefined()
})
