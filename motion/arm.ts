import { MathUtils, type Vector3 } from 'three'
import { Reach, type RangeGuide } from './reach'
import type { Hand } from '../shared/protocol'
import { armDefaults, type Settings } from './settings'

// The phone follows the forearm. Its relative heading is a proxy for reach.
const RETURN_TRAVEL = 2.5
const RETURN_HOLD_MS = 110
const RETURN_MIN_DEG = 8
const RECENTER_MS = 220
const RECENTER_CANCEL = 0.12
const RETURN_DRIFT_DEG = 0.8
export class ArmControl {
  phase = '准备'
  last = '—'
  speed = ''
  counts = [0, 0, 0]
  speeds = [0, 0]
  power = 0
  hit = false
  canPoint = false
  preparing = false
  origin = 0
  stroke = 0
  get verdict() {
    return this.phase === '挥拍' && this.speed === '慢挥'
      ? '挥拍中'
      : this.speed
  }
  readonly reach = new Reach()
  guide?: RangeGuide
  private candidate = -1
  private peak = 0
  private lastPeak = 0
  // Unscaled acceleration of this stroke. The lab's 0–100 display clips
  // peaks above 50 m/s² and cannot be used for continuous shot power.
  get peakMps2() {
    return this.lastPeak
  }
  private triggered = -Infinity
  private armed = true
  private quiet = -1
  private rest = -1
  private settled = true
  private positions: { t: number; x: number }[] = []
  private strokeSide = 0
  // Auto-return is a post-stroke clutch: only a completed inward movement
  // followed by a stable hold re-zeros the heading proxy. Holding a reach
  // pose, or moving outward again, never triggers it.
  private afterStroke = false
  private returning = false
  private returnPeak = 0
  private returnMin = Infinity
  private returnQuiet = -1
  private quietAngle = 0
  private assist: { from: number; since: number } | null = null

  constructor(
    private p: Settings,
    private hand: Hand,
  ) {}

  private clearRecovery() {
    this.afterStroke = this.returning = false
    this.returnPeak = 0
    this.returnMin = Infinity
    this.returnQuiet = -1
    this.assist = null
  }

  interrupt() {
    this.canPoint = false
    this.preparing = false
    this.reach.interrupt()
    this.positions = []
    this.candidate = this.quiet = this.rest = -1
    this.hit = false
    this.stroke = 0
    this.phase = '准备'
    this.clearRecovery()
  }

