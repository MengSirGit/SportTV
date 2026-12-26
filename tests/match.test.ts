import { expect, test, vi } from 'vitest'
import { Match, type Side } from '../game/match'
import { Drill } from '../game/drill'
import { levels, opponentFor } from '../game/ai'
import type { OpponentPlanner } from '../game/opponent'
import { table } from '../game/court'

const planner =
  (canReturn: boolean): OpponentPlanner =>
  ({ interceptX }) => ({
    canReturn,
    reactionMs: 120,
    moveX: interceptX,
    target: -0.46,
  })
function point(m: Match, who: Side) {
  m.award(who === 'player' ? '对手漏接' : '我方漏接')
  m.next()
}

test('two serves each, every point after deuce and a two point margin', () => {
  const m = new Match({ bestOf: 1, first: 'ai' })
  for (let i = 0; i < 20; i++) {
    expect(m.server).toBe(i % 4 < 2 ? 'ai' : 'player')
    point(m, i % 2 ? 'ai' : 'player')
  }
  for (let i = 0; i < 4; i++) {
    expect(m.alert).toContain('平分')
    expect(m.server).toBe('ai')
    point(m, 'player')
    expect(m.alert).toBe('我方赛点')
    expect(m.server).toBe('player')
    point(m, 'ai')
    expect(m.winner).toBeUndefined()
  }
  point(m, 'ai')
  expect(m.alert).toBe('对手赛点')
  point(m, 'ai')
  expect(m.winner).toBe('ai')
  point(m, 'player')
  expect(m.history).toEqual([{ player: 14, ai: 16 }])
  expect(m.points).toEqual(m.history[0])
})

test('best of three alternates the opening server and distinguishes game and match point', () => {
  for (const sweep of [true, false]) {
    const m = new Match({ bestOf: 3, first: 'player' })
    for (const [i, side] of (sweep
      ? (['player', 'player'] as const)
      : (['player', 'ai', 'player'] as const)
    ).entries()) {
      expect(m.server).toBe(i % 2 ? 'ai' : 'player')
      expect(m.gameNumber).toBe(i + 1)
      expect(m.points).toEqual({ player: 0, ai: 0 })
      for (let j = 0; j < 10; j++) point(m, side)
      expect(m.alert).toContain(m.games[side] === 1 ? '赛点' : '局点')
      point(m, side)
    }
    expect(m.winner).toBe('player')
    expect(m.games).toEqual({ player: 2, ai: sweep ? 0 : 1 })
    expect(m.history).toHaveLength(sweep ? 2 : 3)
  }
})

test('unlimited phone serve waits for calibration, locks power and bounces on both sides', () => {
  const game = new Drill(0, true, planner(true), 0, {
    hand: 'left',
    match: { bestOf: 1, first: 'player' },
  })
  const bounce = vi.fn()
  game.onBounce = bounce
  game.advance(20000, true)
  expect(game.phase).toBe('serve')
  expect(game.paddleX).toBeLessThan(0)
  game.swing(20020, 35)
  expect(game.locked).toBe(false)
  game.aim.pose(1, 0, 0, false)
  game.aim.point = { x: 0.53, depth: 0.86 }
  game.swing(20200, 15)
  game.trackPeak(20245, 80)
  game.advance(20290, true)
  expect(game.impact?.grade).toBeNull()
  expect(game.impact?.band).toBe('重击')
  expect(game.impact!.point.x).toBeLessThan(0)
  game.advance(20431, true)
  expect(game.serviceBounce?.point.z).toBeGreaterThan(0)
  expect(game.ball(0.23)?.y).toBeCloseTo(table.height + 0.021)
  expect(game.bounce.point.z).toBeCloseTo(-0.86)
  const landing = 20431 - game.bounce.age * 1000
  game.advance(landing + 1, true)
  expect(bounce.mock.calls.map(([far]) => far)).toEqual([false, true])
  const next = 20200 + game.rally!.reply!.end * 1000
  game.advance(next + 5, true)
  expect(game.phase).toBe('feed')
  expect(game.rally?.origin).toBeDefined()
  expect(game.serviceBounce).toBeUndefined()
  game.swing(next + 720, 35)
  game.advance(next + 875, true)
  expect(game.perfects).toBe(1)
  expect(game.hits).toBe(2)
})

test('both serve arcs clear the net and land on their own side first', () => {
  const netTop = table.height + table.netHeight + 0.021
  const ai = new Drill(0, false, planner(false), 0, {
    match: { bestOf: 1, first: 'ai' },
  })
  ai.advance(1940, true)
  expect(ai.serviceBounce!.point.z).toBeLessThan(0)
  expect(ai.serviceBounce!.point.y).toBeCloseTo(table.height + 0.021)
  expect(ai.bounce.point.z).toBeGreaterThan(0)
  expect(ai.ball((0.6 * 1.47) / 2.22)!.y).toBeGreaterThan(netTop)
  for (const depth of [0.021, 0.25, 0.65, 1.37]) {
    const game = new Drill(0, false, planner(false), 0, {
      match: { bestOf: 1, first: 'player' },
    })
    game.aim.point = { x: 0.6, depth }
    game.swing(500, 100)
    game.advance(600, true)
    let low = 0.23,
      high = game.time - game.bounce.age
    for (let i = 0; i < 32; i++) {
      const t = (low + high) / 2
      if (game.ball(t)!.z > 0) low = t
      else high = t
    }
    expect(game.ball(low)!.y).toBeGreaterThan(netTop)
    expect(game.rally!.reply!.point.y).toBeGreaterThan(table.height + 0.021)
    expect(game.bounce.point.z).toBeCloseTo(-depth)
  }
})

