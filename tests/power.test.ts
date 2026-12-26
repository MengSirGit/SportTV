import { expect, test } from 'vitest'
import {
  POWER_CONFIG,
  baseFlightSeconds,
  powerBand,
  powerFromPeak,
} from '../game/power'

type Band = '轻击' | '正常' | '重击'

// Peaks required by the M5.5 brief. 74 and 120 are added below to cover the
// top of the recorded hard-swing clips and the saturation point.
const requiredPeaks = [
  0, 5, 7.5, 10, 12, 15, 20, 23, 25.9, 26, 26.1, 30, 35, 40, 50, 60, 70, 80,
  85, 100, 150,
]

// [peak m/s², power, band, base flight seconds], rounded to 8 decimals.
const expected: [number, number, Band, number][] = [
  [0, 0, '轻击', 0.54],
  [5, 0, '轻击', 0.54],
  [7.5, 0, '轻击', 0.54],
  [10, 0.10375937, '轻击', 0.5233985],
  [12, 0.16951798, '轻击', 0.51287712],
  [15, 0.25, '轻击', 0.5],
  [20, 0.35375937, '轻击', 0.4833985],
  [23, 0.40416784, '轻击', 0.47533315],
  [25.9, 0.4469974, '轻击', 0.46848042],
  [26, 0.44838728, '轻击', 0.46825804],
  [26.1, 0.44977183, '轻击', 0.46803651],
  [30, 0.5, '正常', 0.46],
  [35, 0.55559811, '正常', 0.4511043],
  [40, 0.60375937, '正常', 0.4433985],
  [50, 0.6842414, '正常', 0.43052138],
  [60, 0.75, '重击', 0.42],
  [70, 0.80559811, '重击', 0.4111043],
  [74, 0.82564069, '重击', 0.40789749],
  [80, 0.85375937, '重击', 0.4033985],
  [85, 0.87562509, '重击', 0.39989999],
  [100, 0.9342414, '重击', 0.39052138],
  [120, 1, '重击', 0.38],
  [150, 1, '重击', 0.38],
]

test('keeps the documented tuning parameters', () => {
  expect(POWER_CONFIG).toEqual({
    swingThreshold: 7.5,
    saturationPeak: 120,
    lightBelow: 0.45,
    heavyFrom: 0.75,
    baseFlightAtZero: 0.54,
    baseFlightAtOne: 0.38,
  })
})

test('maps the required peak samples to power, band and base flight time', () => {
  for (const [peak, power, band, flight] of expected) {
    const mapped = powerFromPeak(peak)
    const seconds = baseFlightSeconds(mapped)
    expect(Number.isFinite(mapped)).toBe(true)
    expect(Number.isFinite(seconds)).toBe(true)
    expect(mapped).toBeCloseTo(power, 7)
    expect(powerBand(mapped)).toBe(band)
    expect(powerBand(power)).toBe(band)
    expect(seconds).toBeCloseTo(flight, 7)
    expect(baseFlightSeconds(power)).toBeCloseTo(flight, 7)
  }
  expect(expected.map(([peak]) => peak)).toEqual(
    expect.arrayContaining(requiredPeaks),
  )
})

test('is non-decreasing across the peak range and strictly increasing on the curve', () => {
  let previous = -1
  for (let peak = -50; peak <= 300; peak += 0.25) {
    const power = powerFromPeak(peak)
    expect(Number.isFinite(power)).toBe(true)
    expect(power).toBeGreaterThanOrEqual(0)
    expect(power).toBeLessThanOrEqual(1)
    expect(power).toBeGreaterThanOrEqual(previous)
    previous = power
  }
  // Inside (7.5, 120) the logarithmic curve has no flat spot.
  for (let peak = 7.5; peak < 120; peak += 0.25) {
    expect(powerFromPeak(peak + 0.25)).toBeGreaterThan(powerFromPeak(peak))
  }
})

test('has no step at the legacy 26 m/s² fast threshold', () => {
  let previous = powerFromPeak(25.9)
  for (let peak = 25.901; peak <= 26.1 + 1e-9; peak += 0.001) {
    const power = powerFromPeak(peak)
    expect(power).toBeGreaterThanOrEqual(previous)
    expect(power - previous).toBeLessThan(0.0001)
    previous = power
  }
  expect(powerFromPeak(25.999)).toBeLessThan(powerFromPeak(26))
  expect(powerFromPeak(26)).toBeLessThan(powerFromPeak(26.001))
  expect(powerFromPeak(26) - powerFromPeak(25.999)).toBeLessThan(0.0001)
  expect(powerFromPeak(26.001) - powerFromPeak(26)).toBeLessThan(0.0001)
})

test('handles negative, non-finite and extreme peaks', () => {
  for (const peak of [
    -Infinity,
    -Number.MAX_VALUE,
    -1000,
    -1,
    -Number.MIN_VALUE,
    -0,
  ]) {
    expect(powerFromPeak(peak)).toBe(0)
    expect(powerBand(powerFromPeak(peak))).toBe('轻击')
    expect(baseFlightSeconds(powerFromPeak(peak))).toBeCloseTo(0.54, 12)
  }
  expect(Object.is(powerFromPeak(-0), 0)).toBe(true)
  expect(Object.is(powerFromPeak(-Infinity), 0)).toBe(true)
  expect(powerFromPeak(NaN)).toBe(0)
  expect(powerBand(NaN)).toBe('轻击')
  expect(baseFlightSeconds(NaN)).toBeCloseTo(0.54, 12)
  for (const peak of [Infinity, Number.MAX_VALUE, 1e9, 150, 120]) {
    expect(powerFromPeak(peak)).toBe(1)
    expect(powerBand(powerFromPeak(peak))).toBe('重击')
    expect(baseFlightSeconds(powerFromPeak(peak))).toBeCloseTo(0.38, 12)
  }
  // Very small peaks and tiny sub-threshold noise are treated as no swing.
  expect(powerFromPeak(Number.MIN_VALUE)).toBe(0)
  expect(powerFromPeak(7.5 + 1e-9)).toBeGreaterThan(0)
  // Full power is only reached at the saturation peak, not before it.
  expect(powerFromPeak(100)).toBeLessThan(1)
  expect(powerFromPeak(119.9)).toBeLessThan(1)
  expect(powerFromPeak(120)).toBe(1)
})

