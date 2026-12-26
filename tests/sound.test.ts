import { expect, test, vi } from 'vitest'
import {
  hallImpulse,
  impactSound,
  roomSend,
  voiceRate,
} from '../game/impactSound'
import { Drill } from '../game/drill'

function energy(signal: Float32Array, from = 0) {
  let total = 0
  for (let i = from; i < signal.length; i++) total += signal[i] ** 2
  return total
}

test('hard strokes have a stronger attack and more low body after the click', () => {
  for (let i = 0; i < 12; i++) {
    const soft = impactSound('bat', 0.25, i)
    const drive = impactSound('bat', 0.55, i)
    const smash = impactSound('bat', 0.85, i)
    const tail = Math.round(voiceRate * 0.02)
    expect(energy(smash)).toBeGreaterThan(energy(drive))
    expect(energy(drive)).toBeGreaterThan(energy(soft))
    expect(energy(smash, tail) / energy(smash)).toBeGreaterThan(
      (2 * energy(soft, tail)) / energy(soft),
    )
    expect(roomSend('bat', 0.85)).toBeGreaterThan(roomSend('bat', 0.25))
  }
})

test('impacts vary, leave headroom and decay to silence', () => {
  for (const kind of ['bat', 'opponent', 'near', 'far'] as const) {
    for (const p of [0, 0.5, 1, NaN, Infinity]) {
      const s = impactSound(kind, p, 0)
      expect(s[0]).toBeCloseTo(0)
      expect(s.at(-1)).toBeCloseTo(0)
      expect(s.every((v) => Math.abs(v) < 0.85)).toBe(true)
      expect(s.some((v) => Math.abs(v) > 0.1)).toBe(true)
      expect(roomSend(kind, p)).toBeGreaterThan(0)
      expect(s[35]).not.toBe(impactSound(kind, p, 1)[35])
    }
  }
  expect(energy(impactSound('near', 0.7, 3))).toBeGreaterThan(
    energy(impactSound('far', 0.7, 3)),
  )
})

test('room reflections follow the direct sound, differ by ear and fade quickly', () => {
  for (const rate of [44100, 48000, 96000]) {
    const left = hallImpulse(rate, -1)
    const right = hallImpulse(rate, 1)
    expect(left.findIndex(Boolean)).toBeGreaterThan(rate * 0.007)
    expect(left.findIndex(Boolean)).not.toBe(right.findIndex(Boolean))
    for (const ir of [left, right]) {
      const tail = energy(ir, Math.floor(rate * 0.25))
      expect(tail).toBeGreaterThan(0)
      expect(tail).toBeLessThan(energy(ir) * 0.03)
    }
  }
})

test('opponent serve, table, table and player sound exactly once and in order', () => {
  const game = new Drill(0, false, undefined, 0, {
    match: { bestOf: 1, first: 'ai' },
  })
  const events = vi.fn()
  game.onOpponentHit = () => events('opponent')
  game.onBounce = (far) => events(far ? 'far' : 'near')
  game.onPlayerHit = () => events('player')
  for (let t = 1750; t <= 2700; t += 10) {
    if (t === 2520) game.swing(t, 80)
    game.advance(t, true)
  }
  expect(events.mock.calls.flat()).toEqual([
    'opponent',
    'far',
    'near',
    'player',
  ])
})

test('faster returns drive a stronger opponent sound without changing our power', () => {
  const levels = (['初级', '中级', '高级'] as const).map((difficulty) => {
    const game = new Drill(
      0,
      false,
      ({ interceptX }) => ({
        canReturn: true,
        target: 0.6,
        moveX: interceptX,
        reactionMs: 130,
      }),
      0,
      { difficulty },
    )
    const opponent = vi.fn()
    game.onOpponentHit = opponent
    game.swing(2550, 15)
    game.advance(2670, true)
    expect(game.impact!.power).toBeCloseTo(0.25)
    game.advance(1800 + game.rally!.reply!.end * 1000 + 5, true)
    expect(opponent).toHaveBeenCalledTimes(1)
    return opponent.mock.calls[0][0]
  })
  expect(levels[0]).toBeLessThan(levels[1])
  expect(levels[1]).toBeLessThan(levels[2])
})