test('serve faults and misses score once, pause replays only the unfinished point', () => {
  const game = new Drill(0, false, planner(false), 0, {
    match: { bestOf: 1, first: 'player' },
  })
  const match = game.match!
  game.aim.point = { x: 0.95, depth: 1.1 }
  game.swing(500, 15)
  game.advance(1500, true)
  expect(match.outs).toBe(1)
  game.advance(1520, true)
  game.advance(1600, false)
  game.advance(5000, true)
  expect(match.points.ai).toBe(1)
  expect(game.waitingServe).toBe(true)
  game.swing(5100, 35)
  game.advance(5200, true)
  game.advance(5300, false)
  game.advance(5400, true)
  expect(match.points).toEqual({ player: 0, ai: 1 })
  expect(game.rally?.shot).toBe(0)
  game.swing(5700, 15)
  game.advance(6900, true)
  expect(match.points).toEqual({ player: 1, ai: 1 })
  game.advance(8500, true)
  expect(game.waitingServe).toBe(false)
  expect(match.server).toBe('ai')
  game.advance(10800, true)
  expect(match.misses).toBe(1)
  expect(match.points).toEqual({ player: 1, ai: 2 })
})

test('complete three-game match runs through the live clocks and finishes only once', () => {
  const game = new Drill(0, false, planner(false), 0, {
    match: { bestOf: 3, first: 'ai' },
  })
  let now = 0
  for (let i = 0; i < 33; i++) {
    const win = i < 11 || i >= 22
    const serve = game.waitingServe
    if (!win && serve) game.aim.point = { x: 0.9, depth: 0.6 }
    if (serve || win)
      game.swing(now + (serve ? 300 : i === 0 ? 2550 : 1600), 35)
    now += 6000
    game.advance(now, true)
    expect(game.done).toBe(i === 32)
  }
  expect(game.match!.games).toEqual({ player: 2, ai: 1 })
  expect(game.match!.history).toEqual([
    { player: 11, ai: 0 },
    { player: 0, ai: 11 },
    { player: 11, ai: 0 },
  ])
  expect(game.match!.winner).toBe('player')
  expect(game.phase).toBe('done')
})

test('all difficulties preserve reception window and vary the approach time', () => {
  for (const [index, difficulty] of levels.entries()) {
    for (const ms of [540, 980]) {
      const game = new Drill(0, false, planner(true), 1, { difficulty })
      game.swing(2550, 35)
      game.advance(2700, true)
      const next = 1800 + game.rally!.reply!.end * 1000
      game.advance(next + 10, true)
      expect(game.time - game.bounce.age).toBeCloseTo([0.66, 0.6, 0.56][index])
      game.swing(next + ms, 35)
      expect(game.locked).toBe(true)
      game.advance(next + Math.max(870, ms + 95), true)
      expect(game.hits).toBe(2)
      expect(game.impact!.point.y).toBeGreaterThan(table.height)
    }
  }
})

test('same shots get harder to beat, with backhand pressure mirrored on advanced', () => {
  const stats = levels.map((difficulty) => {
    const right = opponentFor(difficulty),
      left = opponentFor(difficulty, 'left')
    let caught = 0,
      middle = 0,
      backhands = 0,
      delay = 0
    for (let seed = 0; seed < 1000; seed++) {
      const shot = {
        round: 1,
        shot: 1,
        startX: 0,
        interceptX: 0.52,
        playerReach: -0.6,
        availableMs: 600,
        power: 0.6,
        short: false,
        seed,
      }
      const r = right(shot),
        l = left(shot)
      caught += Number(r.canReturn)
      middle += Number(Math.abs(r.target) < 0.21)
      backhands += Number(l.target > 0 && r.target < 0)
      delay += r.reactionMs
      expect(Math.abs(r.target)).toBeLessThanOrEqual(0.8)
    }
    return { caught, middle, backhands, delay }
  })
  expect(stats[0].caught).toBeLessThan(stats[1].caught)
  expect(stats[1].caught).toBeLessThan(stats[2].caught)
  expect(stats[0].middle).toBeGreaterThan(600)
  expect(stats[2].backhands).toBeGreaterThan(160)
  expect(stats[2].delay).toBeLessThan(stats[1].delay)
  expect(stats[1].delay).toBeLessThan(stats[0].delay)
})