test('classifies recorded light, normal and hard swings into the expected bands', () => {
  for (let peak = 20; peak <= 23; peak += 0.5) {
    expect(powerBand(powerFromPeak(peak))).toBe('轻击')
  }
  for (let peak = 30; peak < 60; peak += 0.5) {
    expect(powerBand(powerFromPeak(peak))).toBe('正常')
  }
  for (let peak = 74; peak <= 85; peak += 0.5) {
    expect(powerBand(powerFromPeak(peak))).toBe('重击')
  }
  expect(powerBand(powerFromPeak(7.5))).toBe('轻击')
  expect(powerBand(powerFromPeak(150))).toBe('重击')
  // 0.45 power is just above the legacy 26 m/s² fast threshold (≈26.12).
  expect(powerFromPeak(26)).toBeLessThan(POWER_CONFIG.lightBelow)
  expect(powerFromPeak(60)).toBe(POWER_CONFIG.heavyFrom)
})

test('powerBand boundaries are lower-band exclusive and clamp like the other functions', () => {
  const { lightBelow, heavyFrom } = POWER_CONFIG
  expect(powerBand(lightBelow - 1e-9)).toBe('轻击')
  expect(powerBand(lightBelow)).toBe('正常')
  expect(powerBand(lightBelow + 1e-9)).toBe('正常')
  expect(powerBand(heavyFrom - 1e-9)).toBe('正常')
  expect(powerBand(heavyFrom)).toBe('重击')
  expect(powerBand(heavyFrom + 1e-9)).toBe('重击')
  expect(powerBand(0)).toBe('轻击')
  expect(powerBand(0.449999)).toBe('轻击')
  expect(powerBand(0.45)).toBe('正常')
  expect(powerBand(0.749999)).toBe('正常')
  expect(powerBand(0.75)).toBe('重击')
  expect(powerBand(1)).toBe('重击')
  expect(powerBand(-1)).toBe('轻击')
  expect(powerBand(-Infinity)).toBe('轻击')
  expect(powerBand(2)).toBe('重击')
  expect(powerBand(Infinity)).toBe('重击')
  expect(powerBand(NaN)).toBe('轻击')
})

test('baseFlightSeconds decreases smoothly from 0.54 s to 0.38 s', () => {
  expect(baseFlightSeconds(0)).toBe(0.54)
  expect(baseFlightSeconds(1)).toBe(0.38)
  expect(baseFlightSeconds(0.25)).toBeCloseTo(0.5, 12)
  expect(baseFlightSeconds(0.5)).toBeCloseTo(0.46, 12)
  expect(baseFlightSeconds(0.75)).toBeCloseTo(0.42, 12)
  let previous = baseFlightSeconds(0)
  for (let power = 0.01; power <= 1 + 1e-9; power += 0.01) {
    const current = baseFlightSeconds(power)
    expect(current).toBeLessThan(previous)
    expect(current).toBeGreaterThanOrEqual(0.38)
    expect(current).toBeLessThanOrEqual(0.54)
    expect(current).toBeCloseTo(0.54 - 0.16 * power, 10)
    previous = current
  }
  // Linear in power: every interval midpoint equals the endpoint average.
  for (let power = 0; power < 1; power += 0.01) {
    expect(baseFlightSeconds(power + 0.005)).toBeCloseTo(
      (baseFlightSeconds(power) + baseFlightSeconds(power + 0.01)) / 2,
      12,
    )
  }
})

test('baseFlightSeconds clamps out-of-range and invalid power', () => {
  for (const power of [
    -Infinity,
    -Number.MAX_VALUE,
    -10,
    -1,
    -Number.MIN_VALUE,
    -0,
    NaN,
  ]) {
    const seconds = baseFlightSeconds(power)
    expect(seconds).toBeCloseTo(0.54, 12)
    expect(seconds).toBeGreaterThanOrEqual(0.38)
    expect(seconds).toBeLessThanOrEqual(0.54)
  }
  for (const power of [1 + 1e-9, 1.5, 2, 1e9, Number.MAX_VALUE, Infinity]) {
    const seconds = baseFlightSeconds(power)
    expect(seconds).toBeCloseTo(0.38, 12)
    expect(seconds).toBeGreaterThanOrEqual(0.38)
    expect(seconds).toBeLessThanOrEqual(0.54)
  }
})

test('every required sample stays in range and repeats exactly', () => {
  for (const peak of requiredPeaks) {
    const power = powerFromPeak(peak)
    const seconds = baseFlightSeconds(power)
    expect(power).toBeGreaterThanOrEqual(0)
    expect(power).toBeLessThanOrEqual(1)
    expect(seconds).toBeGreaterThanOrEqual(0.38)
    expect(seconds).toBeLessThanOrEqual(0.54)
    expect(powerFromPeak(peak)).toBe(power)
    expect(baseFlightSeconds(power)).toBe(seconds)
    expect(powerBand(power)).toBe(powerBand(power))
  }
})
