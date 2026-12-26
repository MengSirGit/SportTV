import { test, expect, vi } from 'vitest'
import { Aim, arrowPoint, pointerPoint, zoneAt, zones, netMargin } from '../game/aim'
import { table } from '../game/court'
import { Drill, incoming, landingTime, outgoing } from '../game/drill'
import type { OpponentPlanner } from '../game/opponent'

const width = table.width / 2,
  length = table.length / 2
const partner: OpponentPlanner = ({ interceptX }) => ({
  canReturn: true,
  reactionMs: 120,
  moveX: interceptX,
  target: 0.6,
})

test('different coordinates in one sector survive lock, backswing and a late peak', () => {
  for (const x of [0.314, 0.431, 0.605, 0.721]) {
    const game = new Drill(0)
    const point = { x, depth: 1 + x / 3 }
    game.aim.point = { ...point }
    game.swing(2500, 15)
    game.aim.point.x = -0.6
    game.trackPeak(2590, 80)
    game.advance(2665, true)
    expect(game.placement).toEqual(point)
    expect(game.bounce.point.x).toBeCloseTo(point.x, 9)
    expect(game.bounce.point.z).toBeCloseTo(-point.depth, 9)
    expect(game.placements).toEqual([0, 0, 1, 0, 0, 0])
    expect(game.impact?.band).toBe('重击')
  }
})

test('phone keeps the off-centre point across swing motion and pins overshoot to each line', () => {
  const game = new Drill(0, true)
  game.aim.pose(0, 175, 0, false)
  for (let t = 20; t <= 280; t += 20) game.aim.pose(t, -172, -10, false)
  const locked = { ...game.placement }
  expect(locked.x).toBeCloseTo(0.363, 3)
  expect(locked.depth).toBeCloseTo(0.667, 3)
  game.aim.pose(300, 99, 30, true)
  game.swing(2500, 35)
  game.advance(2700, true)
  expect(game.bounce.point.x).toBeCloseTo(locked.x)
  expect(game.bounce.point.z).toBeCloseTo(-locked.depth)
  for (const [yaw, pitch, expected] of [
    [26, 0, { x: width, depth: zones[1].depth }],
    [-26, 0, { x: -width, depth: zones[1].depth }],
    [0, 14, { x: 0, depth: length }],
    [0, -60, { x: 0, depth: netMargin }],
  ] as const) {
    const aim = new Aim()
    aim.pose(0, 0, 0, false)
    for (let t = 20; t < 300; t += 20) aim.pose(t, yaw, pitch, false)
    expect(aim.point.x).toBeCloseTo(expected.x, 8)
    expect(aim.point.depth).toBeCloseTo(expected.depth, 8)
    expect(aim.point.x).toBeLessThanOrEqual(width)
    expect(aim.point.x).toBeGreaterThanOrEqual(-width)
    expect(aim.point.depth).toBeLessThanOrEqual(length)
    expect(aim.point.depth).toBeGreaterThanOrEqual(netMargin)
    expect(aim.zone).toBeDefined()
  }
})

test('the pointer and arrows pin to the lines without snapping the other axis', () => {
  const p = pointerPoint(-0.719, -1.052)!
  expect(p).toEqual({ x: -0.719, depth: 1.052 })
  expect(arrowPoint(p, 'ArrowRight', true)).toEqual({ x: -0.699, depth: 1.052 })
  expect(arrowPoint(p, 'ArrowDown')).toEqual({ x: -0.719, depth: 0.552 })
  expect(arrowPoint({ x: 0, depth: length - 0.1 }, 'ArrowUp')).toEqual({
    x: 0,
    depth: length,
  })
  expect(arrowPoint({ x: 0, depth: netMargin + 0.1 }, 'ArrowDown')).toEqual({
    x: 0,
    depth: netMargin,
  })
  expect(pointerPoint(width + 0.1, -length - 0.1)).toEqual({
    x: width,
    depth: length,
  })
  expect(pointerPoint(-width - 0.1, -0.5)).toEqual({ x: -width, depth: 0.5 })
  expect(pointerPoint(0.4, -0.01)).toEqual({ x: 0.4, depth: netMargin })
  expect(arrowPoint({ x: width, depth: length }, 'ArrowRight').x).toBe(width)
  expect(arrowPoint({ x: -width, depth: length }, 'ArrowUp').depth).toBe(length)
  expect(pointerPoint(2, -0.55)).toBeUndefined()
  expect(pointerPoint(0.1, 0.7)).toBeUndefined()
  expect(pointerPoint(0.1, 0)?.depth).toBe(netMargin)
  expect(pointerPoint(0.1, -length - 0.5)).toBeUndefined()
})

