import { expect, test } from 'vitest'
import { TIMING_CONFIG, timingGrade } from '../game/timing'
import { baseFlightSeconds, powerFromPeak } from '../game/power'

type Grade = 'Perfect' | 'Good' | null

test('keeps the documented timing thresholds', () => {
  expect(TIMING_CONFIG).toEqual({
    windowStartMs: 540,
    windowEndMs: 980,
    perfectStartMs: 700,
    perfectEndMs: 820,
  })
})

test('grades the required swing times', () => {
  const cases: [number, Grade][] = [
    [0, null],
    [539, null],
    [540, 'Good'],
    [600, 'Good'],
    [699, 'Good'],
    [700, 'Perfect'],
    [760, 'Perfect'],
    [820, 'Perfect'],
    [821, 'Good'],
    [865, 'Good'],
    [980, 'Good'],
    [981, null],
    [1200, null],
  ]
  for (const [ms, grade] of cases) expect(timingGrade(ms)).toBe(grade)
})

test('handles decimal times at every boundary', () => {
  const cases: [number, Grade][] = [
    [539.999, null],
    [539.999999, null],
    [540.000001, 'Good'],
    [699.999, 'Good'],
    [699.999999, 'Good'],
    [700.000001, 'Perfect'],
    [760.5, 'Perfect'],
    [819.999999, 'Perfect'],
    [820.000001, 'Good'],
    [820.5, 'Good'],
    [979.999999, 'Good'],
    [980.000001, null],
  ]
  for (const [ms, grade] of cases) expect(timingGrade(ms)).toBe(grade)
})

test('rejects negative, non-finite and extreme inputs', () => {
  for (const ms of [
    NaN,
    Infinity,
    -Infinity,
    -Number.MAX_VALUE,
    Number.MAX_VALUE,
    -1,
    -0,
    -Number.MIN_VALUE,
    Number.MIN_VALUE,
    0.5,
  ]) {
    expect(timingGrade(ms)).toBeNull()
  }
  expect(timingGrade(-0)).toBeNull()
  expect(timingGrade(539.9999999999999)).toBeNull()
  expect(timingGrade(980.0000000000001)).toBeNull()
})

test('partitions the timeline into null → Good → Perfect → Good → null', () => {
  const changes: Grade[] = []
  for (let ms = 500; ms <= 1020; ms += 1) {
    const grade = timingGrade(ms)
    expect(['Perfect', 'Good', null]).toContain(grade)
    if (changes[changes.length - 1] !== grade) changes.push(grade)
  }
  expect(changes).toEqual([null, 'Good', 'Perfect', 'Good', null])
})

test('agrees with the configured window at quarter-millisecond steps', () => {
  const { windowStartMs, windowEndMs, perfectStartMs, perfectEndMs } =
    TIMING_CONFIG
  expect(perfectStartMs).toBeGreaterThanOrEqual(windowStartMs)
  expect(perfectEndMs).toBeLessThanOrEqual(windowEndMs)
  expect(perfectStartMs).toBeLessThanOrEqual(perfectEndMs)
  for (let ms = 530; ms <= 990; ms += 0.25) {
    const inside = ms >= windowStartMs && ms <= windowEndMs
    const perfect = ms >= perfectStartMs && ms <= perfectEndMs
    const expected = inside ? (perfect ? 'Perfect' : 'Good') : null
    expect(timingGrade(ms)).toBe(expected)
  }
})

test('is determined by swing time alone, independent of power and flight time', () => {
  const grades: [number, Grade][] = [
    [540, 'Good'],
    [699.5, 'Good'],
    [700, 'Perfect'],
    [760, 'Perfect'],
    [820, 'Perfect'],
    [820.5, 'Good'],
    [980, 'Good'],
  ]
  for (const peak of [0, 7.5, 20, 23, 26, 50, 80, 85, 150, NaN, Infinity]) {
    const power = powerFromPeak(peak)
    expect(Number.isFinite(baseFlightSeconds(power))).toBe(true)
    for (const [ms, expected] of grades) {
      expect(timingGrade(ms)).toBe(expected)
    }
  }
  // Perfect is a label only: it does not change the power-derived flight time.
  const power = powerFromPeak(80)
  const flight = baseFlightSeconds(power)
  expect(timingGrade(760)).toBe('Perfect')
  expect(baseFlightSeconds(powerFromPeak(80))).toBe(flight)
})
