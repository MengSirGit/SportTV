import { Swing } from './swing'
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
export function pose(s: Sample) {
  // Intrinsic Z-X'-Y'' from Device Orientation. The screen basis is applied
  // on the right, so a raw device vector needs its inverse before projection.
  const o = s.orientation!
  return new Quaternion()
    .setFromEuler(new Euler(rad(o.beta!), rad(o.gamma!), rad(o.alpha!), 'ZXY'))
    .multiply(new Quaternion().setFromAxisAngle(zAxis, -rad(s.screenAngle)))
}
function acceleration(s: Sample) {
  return vector(s.accel)
    ? new Vector3(s.accel.x, s.accel.y, s.accel.z).applyAxisAngle(
        zAxis,
        rad(s.screenAngle),
      )
    : null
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
  status = '请在中央静止 1 秒'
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
  private stable: { t: number; q: Quaternion; a: Vector3 | null }[] = []
  private begin = -1
  private direction = 0
  private brake = false
  private still = 0
  private segment = 0
  private prevA = 0
  swing: Swing
  constructor(
    public p: Settings,
    public hand: Hand,
  ) {
    this.swing = new Swing(p, hand)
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
    if (
      (spin !== null && spin > 12) ||
      (start && deg(start.q.angleTo(q)) > 4) ||
      (a && (a.length() > 0.85 || (start?.a && start.a.distanceTo(a) > 0.4)))
    ) {
      this.stable = []
      this.status = '校准时有移动，请静止重试'
      return
    }
    if (start && !!start.a !== !!a) this.stable = []
    this.stable.push({ q, a, t: s.tMs })
    if (s.tMs - this.stable[0].t < 1000) {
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
    if (noise > 0.18) {
      this.stable = []
      this.status = '信号抖动，请重新静止'
      return
    }
    this.base = { bias: bias.toArray(), noise, q: ref.toArray(), linear: !!a }
    this.stable = []
    this.status = a ? '校准成功' : '缺线性数据 · 仅 B 可用'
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
    const q = pose(s),
      raw = acceleration(s)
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
    const relative = new Quaternion()
      .fromArray(this.base.q)
      .invert()
      .multiply(q)
    this.q.slerp(relative, 1 - Math.pow(this.p.smooth, dt / 0.01))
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
            .applyQuaternion(relative)
        : null
    this.a = linear?.x ?? null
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
