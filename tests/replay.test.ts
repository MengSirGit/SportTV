import { expect, test } from 'vitest'
import { Replay, decode } from '../replay/tape'
import { simulated } from '../replay/sim'
test('roundtrip, preserve relative timestamps and gaps', () => {
  for (const kind of [0, 5]) {
    const t = decode(JSON.stringify(simulated(kind)))
    const r = new Replay(t),
      seen: number[] = [],
      events: string[] = []
    let done = false
    do {
      done = r.advance(
        r.index ? 17 : 0,
        (s) => {
          expect(r.elapsed - s.tMs).toBeLessThan(17)
          seen.push(s.tMs)
        },
        (e) => events.push(e.name),
      )
    } while (!done)
    expect(seen).toEqual(t.samples.map((s) => s.tMs))
    expect(events).toEqual(t.events.map((e) => e.name))
  }
})
test('reject broken, unordered or wrong fields', () => {
  for (const raw of [
    '{',
    '{}',
    JSON.stringify(simulated().samples),
    JSON.stringify(simulated()).replace('"tMs":10,', '"tMs":0,'),
  ])
    expect(() => decode(raw)).toThrow()
})