  step(
    t: number,
    yaw: number,
    a: Vector3 | null,
    spin: number,
    x: number,
    yawRate = 0,
  ) {
    this.hit = false
    const magnitude = a?.length() ?? 0
    // Allow a controlled turn while recovering, below the stroke thresholds.
    this.canPoint = !!a && magnitude < this.p.swing && spin < 200
    // The arm accelerates before a stroke qualifies for scoring. This is a
    // reversible hint for aiming only, never an extra shot or an earlier hit.
    this.preparing =
      !!a &&
      (magnitude >= 2.4 || (spin >= 95 && magnitude >= 1.2) || spin >= 200)
    const age = t - this.triggered
    if (this.guide) {
      this.guide.step(t, yaw)
      this.phase = '横移校准'
      this.stroke = 0
      this.candidate = -1
      this.positions = []
      this.clearRecovery()
      return this.reach.track(t, yaw, 0, this.p.rotation)
    }
    let target = this.reach.track(
      t,
      yaw,
      age < 430 || magnitude >= this.p.swing ? 0 : yawRate,
      this.p.rotation,
    )
    let output = target
    if (!this.p.assist) {
      if (this.afterStroke || this.assist) this.clearRecovery()
    } else {
      if (this.assist) {
        if (Math.abs(target) > RECENTER_CANCEL) {
          // Reaching out again always takes control back immediately.
          this.assist = null
          this.afterStroke = this.returning = false
          this.returnQuiet = -1
        } else {
          const progress = MathUtils.clamp(
            (t - this.assist.since) / RECENTER_MS,
            0,
            1,
          )
          output = this.assist.from * (1 - MathUtils.smoothstep(progress, 0, 1))
          if (progress >= 1) {
            this.assist = null
            this.afterStroke = false
            this.returnQuiet = -1
            output = 0
          }
        }
      }
      if (this.afterStroke && !this.assist) {
        const angle = Math.abs(this.reach.angle)
        if (!this.returning) {
          this.returnPeak = Math.max(this.returnPeak, angle)
          if (
            this.returnPeak >= RETURN_MIN_DEG &&
            angle <= this.returnPeak - RETURN_TRAVEL
          ) {
            this.returning = true
            this.returnMin = angle
            this.returnQuiet = -1
          }
        } else {
          this.returnMin = Math.min(this.returnMin, angle)
          if (angle > this.returnMin + RETURN_TRAVEL) {
            // The player is actively aiming again, so this stroke is not
            // followed by a resting recovery after all.
            this.afterStroke = this.returning = false
            this.returnQuiet = -1
          } else if (magnitude < 1 && spin < 30) {
            if (
              this.returnQuiet < 0 ||
              Math.abs(angle - this.quietAngle) > RETURN_DRIFT_DEG
            ) {
              this.returnQuiet = t
              this.quietAngle = angle
            }
            if (t - this.returnQuiet >= RETURN_HOLD_MS) {
              // The hand has come inward and stopped. Adopt that pose as the
              // new neutral, then glide the remaining proxy error to centre.
              this.reach.recenter()
              this.assist = { from: x, since: t }
              this.returning = this.afterStroke = false
              this.returnQuiet = -1
              this.positions = []
              target = 0
              output = x
            }
          } else this.returnQuiet = -1
        }
      }
    }
    const fastAt = this.p.fast ?? armDefaults.fast
    if (age < 320 && a) {
      // The first contact is reported immediately. Follow the acceleration
      // peak for this stroke without sending a second vibration.
      this.lastPeak = Math.max(this.lastPeak, magnitude)
      this.power = Math.min(100, Math.round(this.lastPeak * 2))
      if (this.speed === '慢挥' && this.lastPeak >= fastAt) {
        this.speed = '快挥'
        this.speeds[0]--
        this.speeds[1]++
      }
    }
    if (!this.armed && age >= 220) {
      // Reset on the trough between strokes, even when the arm is still moving.
      if (
        a &&
        magnitude < Math.max(this.p.swing, this.lastPeak * 0.45) &&
        spin < 160
      ) {
        if (this.quiet < 0) this.quiet = t
      } else this.quiet = -1
      if (this.quiet >= 0 && t - this.quiet >= 50) this.armed = true
    }
    if (!this.settled) {
      if (a && magnitude < 1 && spin < 30) {
        if (this.rest < 0) this.rest = t
        if (t - this.rest >= 100) this.settled = true
      } else this.rest = -1
    }
    const inStroke = age >= 0 && age < 430
    if (inStroke) {
      this.phase = age < 320 ? '挥拍' : '随挥'
      this.stroke = Math.sin((Math.PI * age) / 430)
    } else this.stroke = 0
    // Keep the aim history live through the stroke. Freezing this buffer was
    // what made the next stroke inherit a stale side and origin.
    this.positions.push({ t, x: output })
    while (this.positions[0].t < t - 150) this.positions.shift()
    if (inStroke) return output
    // Suppress the return arc after a hard stroke, but allow a softer shot
    // as soon as the player rests and starts another swing.
    const threshold =
      !this.settled && age < 1350
        ? Math.max(this.p.swing, this.lastPeak * 0.6)
        : this.p.swing
    if (
      this.armed &&
      age >= this.p.cooldown &&
      a &&
      magnitude >= threshold &&
      (spin >= 220 || (spin < 60 && -a.z >= threshold))
    ) {
      if (this.candidate < 0) {
        this.candidate = t
        this.strokeSide = this.positions.reduce((p, b) =>
          Math.abs(b.x) >= Math.abs(p.x) ? b : p,
        ).x
        this.peak = 0
      }
      this.peak = Math.max(this.peak, magnitude)
      this.phase = '引拍'
      const fast = this.peak >= fastAt
      const elapsed = t - this.candidate
      if (elapsed >= 35) {
        this.lastPeak = this.peak
        const fore =
          this.hand === 'right' ? this.strokeSide >= 0 : this.strokeSide <= 0
        this.last = fore ? '正手' : '反手'
        this.speed = fast ? '快挥' : '慢挥'
        this.power = Math.min(100, Math.round(this.peak * 2))
        this.counts[fore ? 0 : 1]++
        this.speeds[fast ? 1 : 0]++
        // The contact snapshot is the position actually shown when the stroke
        // was recognised. Side classification above still uses the lift-off
        // side from the continuous buffer.
        this.origin = target
        this.triggered = t
        this.candidate = this.quiet = this.rest = -1
        this.armed = this.settled = false
        this.hit = true
        this.phase = '挥拍'
        this.clearRecovery()
        this.afterStroke = this.p.assist
        this.returnPeak = Math.abs(this.reach.angle)
        return target
      }
      return output
    }
    this.candidate = -1
    this.phase = this.assist
      ? '辅助回中'
      : this.returning
        ? '回收'
        : Math.abs(target) < 0.01
          ? '准备'
          : '展开'
    return output
  }
}
