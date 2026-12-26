import { test, expect, vi } from 'vitest'
import { zones } from '../game/aim'
import { planOpponent } from '../game/ai'
import { table } from '../game/court'
import { Drill, incoming, outgoing, landingTime } from '../game/drill'
import type { OpponentPlanner } from '../game/opponent'

const partner: OpponentPlanner = ({ interceptX, shot }) => ({
  canReturn: true,
  moveX: interceptX,
  reactionMs: 120,
  target: shot % 2 ? -0.8 : 0.8,
})

// Use the production clocks, paddle recovery and seeds. Planner-only tests
// can't detect a caller accidentally cancelling the planner's seed mixing.
function simulateRallies(peak: number, columns: number[]) {
  const game = new Drill(0, false, planOpponent)
  let launch = 1800
  const delays = new Set<number>()
  let left = 0,
    right = 0,
    sameSide = 0,
    caught = 0
  for (let i = 0; i < 1000; i++) {
    game.advance(launch + 620, true)
    game.aim.point = zones[columns[game.rally!.shot % columns.length]]
    game.swing(launch + 750, peak)
    game.advance(launch + 890, true)
    const { plan, end } = game.rally!.reply!
    const next = launch + end * 1000
    delays.add(Math.round(plan.reactionMs))
    if (plan.canReturn) {
      caught++
      const before = game.target
      game.advance(next + 1, true)
      if (game.target < 0) left++
      if (game.target > 0) right++
      if (before * game.target > 0) sameSide++
      launch = next
    } else {
      game.advance(next + 1201, true)
      launch = next + 1201 + 850
    }
  }
  return { left, right, sameSide, caught, delays: delays.size }
}

test('replaying a session reproduces the opening while re-entering varies the plan', () => {
  const first = (seed: number) => {
    const game = new Drill(0, false, planOpponent, seed)
    game.swing(2550, 15)
    game.advance(2700, true)
    return game.rally!.reply!.plan
  }
  expect(first(0).canReturn).toBe(true)
  expect(first(0)).toEqual(first(0))
  expect(first(1).target).not.toBe(first(0).target)
})

test('live planner varies both timing and placement and rewards wide changes of direction', () => {
  const middle = simulateRallies(15, [1])
  expect(middle.delays).toBeGreaterThan(20)
  expect(middle.left).toBeGreaterThan(350)
  expect(middle.right).toBeGreaterThan(350)
  expect(middle.sameSide).toBeGreaterThan(200)
  expect(middle.sameSide).toBeLessThan(600)
  expect(middle.caught).toBeGreaterThan(950)
  const wideSoft = simulateRallies(15, [0, 2])
  const wideNormal = simulateRallies(35, [0, 2])
  const wideHard = simulateRallies(80, [0, 2])
  expect(wideSoft.caught).toBeGreaterThan(wideNormal.caught)
  expect(wideNormal.caught).toBeGreaterThan(wideHard.caught)
  expect(simulateRallies(80, [2]).caught).toBeGreaterThan(wideHard.caught)
})

test('continuous play joins both flights and paddles for more than ten exchanges', () => {
  const plan = vi.fn(partner)
  const game = new Drill(0, false, plan)
  const bounce = vi.fn()
  const reply = vi.fn()
  const player = vi.fn()
  game.onPlayerHit = player
  game.onBounce = bounce
  game.onOpponentHit = reply
  let launch = 1800
  for (let i = 0; i < 18; i++) {
    const zone = zones[i % 6]
    game.aim.point = zone
    game.advance(launch + 610, true)
    expect(game.paddleX).toBeCloseTo(game.target)
    const ms = [540, 760, 980][i % 3]
    game.swing(launch + ms, i % 2 ? 120 : 15)
    const hit = Math.max(865, ms + 90)
    game.advance(launch + hit + 1, true)
    expect(game.phase).toBe('return')
    expect(game.impact?.grade).toBe(ms === 760 ? 'Perfect' : 'Good')
    const { end, point, from } = game.rally!.reply!
    const next = launch + end * 1000
    expect(game.ball(end)!.distanceTo(point)).toBeCloseTo(0)
    expect(game.bounce.point.x).toBeCloseTo(zone.x)
    const request = plan.mock.calls[i][0]
    expect(request.shot).toBe(i + 1)
    expect(request.short).toBe(zone.short)
    expect(request.interceptX).toBeCloseTo(point.x)
    expect(request.availableMs).toBeCloseTo(end * 1000 - hit)
    game.advance(launch + hit + 100, true)
    expect(game.opponent!.point.distanceTo(from)).toBeCloseTo(0)
    game.advance(next - 145, true)
    game.advance(next - 0.01, true)
    expect(game.opponent!.point.distanceTo(point)).toBeLessThan(0.001)
    const x = game.paddleX
    game.advance(next + 0.01, true)
    expect(game.phase).toBe('feed')
    expect(game.paddleX).toBeCloseTo(x)
    expect(game.ball(0)!.distanceTo(point)).toBeCloseTo(0)
    expect(game.opponent!.point.distanceTo(point)).toBeLessThan(0.001)
    expect(game.results).toHaveLength(0)
    expect(game.target).toBe(request.shot % 2 ? -0.8 : 0.8)
    launch = next
  }
  expect(game.best).toBe(18)
  expect(game.done).toBe(false)
  expect(bounce.mock.calls.map(([far]) => far)).toEqual(
    Array.from({ length: 36 }, (_, i) => Boolean(i % 2)),
  )
  expect(plan).toHaveBeenCalledTimes(18)
  expect(player).toHaveBeenCalledTimes(18)
  expect(reply).toHaveBeenCalledTimes(18)
})

