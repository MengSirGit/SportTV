import { expect, test, vi } from 'vitest'
import { Drill } from '../game/drill'
import { table } from '../game/court'
import { armDefaults } from '../motion/settings'
import { impactSound } from '../game/impactSound'

test('a fast hit filling the meter does not spend it; slow hits, misses and out balls bank it', () => {
  const game = new Drill(0)
  const hit = vi.fn()
  game.onPlayerHit = hit
  function play(i: number, ms: number, peak: number, expected: number) {
    // Leave the full 800 ms out-of-bounds marker visible before the next feed.
    const start = 1800 + i * 3050
    if (peak) game.swing(start + ms, peak)
    for (const t of [990, 1100, 1500, 2020]) game.advance(start + t, true)
    expect(game.energy).toBe(expected)
    game.advance(start + 2200, true)
  }
  play(0, 660, 80, 20)
  play(1, 740, 15, 50)
  play(2, 700, 80, 80)
  play(3, 820, 80, 100)
  expect(game.smashes).toBe(0)
  play(4, 750, 15, 100)
  play(5, 500, 80, 100)
  play(6, 750, 0, 100)
  game.aim.point = { x: 0.9, depth: 1 }
  play(7, 750, 80, 100)
  expect(game.smashes).toBe(0)
  play(8, 740, armDefaults.fast, 0)
  play(9, 740, 80, 30)
  expect(hit.mock.calls.filter(([, , smash]) => smash)).toHaveLength(1)
  expect(game.smashes).toBe(1)
  expect(game.hits).toBe(7)
  expect(game.done).toBe(true)
})

test('phone uses final peak at contact and keeps the same aim and timing grade', () => {
  const game = new Drill(0, true)
  game.energy = 100
  game.aim.pose(0, 0, 0, false)
  game.aim.point = { x: -0.52, depth: 1.15 }
  game.swing(2550, 15)
  game.aim.point = { x: 0.95, depth: 1.4 }
  game.advance(2664, true)
  expect(game.energy).toBe(100)
  game.trackPeak(2665, 35)
  game.advance(2665, true)
  expect(game.impact).toMatchObject({
    grade: 'Perfect',
    smash: true,
    band: '正常',
  })
  expect(game.bounce.point.x).toBeCloseTo(-0.52)
  expect(game.bounce.point.z).toBeCloseTo(-1.15)
  expect(game.energy).toBe(0)
  game.advance(2700, false)
  game.advance(3900, true)
  expect(game.smashes).toBe(1)
  expect(game.energy).toBe(0)
  expect(game.impact).toBeUndefined()
})

test('full energy survives interruptions and points, a fast serve spends it after the slow serve', () => {
  const game = new Drill(
    0,
    false,
    () => ({ canReturn: false, moveX: 0, reactionMs: 110, target: 0 }),
    0,
    { match: { bestOf: 3, first: 'player' } },
  )
  game.energy = 100
  game.swing(400, 80)
  game.advance(430, false)
  game.advance(900, true)
  expect(game.charged).toBe(true)
  game.swing(1000, 15)
  game.advance(3800, true)
  expect(game.match!.points.player).toBe(1)
  expect(game.charged).toBe(true)
  game.swing(4000, 80)
  game.advance(4230, true)
  expect(game.smashes).toBe(1)
  expect(game.serviceBounce?.age).toBeCloseTo(0)
  expect(game.ball()!.y).toBeCloseTo(table.height + 0.021)
  game.advance(6200, true)
  expect(game.match!.points.player).toBe(2)
  expect(game.energy).toBe(0)
})

test('smash traverses the same safe arc in less time and the opponent can still return it', () => {
  for (const depth of [0.021, 0.29, 0.65, 1.04, 1.37]) {
    const planner = vi.fn(() => ({
      canReturn: true,
      moveX: 0,
      reactionMs: 100,
      target: 0.6,
    }))
    function start(energy: number) {
      const g = new Drill(0, false, planner)
      g.energy = energy
      g.aim.point = { x: 0.55, depth }
      g.swing(2550, 120)
      g.advance(2665, true)
      return g
    }
    const normal = start(0),
      special = start(100)
    const c = normal.impact!.age - normal.bounce.age
    expect(-special.bounce.age).toBeCloseTo(c * 0.8)
    for (let i = 0; i <= 20; i++) {
      const elapsed = (c * i) / 20
      expect(
        normal
          .ball(0.865 + elapsed)!
          .distanceTo(special.ball(0.865 + elapsed * 0.8)!),
      ).toBeLessThan(1e-6)
    }
    const reply = special.rally!.reply!
    expect(reply.end - 0.865).toBeCloseTo(
      (normal.rally!.reply!.end - 0.865) * 0.8,
    )
    expect(reply.point.distanceTo(normal.rally!.reply!.point)).toBeLessThan(
      1e-6,
    )
    special.advance(1800 + reply.end * 1000 + 1, true)
    expect(special.phase).toBe('feed')
    expect(special.impact).toBeUndefined()
  }
})

test('thunder retains a bounded attack and fades before the far bounce', () => {
  const special = impactSound('smash', 0.6, 0)
  expect(special.length).toBeGreaterThan(impactSound('bat', 1, 0).length)
  expect(special.every((n) => Math.abs(n) <= 0.851)).toBe(true)
  expect(special.at(-1)).toBeCloseTo(0)
})
