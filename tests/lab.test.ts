import { test, expect } from 'vitest'
import { Lab } from '../display/lab'
import { simulated } from '../replay/sim'
import { analyze } from '../motion/compare'
import { defaults } from '../motion/settings'
import { decode } from '../replay/tape'

test('guide stamps actions in sample time with no assistance', () => {
  const l = new Lab()
  l.change({ ...defaults })
  l.receive({ type: 'resume', hand: 'right', device: 'synthetic test only' })
  l.record(1)
  const still = simulated(2).samples
  const move = simulated().samples.slice(130, 210)
  for (const s of still.slice(0, 1300)) {
    const i = s.seq
    if (i >= 400 && i < 480) s.accel = move[i - 400].accel
    if (i >= 1080 && i < 1160)
      s.accel = { x: -move[i - 1080].accel!.x!, y: 0, z: 0 }
    l.receive(s)
  }
  expect(l.recording).toBe(false)
  const data = decode(JSON.stringify(l.data))
  const r = analyze(data, defaults)
  expect(r.holdMs).toBe(5000)
  expect(r.side).toBeCloseTo(0.6)
  expect(r.home).toBeCloseTo(0)
})
test('noisy acceleration residual produces measurable error without recentering', () => {
  const data = simulated(7)
  const a = analyze(data, defaults),
    c = analyze(data, { ...defaults, mode: 'C' })
  console.log('residual', a.side, a.home, c.side, c.home)
  expect(a.home).toBeGreaterThan(0.05)
  expect(c.home).toBe(0)
})
test('motion during calibration rejected and feedback isolated in replay', () => {
  const l = new Lab()
  l.receive({ type: 'resume', hand: 'right', device: 'test' })
  const data = simulated(4)
  for (const s of data.samples.slice(0, 120))
    l.receive({ ...s, accel: { x: 2, y: 0, z: 0 } })
  expect(l.engine.base).toBeNull()
  l.play(data)
  l.receive(data.samples[0])
  expect(l.last).toBe(-1)
})