test('AI return clears the net and bounces on the near half from every zone', () => {
  for (const x of [-0.8, 0.8]) {
    for (const time of [0.865, 1.07]) {
      const from = incoming(x, time)
      for (const zone of zones) {
        for (const power of [0, 1]) {
          const duration = landingTime(power, from, zone)
          const origin = outgoing(from, zone, duration, duration + 0.15)
          for (const target of [-0.8, 0.8]) {
            const cross = incoming(
              target,
              (0.6 * -origin.z) / (incoming(target, 0.6, origin).z - origin.z),
              origin,
            )
            expect(cross.z).toBeCloseTo(0)
            expect(cross.y).toBeGreaterThan(
              table.height + table.netHeight + 0.021 + 0.03,
            )
            const bounce = incoming(target, 0.6, origin)
            expect(Math.abs(bounce.x)).toBeLessThan(table.width / 2)
            expect(bounce.z).toBeGreaterThan(0)
            expect(bounce.z).toBeLessThan(table.length / 2)
            expect(bounce.y).toBeCloseTo(table.height + 0.021)
            expect(incoming(target, 0.865, origin).x).toBeCloseTo(target * 0.46)
          }
        }
      }
    }
  }
})

test('misses on either side finish one round and serve again without losing best', () => {
  const game = new Drill(0, false, (input) => ({
    ...partner(input),
    canReturn: false,
    moveX: 0,
  }))
  game.onOpponentHit = vi.fn()
  game.aim.point = zones[2]
  game.swing(2500, 80)
  game.advance(2700, true)
  const end = 1800 + game.rally!.reply!.end * 1000
  game.advance(end - 10, true)
  expect(game.phase).toBe('return')
  game.advance(end + 5, true)
  expect(game.message).toBe('对手漏接')
  expect(game.opponent!.point.x).toBe(0)
  expect(game.onOpponentHit).not.toHaveBeenCalled()
  game.advance(end + 1201, true)
  expect(game.rally?.round).toBe(2)
  expect(game.streak).toBe(0)
  expect(game.best).toBe(1)
  const launch = end + 1201 + 850
  game.swing(launch + 539, 80)
  game.advance(launch + 1250, true)
  expect(game.message).toBe('挥早了')
  expect(game.rally?.outcome).toBe('我方漏接')
  game.advance(launch + 2450, true)
  expect(game.rally?.round).toBe(3)
  expect(game.phase).toBe('ready')
  expect(game.best).toBe(1)
})

test('phone waits at serve only, keeps its next aim and restarts after signal loss', () => {
  const game = new Drill(0, true, partner)
  game.advance(1950, true)
  expect(game.phase).toBe('ready')
  game.aim.pose(1, 0, 0, false)
  game.aim.point = zones[5]
  game.swing(3000, 35)
  game.advance(3200, true)
  const next = 2300 + game.rally!.reply!.end * 1000
  game.advance(next + 180, true)
  expect(game.centering).toBe(false)
  expect(game.time).toBeCloseTo(0.18)
  expect(game.zone).toBe(zones[5])
  game.advance(next + 620, true)
  expect(game.phase).toBe('bounce')
  game.swing(next + 720, 15)
  game.advance(next + 900, true)
  expect(game.hits).toBe(2)
  expect(game.impact?.grade).toBe('Perfect')
  game.advance(next + 930, false)
  expect(game.opponent).toBeUndefined()
  game.advance(next + 4000, true)
  expect(game.phase).toBe('ready')
  expect(game.rally?.origin).toBeUndefined()
  expect(game.rally?.reply).toBeUndefined()
  expect(game.rally?.outcome).toBeUndefined()
  expect(game.rally?.shot).toBe(2)
  game.advance(next + 5000, true)
  expect(game.centering).toBe(true)
  expect(game.phase).toBe('ready')
})
