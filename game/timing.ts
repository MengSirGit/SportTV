// Timing grade for M5.5. The input is the computer-recognised swing time in
// milliseconds since the serve, on the same clock the drill uses. Whether the
// swing actually reaches the ball is still decided by game/drill.ts; this
// module only labels a time inside the existing hit window.
export const TIMING_CONFIG = {
  // Valid window, both ends inclusive. Matches drill.ts: an attempt counts
  // from bounceTime - 0.06 s (0.54 s) through deadline (0.98 s).
  windowStartMs: 540,
  windowEndMs: 980,
  // Perfect interval, both ends inclusive. Perfect has no speed bonus.
  perfectStartMs: 700,
  perfectEndMs: 820,
} as const

export type TimingGrade = 'Perfect' | 'Good' | null

export function timingGrade(swingMs: number): 'Perfect' | 'Good' | null {
  if (Number.isNaN(swingMs)) return null
  const { windowStartMs, windowEndMs, perfectStartMs, perfectEndMs } =
    TIMING_CONFIG
  // Comparisons also send ±Infinity to null and handle fractional times
  // without rounding. A grade below Perfect always means Good inside here.
  if (swingMs < windowStartMs || swingMs > windowEndMs) return null
  if (swingMs >= perfectStartMs && swingMs <= perfectEndMs) return 'Perfect'
  return 'Good'
}
