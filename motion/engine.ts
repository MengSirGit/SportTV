import { Swing } from './swing'
import { ArmControl } from './arm'
import { Euler, Quaternion, Vector3, MathUtils } from 'three'
import {
  angles,
  fresh,
  vector,
  type Hand,
  type Sample,
} from '../shared/protocol'
import type { Base } from '../replay/tape'
import type { Settings } from './settings'
const rad = MathUtils.degToRad,
  deg = MathUtils.radToDeg
const limit = (n: number) => MathUtils.clamp(n, -1, 1)
const zAxis = new Vector3(0, 0, 1)
type RestSample = {
  t: number
  q: Quaternion
  a: Vector3 | null
  spin: number
  gyro?: Vector3
}

// One stable device-frame window for both court recognizers. Keep the
// laboratory and recorded playback on their original one-second baseline.
export type CourtGrip = {
  reference: Quaternion
  screenAngle: number
  linearBias: Vector3
  gyroBias: Vector3 | null
  noise: number
  samples: number
}
const courtWindowMs = 600

// Assess sustained movement in 100 ms bins, so tremor and short spikes
// don't invalidate an otherwise stable grip.
function unstableGrip(
  rows: RestSample[],
  bias: Vector3,
  noise: number,
  duration: number,
) {
  const bins = Array.from({ length: duration / 100 }, () => ({
    count: 0,
    sum: new Vector3(),
    spin: 0,
  }))
  for (const row of rows) {
    const bin =
      bins[Math.min(bins.length - 1, Math.floor((row.t - rows[0].t) / 100))]
    bin.count++
    if (row.a) bin.sum.add(row.a)
    bin.spin += row.spin
  }
  let variance = 0
  for (const { count, sum, spin } of bins) {
    if (!count) continue
    if (spin / count > 12) return '校准时有移动 · 请稳住手腕'
    const mean = sum.divideScalar(count)
    if (mean.length() > 0.85 || mean.distanceTo(bias) > 0.4)
      return '校准时有移动 · 请稳住前臂'
    variance += count * mean.distanceToSquared(bias)
  }
  // Retain a raw noise ceiling so violent alternating samples cannot cancel.
  if (noise > 0.45 || Math.sqrt(variance / rows.length) > 0.18)
    return '信号抖动 · 请放松握拍，手肘靠近身体'
}
function devicePose(s: Sample) {
  // Intrinsic Z-X'-Y'' in the device's fixed sensor frame.
  const o = s.orientation!
  return new Quaternion().setFromEuler(
    new Euler(rad(o.beta!), rad(o.gamma!), rad(o.alpha!), 'ZXY'),
  )
}
export function pose(s: Sample) {
  // A/B/C experiments use the displayed screen axes.
  return devicePose(s).multiply(
    new Quaternion().setFromAxisAngle(zAxis, -rad(s.screenAngle)),
  )
}
function acceleration(s: Sample, screenAngle: number) {
  return vector(s.accel)
    ? new Vector3(s.accel.x, s.accel.y, s.accel.z).applyAxisAngle(
        zAxis,
        rad(screenAngle),
      )
    : null
}

function deviceUp(q: Quaternion) {
  return zAxis.clone().applyQuaternion(q.clone().invert())
}

