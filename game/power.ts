// Continuous stroke power for M5.5. Pure functions: the game decides when a
// peak is sampled and which samples belong to the stroke; this module only
// maps an already-measured linear acceleration peak (m/s²).
export const POWER_CONFIG = {
  // Peaks at or below this give no power. Keep in sync with the default
  // start-swing threshold in motion/settings.ts (armDefaults.swing).
  swingThreshold: 7.5,
  // Peak that reaches full power. Recorded hard swings (74–85 m/s²) stay
  // below this, so they keep headroom instead of saturating early.
  saturationPeak: 120,
  // Band edges in continuous power. Feedback only; never used for speed.
  lightBelow: 0.45,
  heavyFrom: 0.75,
  // Base return flight time at power 0 and power 1, in seconds.
  baseFlightAtZero: 0.54,
  baseFlightAtOne: 0.38,
} as const

export type PowerBand = '轻击' | '正常' | '重击'

function unitPower(power: number): number {
  // NaN carries no usable measurement: treat it as no power. ±Infinity
  // clamp to the nearest end of the range.
  if (Number.isNaN(power)) return 0
  return Math.min(1, Math.max(0, power))
}

export function powerFromPeak(peakMps2: number): number {
  if (Number.isNaN(peakMps2)) return 0
  const { swingThreshold, saturationPeak } = POWER_CONFIG
  const peak = Math.min(saturationPeak, Math.max(swingThreshold, peakMps2))
  // Logarithmic curve: equal ratios of peak acceleration give equal steps in
  // power. Compared with a linear ramp it spreads the everyday 15–50 m/s²
  // range and keeps recorded hard swings below full power. The legacy fast
  // threshold of 26 m/s² is not a special case, so there is no step there.
  return (
    Math.log(peak / swingThreshold) /
    Math.log(saturationPeak / swingThreshold)
  )
}

// Linear interpolation between the legacy slow (0.54 s) and fast (0.38 s)
// flight times. The trajectory code still raises this to the net-safe
// minimum for the chosen landing zone.
export function baseFlightSeconds(power: number): number {
  const p = unitPower(power)
  const { baseFlightAtZero, baseFlightAtOne } = POWER_CONFIG
  return baseFlightAtZero * (1 - p) + baseFlightAtOne * p
}

// Presentation bands over continuous power. A lower band excludes its upper
// edge, so 0.45 → 正常 and 0.75 → 重击. Invalid/out-of-range values follow
// the same normalisation as baseFlightSeconds (NaN → 0, ±Infinity clamp).
export function powerBand(power: number): '轻击' | '正常' | '重击' {
  const p = unitPower(power)
  if (p < POWER_CONFIG.lightBelow) return '轻击'
  if (p < POWER_CONFIG.heavyFrom) return '正常'
  return '重击'
}