test('painted lines and corners count, even when the later AI interception is outside the table', () => {
  for (const x of [-width, width]) {
    const plan = vi.fn(partner)
    const game = new Drill(0, false, plan)
    game.aim.point = { x, depth: length }
    game.swing(2520, 15)
    game.advance(2700, true)
    expect(game.hits).toBe(1)
    expect(game.rally!.shot).toBe(1)
    expect(game.bounce.out).toBe(false)
    expect(Math.abs(plan.mock.calls[0][0].interceptX)).toBeGreaterThan(width)
    expect(zoneAt(x, -length)).toBeDefined()
  }
})

test('wide or long balls fall without a bounce or AI decision, then restart exactly once', () => {
  for (const point of [
    { x: width + 0.0001, depth: 0.8 },
    { x: -width - 0.03, depth: 0.13 },
    { x: 0, depth: length + 0.0001 },
  ]) {
    const plan = vi.fn(partner)
    const game = new Drill(0, false, plan)
    const bounce = vi.fn(),
      hit = vi.fn()
    game.onBounce = bounce
    game.onPlayerHit = hit
    game.aim.point = point
    game.advance(2410, true)
    game.swing(2540, 15)
    game.advance(2670, true)
    const landing = 2670 - game.bounce.age * 1000
    expect(game.result).toBeUndefined()
    game.advance(landing - 1, true)
    expect(game.phase).toBe('return')
    game.advance(landing + 20, true)
    expect(game.ball()!.y).toBeLessThan(table.height)
    expect(game.rally?.outcome).toBe('我方出界')
    expect(game.result).toBe('出界')
    expect(game.phase).toBe('over')
    expect(game.hits + game.best + game.perfects + game.rally!.shot).toBe(0)
    expect(game.placements.reduce((a, b) => a + b)).toBe(0)
    expect(plan).not.toHaveBeenCalled()
    expect(hit).toHaveBeenCalledTimes(1)
    expect(bounce.mock.calls).toEqual([[false, 0]])
    game.advance(landing + 1210, true)
    expect(game.rally?.round).toBe(2)
    expect(game.zone?.label).toBe('中深')
  }
})

test('out breaks a training streak and uses one of the ten feeds', () => {
  const game = new Drill(0)
  game.swing(2500, 15)
  game.advance(2700, true)
  game.advance(3850, true)
  game.aim.point = { x: 0.89, depth: 0.92 }
  game.swing(5400, 15)
  game.advance(6200, true)
  expect(game.message).toBe('出界')
  expect(game.results).toEqual(['慢挥', '出界'])
  expect(game.hits).toBe(1)
  expect(game.streak).toBe(0)
  expect(game.best).toBe(1)
  game.advance(7200, true)
  expect(game.number).toBe(3)
  expect(game.zone?.label).toBe('中深')
})

test('near-net drops and deep corners stay finite and clear the tape before landing', () => {
  for (const depth of [netMargin, 0.1, 0.241, 0.3, 0.66, 1.24, length]) {
    for (const power of [0, 1]) {
      const from = incoming(-0.6, 1.06)
      const point = { x: width, depth }
      const duration = landingTime(power, from, point)
      expect(duration).toBeLessThan(0.85)
      let a = 0,
        b = duration
      for (let i = 0; i < 36; i++) {
        const t = (a + b) / 2
        if (outgoing(from, point, duration, t).z > 0) a = t
        else b = t
      }
      expect(outgoing(from, point, duration, a).y).toBeGreaterThan(
        table.height + table.netHeight + 0.021,
      )
      const land = outgoing(from, point, duration, duration)
      expect(land.z).toBeCloseTo(-depth)
      expect(land.x).toBeCloseTo(point.x)
      expect(
        outgoing(from, point, duration, duration + 0.02).y,
      ).toBeGreaterThan(land.y)
    }
  }
})

test('partner varies bounce depth and reaches the same striking plane at the same time', () => {
  const start = incoming(0.4, 0)
  const near = incoming(0.1, 0.6, start)
  const deep = incoming(0.8, 0.6, start)
  expect(deep.z - near.z).toBeGreaterThan(0.3)
  for (const reach of [0.1, 0.8]) {
    const contact = incoming(reach, 0.865, start)
    expect(contact.x).toBeCloseTo(reach * 0.46)
    expect(contact.z).toBeCloseTo(1.66)
  }
})