// Other stationary poses remain valid after the normal setup interval.
export function gripPose(s?: Sample) {
  if (!s || !fresh(s)) return
  const up = deviceUp(devicePose(s))
  if (Math.abs(up.z) > 0.5) return 'flat'
  if (Math.abs(up.y) > 0.5) return 'upright'
  return 'side'
}
export function gripHint(s?: Sample) {
  switch (gripPose(s)) {
    case 'flat':
      return '把屏幕立起来，朝左或朝右'
    case 'upright':
      return '把手机横过来，长边放平'
    case 'side':
      return '横握到位'
    default:
      return ''
  }
}
export function integrate(
  x: number,
  v: number,
  a0: number,
  a1: number,
  dt: number,
) {
  const next = v + ((a0 + a1) * dt) / 2
  return { x: x + ((v + next) * dt) / 2, v: next }
}
export class Engine {
  base: Base | null = null
  status = '请在身体中央横握手机，屏幕朝侧面，静止 1 秒'
  x = 0
  v = 0
  a: number | null = null
  meters = 0
  q = new Quaternion()
  yaw = 0
  pitch = 0
  roll = 0
  private last = -1
  private seq = -1
  private previous = new Quaternion()
  private gripToDevice = new Quaternion()
  private worldToGrip = new Quaternion()
  private upInGrip = new Vector3()
  // In a horizontal grip +X runs along the phone towards the display when
  // the lit screen faces right. Project onto gravity so a sideways turn
  // doesn't change elevation, even if the paddle was tilted at calibration.
  tipElevation(screen: 'left' | 'right') {
    const axis = new Vector3(1, 0, 0).applyQuaternion(this.q)
    const elevation = deg(Math.asin(limit(axis.dot(this.upInGrip))))
    return screen === 'right' ? elevation : -elevation
  }
  private stable: RestSample[] = []
  // The display follows the exact sensor interval accepted by calibrate().
  // A wall clock would keep counting through missing or rejected samples.
  get calibrationTargetMs() {
    return this.onGripReady && this.swing instanceof ArmControl
      ? courtWindowMs
      : 1000
  }
  get calibrationMs() {
    if (this.base) return this.calibrationTargetMs
    const first = this.stable[0]
    return first ? this.stable[this.stable.length - 1].t - first.t : 0
  }
  private begin = -1
  private direction = 0
  private brake = false
  private still = 0
  private segment = 0
  private prevA = 0
  swing: Swing | ArmControl
  constructor(
    public p: Settings,
    public hand: Hand,
    private readonly onGripReady?: (grip: CourtGrip) => void,
  ) {
    this.swing = p.mode === 'arm' ? new ArmControl(p, hand) : new Swing(p, hand)
  }
  private clearMove() {
    this.begin = -1
    this.direction = this.v = this.prevA = this.still = this.segment = 0
    this.brake = false
  }
  private calibrate(
    s: Sample,
    q: Quaternion,
    a: Vector3 | null,
    spin: number | null,
  ) {
    const start = this.stable[0]
    const arm = this.swing instanceof ArmControl
    const duration = this.calibrationTargetMs
    const quick = duration === courtWindowMs
    if (quick && !a) {
      this.stable = []
      this.status = '缺线性加速度 · 请检查手机传感器权限'
      return
    }
    const turning =
      (spin ?? 0) > (arm ? 28 : 12) ||
      (start && deg(start.q.angleTo(q)) > (4 * duration) / 1000)
    if (
      turning ||
      (a &&
        (a.length() > (arm ? 1.5 : 0.85) ||
          (!arm && start?.a && start.a.distanceTo(a) > 0.4)))
    ) {
      this.stable = []
      this.status = turning
        ? '校准时有移动 · 请稳住手腕'
        : '校准时有移动 · 请稳住前臂'
      return
    }
    if (start && !!start.a !== !!a) this.stable = []
    const r = s.rotationRate
    const gyro =
      quick && angles(r) ? new Vector3(r.beta, r.gamma, r.alpha) : undefined
    this.stable.push({ q, a, t: s.tMs, spin: spin ?? 0, gyro })
    if (
      s.tMs - this.stable[0].t < duration ||
      (quick && this.stable.length < 12)
    ) {
      this.status = '校准中 · 保持静止'
      return
    }
    const bias = new Vector3(),
      ref = this.stable[0].q.clone()
    this.stable.forEach((row, i) => {
      if (row.a) bias.add(row.a)
      ref.slerp(row.q, 1 / (i + 1))
    })
    bias.divideScalar(this.stable.length)
    const noise = Math.sqrt(
      this.stable.reduce(
        (sum, row) => sum + (row.a?.distanceToSquared(bias) ?? 0),
        0,
      ) / this.stable.length,
    )
    const retry = arm
      ? unstableGrip(this.stable, bias, noise, duration)
      : noise > 0.18
        ? '信号抖动，请重新静止'
        : undefined
    if (retry) {
      // Slide one bin on a noisy average. A turn, gap or forceful movement
      // still discards the entire window immediately.
      const cutoff = this.stable[0].t + 100
      this.stable = quick ? this.stable.filter((row) => row.t >= cutoff) : []
      this.status = retry
      return
    }
    this.base = { bias: bias.toArray(), noise, q: ref.toArray(), linear: !!a }
    let gripAngle = 0
    if (this.swing instanceof ArmControl) {
      // Project world up onto the screen and freeze that as grip +Y.
      // Either short edge can face forward, even with portrait lock on.
      // Leave a nearly flat phone in its native basis (up is ambiguous).
      const up = deviceUp(ref)
      if (Math.hypot(up.x, up.y) > 0.1) gripAngle = Math.atan2(up.x, up.y)
      this.gripToDevice.setFromAxisAngle(zAxis, -gripAngle)
    }
    if (quick && a && this.onGripReady) {
      const rates = this.stable.flatMap((row) => (row.gyro ? [row.gyro] : []))
      const gyroBias =
        rates.length >= Math.ceil(this.stable.length * 0.75)
          ? rates
              .reduce((sum, v) => sum.add(v), new Vector3())
              .divideScalar(rates.length)
          : null
      this.onGripReady({
        reference: ref.clone().multiply(this.gripToDevice),
        screenAngle: deg(gripAngle),
        linearBias: bias.clone().applyAxisAngle(zAxis, gripAngle),
        gyroBias,
        noise,
        samples: this.stable.length,
      })
    }
    this.worldToGrip.copy(ref).multiply(this.gripToDevice).invert()
    this.upInGrip.copy(zAxis).applyQuaternion(this.worldToGrip)
    this.stable = []
    this.status = a ? '校准成功' : '缺线性数据 · 仅可按朝向移动'
  }
  private move(t: number, dt: number, input: number, spin: number) {
    const threshold = Math.max(this.p.still, this.base!.noise * 1.8)
    const a = input + (this.prevA - input) * Math.pow(this.p.smooth, dt / 0.01)
    this.a = a
    if (!this.direction) {
      if (Math.abs(a) < threshold) {
        this.prevA = 0
        return
      }
      this.direction = Math.sign(a)
      this.begin = t
    }
    const before = this.segment
    const next = integrate(before, this.v, this.prevA, a, dt)
    this.v = next.v
    this.segment = next.x
    this.prevA = a
    if (this.p.mode === 'A') {
      this.meters += this.segment - before
      this.x = limit(this.x + (this.segment - before) * this.p.gain)
    }
    if (a * this.direction < -threshold && t - this.begin >= 60)
      this.brake = true
    // Coasting also has near-zero acceleration. Require braking first.
    this.still = Math.abs(a) < threshold && spin < 16 ? this.still + dt : 0
    if (this.brake && this.still >= 0.16) {
      if (
        this.p.mode === 'C' &&
        this.segment * this.direction * this.p.gain > 0.075
      ) {
        this.x = limit(
          this.x +
            this.direction *
              (Math.abs(this.segment) * this.p.gain >= 0.8 ? 1 : 0.5),
        )
      }
      this.clearMove()
    } else if (t - this.begin > 2400) {
      this.clearMove()
      this.status = '动作超时 · 检查漂移'
    }
  }
  feed(s: Sample) {
    this.swing.hit = false
    if (s.tMs <= this.last || s.seq <= this.seq) return false
    const dt = (s.tMs - this.last) / 1000,
      first = this.last < 0
    this.seq = s.seq
    this.last = s.tMs
    const gap = !first && dt > 0.1
    if (!fresh(s) || gap) {
      this.clearMove()
      this.stable = []
      this.a = null
      this.status = gap ? '采样间隔过长' : '姿态过旧或缺失'
      this.swing.interrupt()
      return false
    }
    const armMode = this.swing instanceof ArmControl
    const q = armMode ? devicePose(s) : pose(s),
      raw = acceleration(s, armMode ? 0 : s.screenAngle)
    const spin = angles(s.rotationRate)
      ? Math.hypot(
          s.rotationRate.alpha,
          s.rotationRate.beta,
          s.rotationRate.gamma,
        )
      : first
        ? null
        : deg(this.previous.angleTo(q)) / dt
    this.previous.copy(q)
    if (!this.base) {
      this.calibrate(s, q, raw, spin)
      return true
    }
    // Device vectors need one projection. For a relative rotation, also
    // express the input axes in the same grip frame as the output axes.
    const toGrip = this.worldToGrip.clone().multiply(q)
    const relative = toGrip.clone().multiply(this.gripToDevice)
    // Reduce orientation smoothing during quick arm movements only.
    const smooth =
      this.swing instanceof ArmControl
        ? this.p.smooth * (1 - MathUtils.smoothstep(spin ?? 0, 25, 130))
        : this.p.smooth
    this.q.slerp(relative, 1 - Math.pow(smooth, dt / 0.01))
    // -Z points through the back of the phone, not necessarily towards the
    // monitor. Screen-up tilt makes pitch negative for either side grip.
    // Spinning about the screen normal changes roll instead.
    const front = new Vector3(0, 0, -1).applyQuaternion(this.q)
    if (Math.hypot(front.x, front.z) > 0.05)
      this.yaw = deg(Math.atan2(front.x, -front.z))
    this.pitch = deg(Math.asin(limit(front.y)))
    this.roll = deg(new Euler().setFromQuaternion(this.q, 'YXZ').z)
    this.status = '采集中'
    const linear =
      raw && this.base.linear
        ? raw
            .sub(new Vector3().fromArray(this.base.bias))
            .applyQuaternion(toGrip)
        : null
    this.a = linear?.x ?? null
    if (this.swing instanceof ArmControl) {
      let yawRate = 0
      const r = s.rotationRate
      if (
        angles(r) &&
        s.tMs - s.orientationTMs! < 50 &&
        Math.abs(front.y) < 0.85
      ) {
        const w = new Vector3(r.beta, r.gamma, r.alpha).applyQuaternion(toGrip)
        yawRate =
          -w.y +
          (front.y * (front.x * w.x + front.z * w.z)) / (1 - front.y * front.y)
      }
      this.x = this.swing.step(s.tMs, this.yaw, linear, spin!, this.x, yawRate)
      if (!linear) this.status = '缺线性数据 · 挥拍不可用'
      return true
    }
    if (!linear) this.swing.interrupt()
    else if (
      this.swing.step(
        { t: s.tMs, x: linear.x, z: linear.z, rate: spin!, yaw: this.yaw },
        this.x,
        !!this.direction,
      )
    ) {
      this.clearMove()
      return true
    }
    if (this.p.mode === 'B') {
      this.x = limit(
        (Math.sign(this.yaw) *
          Math.max(0, Math.abs(this.yaw) - 2) *
          this.p.rotation) /
          33,
      )
    } else if (!linear) {
      this.clearMove()
      this.status = '缺线性数据 · 请切换 B'
      return false
    } else this.move(s.tMs, dt, linear.x, spin!)
    if (
      this.p.assist &&
      !this.direction &&
      this.p.mode !== 'B' &&
      Math.abs(this.a ?? Infinity) < this.p.still
    )
      this.x *= Math.exp(-dt * 0.6)
    return true
  }
}
