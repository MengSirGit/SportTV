import { MathUtils } from 'three'

export type ReachRange = { left: number; right: number }
export const defaultRange: ReachRange = { left: 50, right: 50 }
export const validLimit = (angle: number) =>
  Number.isFinite(angle) && angle >= 18 && angle <= 110
const deadZone = 2.6

// Mouse/manual play uses this short ease while the paddle is driven by a click.
// Arm mode keeps its live reach target during the visual swing instead.
export function followThrough(origin: number, target: number, ageMs: number) {
  return MathUtils.lerp(origin, target, MathUtils.smoothstep(ageMs, 120, 180))
}

export class Reach {
  range = defaultRange
  private heading = 0
  private center = 0
  private last = -Infinity
  private direction = 0

  get angle() {
    return this.heading - this.center
  }

  interrupt() {
    this.last = -Infinity
    this.direction = 0
  }

  // Treat the current heading as the new neutral. The raw heading keeps
  // unwrapping across ±180°; only the offset used for reach changes.
  recenter() {
    this.center = this.heading
    this.direction = 0
  }

  track(t: number, yaw: number, rate: number, gain: number) {
    // Unwrap the heading across ±180° during a backswing.
    const delta = MathUtils.euclideanModulo(yaw - this.heading + 180, 360) - 180
    this.heading += delta
    const dt = t - this.last
    this.last = t
    // Require agreement with a recent change in heading. Do not extrapolate
    // an isolated gyro spike, a reversal, or a stale sensor reading.
    if (dt > 60 || dt <= 0 || Math.abs(rate) < 30 || delta * rate < 0)
      this.direction = 0
    else if (Math.abs(delta) > 0.12) this.direction = Math.sign(delta)
    const lead =
      this.direction * rate > 0
        ? MathUtils.clamp(rate * 0.022, -3, 3) *
          MathUtils.smoothstep(Math.abs(rate), 30, 95)
        : 0
    const angle = this.angle + lead
    const limit = angle < 0 ? this.range.left : this.range.right
    return (
      Math.sign(angle) *
      MathUtils.clamp(
        ((Math.abs(angle) - deadZone) * gain) / (limit - deadZone),
        0,
        1,
      )
    )
  }
}

// Use sensor timestamps so that a paused controller cannot complete a step.
export class RangeGuide {
  result?: ReachRange
  stage = 0
  progress = 0
  right = 0
  left = 0
  private min = Infinity
  private max = -Infinity
  private sum = 0
  private count = 0
  private last = -Infinity
  private since = -1

  step(t: number, yaw: number) {
    if (t <= this.last || this.stage === 4) return
    const angle = this.stage === 2 ? -yaw : yaw
    const valid =
      this.stage === 0 || this.stage === 3
        ? Math.abs(yaw) <= 6
        : validLimit(angle)
    if (
      !valid ||
      t - this.last > 120 ||
      Math.max(angle, this.max) - Math.min(angle, this.min) > 3
    ) {
      this.since = -1
      this.progress = 0
    }
    this.last = t
    if (!valid) return
    if (this.since < 0) {
      this.since = t
      this.min = this.max = angle
      this.sum = this.count = 0
    }
    this.sum += angle
    this.count++
    this.min = Math.min(this.min, angle)
    this.max = Math.max(this.max, angle)
    this.progress = (t - this.since) / 550
    if (this.progress < 1) return
    const limit = Math.round(this.sum / this.count)
    if (this.stage === 1) this.right = limit
    if (this.stage === 2) this.left = limit
    this.progress = 0
    this.since = -1
    this.stage++
    if (this.stage === 4) {
      this.result = { left: this.left, right: this.right }
      return this.result
    }
  }
}
