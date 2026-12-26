import type { RecognitionSettings } from '../config'
const clip = (x: number) => Math.max(0, Math.min(1, x))
// Dimensionless index; keep headroom beyond the first recording session.
export function effort(rate: number, accel: number) {
  return (0.64 * rate) / 2050 + (0.36 * accel) / 190
}
export function power(rate: number, accel: number, settings: RecognitionSettings) {
  if (settings.legacyScoring) return 0.64 * clip(rate / 800) + 0.36 * clip(accel / 34)
  const x = effort(rate, accel)
  const [low, mid, high] = settings.powerAnchors ?? [0.22, 0.53, 0.9]
  // Linear segments remain strictly monotone until the final cap.
  if (x < low) return (0.24 * x) / low
  if (x < mid) return 0.24 + (0.31 * (x - low)) / (mid - low)
  return clip(0.55 + (0.35 * (x - mid)) / (high - mid))
}
