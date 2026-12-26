import { Euler, Quaternion, Vector3 } from 'three'
import { angles, fresh, vector, type Sample } from '../../../shared/protocol'
import type { CalibrationSnapshot, FeedResult, RecognitionPhase, Telemetry, Vec3 } from '../types'
import { AimFilter } from './filter'
const D2R = Math.PI / 180
const R2D = 180 / Math.PI
const G = 9.80665
const AXIS_Z = new Vector3(0, 0, 1)
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
/** W3C DeviceOrientation → 四元数；再右乘屏幕角度，抵消横屏时的设备轴旋转。 */
export function pose(s: Sample): Quaternion {
  const o = s.orientation!
  return new Quaternion()
    .setFromEuler(new Euler(o.beta! * D2R, o.gamma! * D2R, o.alpha! * D2R, 'ZXY'))
    .multiply(new Quaternion().setFromAxisAngle(AXIS_Z, -s.screenAngle * D2R))
}

function mappedGyro(s: Sample): Vec3 | null {
  if (!angles(s.rotationRate)) return null
  // DeviceMotion.rotationRate: alpha 绕 z，beta 绕 x，gamma 绕 y。
  // 转成 (x, y, z) 数值，单位仍为 °/s。
  return {
    x: s.rotationRate.beta,
    y: s.rotationRate.gamma,
    z: s.rotationRate.alpha,
  }
}

function screenAccel(s: Sample): Vector3 | null {
  if (!vector(s.accel)) return null
  return new Vector3(s.accel.x, s.accel.y, s.accel.z).applyAxisAngle(AXIS_Z, s.screenAngle * D2R)
}

function screenGravity(s: Sample): Vector3 | null {
  if (!vector(s.accelGravity)) return null
  return new Vector3(s.accelGravity.x, s.accelGravity.y, s.accelGravity.z).applyAxisAngle(
    AXIS_Z,
    s.screenAngle * D2R,
  )
}

function toVec(v: Vector3): Vec3 {
  return { x: v.x, y: v.y, z: v.z }
}

function magnitude(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z)
}

type Calibration = {
  qRef: Quaternion
  gyroBias: Vec3
  linearBias: Vec3
  gravityRef: Vec3 | null
  mode: 'direct' | 'gravity'
  noiseMs2: number
  samples: number
}

type StableSample = {
  t: number
  q: Quaternion
  gyro: Vec3
  rawLinear: Vector3 | null
  rawGravity: Vector3 | null
}

export class SensorPipeline {
  constructor(private readonly calibrationMs = 1000) {}
  private aim = new AimFilter()
  phase: RecognitionPhase = 'idle'
  status = '等待手机启用体感'
  calibrated = false
  telemetry: Telemetry = {
    timeMs: null,
    calibrated: false,
    gyro: null,
    accel: null,
    gravityIncluded: null,
    yaw: null,
    pitch: null,
    roll: null,
    rateDegS: null,
    linearSource: 'none',
  }
  private calibration: Calibration | null = null
  private stable: StableSample[] = []
  private lastT = -1
  private lastSeq = -1

  restoreCalibration(c: CalibrationSnapshot) {
    const unit =
      Array.isArray(c?.qRef) &&
      c.qRef.length === 4 &&
      c.qRef.every(Number.isFinite) &&
      Math.abs(Math.hypot(...c.qRef) - 1) < 0.01
    if (
      !unit ||
      !vector(c.gyroBias) ||
      !vector(c.linearBias) ||
      !['direct', 'gravity'].includes(c.mode) ||
      (c.mode === 'gravity' && !vector(c.gravityRef)) ||
      !Number.isFinite(c.noiseMs2) ||
      !Number.isInteger(c.samples) ||
      c.samples < 12
    )
      throw new Error('录制的校准快照不完整')
    this.beginCalibration()
    this.calibration = {
      ...c,
      gyroBias: { ...c.gyroBias },
      linearBias: { ...c.linearBias },
      gravityRef: c.mode === 'gravity' ? { ...c.gravityRef! } : null,
      qRef: new Quaternion(...c.qRef).normalize(),
    }
    this.calibrated = true
    this.phase = 'ready'
    this.status = '已恢复录制校准'
  }
  /** 重新开始一次静止校准；清空识别状态、上一动作与采样去重游标。 */
  beginCalibration() {
    this.calibrated = false
    this.calibration = null
    this.stable = []
    this.lastT = -1
    this.lastSeq = -1
    this.phase = 'calibrating'
    this.status = '校准中 · 保持静止约 1 秒'
    this.telemetry = {
      ...this.telemetry,
      calibrated: false,
      accel: null,
      yaw: null,
      pitch: null,
      roll: null,
      timeMs: null,
      rateDegS: null,
      gyro: null,
    }
    this.aim.reset()
    this.telemetry.aim = null
  }

  calibrationSnapshot(): CalibrationSnapshot | null {
    const c = this.calibration
    if (!c) return null
    return {
      qRef: c.qRef.toArray() as [number, number, number, number],
      gyroBias: { ...c.gyroBias },
      linearBias: { ...c.linearBias },
      gravityRef: c.gravityRef ? { ...c.gravityRef } : null,
      mode: c.mode,
      noiseMs2: c.noiseMs2,
      samples: c.samples,
    }
  }

  private baseTelemetry(
    s: Sample,
    gyro: Vec3 | null,
    linearSource: Telemetry['linearSource'],
  ): Telemetry {
    return {
      timeMs: s.tMs,
      calibrated: false,
      gyro,
      accel: null,
      gravityIncluded: vector(s.accelGravity)
        ? { x: s.accelGravity.x, y: s.accelGravity.y, z: s.accelGravity.z }
        : null,
      yaw: null,
      pitch: null,
      roll: null,
      rateDegS: gyro ? magnitude(gyro) : null,
      linearSource,
    }
  }

  private finishCalibration(): boolean {
    const rows = this.stable
    const first = rows[0]
    // 平均四元数：先把符号统一到第一行，避免 q 与 -q 相互抵消。
    let sx = 0,
      sy = 0,
      sz = 0,
      sw = 0
    for (const r of rows) {
      const q = first.q.dot(r.q) < 0 ? new Quaternion(-r.q.x, -r.q.y, -r.q.z, -r.q.w) : r.q
      sx += q.x
      sy += q.y
      sz += q.z
      sw += q.w
    }
    const qNorm = Math.hypot(sx, sy, sz, sw)
    if (qNorm < 1e-8) return false
    const qRef = new Quaternion(sx / qNorm, sy / qNorm, sz / qNorm, sw / qNorm)
    const gyroBias = { x: 0, y: 0, z: 0 }
    const linearBias = { x: 0, y: 0, z: 0 }
    const gravSum = new Vector3()
    const mode = first.rawLinear ? 'direct' : 'gravity'
    const refs: { qRel: Quaternion; lin: Vector3 | null; grav: Vector3 | null }[] = []
    for (const r of rows) {
      gyroBias.x += r.gyro.x
      gyroBias.y += r.gyro.y
      gyroBias.z += r.gyro.z
      const rel = qRef.clone().invert().multiply(r.q)
      const lin = r.rawLinear?.clone().applyQuaternion(rel) ?? null
      const grav = r.rawGravity?.clone().applyQuaternion(rel) ?? null
      refs.push({ qRel: rel, lin, grav })
    }
    gyroBias.x /= rows.length
    gyroBias.y /= rows.length
    gyroBias.z /= rows.length
    let residual = 0
    if (mode === 'direct') {
      for (const r of refs)
        if (r.lin) {
          linearBias.x += r.lin.x
          linearBias.y += r.lin.y
          linearBias.z += r.lin.z
        }
      linearBias.x /= rows.length
      linearBias.y /= rows.length
      linearBias.z /= rows.length
      for (const r of refs)
        residual +=
          ((r.lin?.x ?? linearBias.x) - linearBias.x) ** 2 +
          ((r.lin?.y ?? linearBias.y) - linearBias.y) ** 2 +
          ((r.lin?.z ?? linearBias.z) - linearBias.z) ** 2
    } else {
      for (const r of refs) if (r.grav) gravSum.add(r.grav)
      gravSum.divideScalar(rows.length)
      for (const r of refs) residual += r.grav?.distanceToSquared(gravSum) ?? 0
    }
    const noiseMs2 = Math.sqrt(residual / rows.length)
    if (noiseMs2 > (mode === 'direct' ? 0.18 : 0.35)) return false
    this.calibration = {
      qRef,
      gyroBias,
      linearBias,
      gravityRef: mode === 'gravity' ? toVec(gravSum) : null,
      mode,
      noiseMs2,
      samples: rows.length,
    }
    this.calibrated = true
    this.stable = []
    this.aim.reset()
    this.phase = 'ready'
    this.status = `校准成功 · 采集中 · ${mode === 'direct' ? '线性加速度直读' : '含重力数据去重力'}`
    return true
  }

  private calibrating(s: Sample, q: Quaternion, rawGyro: Vec3): FeedResult {
    const rawLinear = screenAccel(s)
    const rawGrav = screenGravity(s)
    const mode = rawLinear ? 'direct' : rawGrav ? 'gravity' : 'none'
    if (mode === 'none') {
      this.stable = []
      this.status = '等待加速度信号'
      return { accepted: true, calibrated: false }
    }
    if (this.stable.length && !!this.stable[0].rawLinear !== (mode === 'direct')) this.stable = []
    const speed = magnitude(rawGyro)
    const first = this.stable[0]
    let moved = speed > 12
    if (first) {
      moved ||= first.q.angleTo(q) * R2D > 4
      if (mode === 'direct' && rawLinear && first.rawLinear)
        moved ||= rawLinear.length() > 0.9 || rawLinear.distanceTo(first.rawLinear) > 0.45
      if (mode === 'gravity' && rawGrav) moved ||= Math.abs(rawGrav.length() - G) > 1.2
    } else if (mode === 'gravity' && rawGrav) {
      moved = Math.abs(rawGrav.length() - G) > 1.2 || moved
    }
    if (moved) {
      this.stable = []
      this.status = '检测到移动 · 请静止保持约 1 秒'
      return { accepted: true, calibrated: false }
    }
    this.stable.push({ t: s.tMs, q, gyro: rawGyro, rawLinear, rawGravity: rawGrav })
    const elapsed = s.tMs - this.stable[0].t
    if (elapsed >= this.calibrationMs && this.stable.length >= 12) {
      const ok = this.finishCalibration()
      if (!ok) {
        this.stable = []
        this.status = '信号抖动过大 · 请重新静止校准'
        return { accepted: true, calibrated: false }
      }
      return { accepted: true, calibrated: true, justCalibrated: true }
    }
    this.status = `校准中 · 保持静止 ${Math.min(100, Math.round((elapsed / this.calibrationMs) * 100))}%`
    return { accepted: true, calibrated: false }
  }

  /**
   * 喂入一帧手机数据。只接受时间戳和序号严格递增的样本。
   * 这是纯状态机；同样的输入序列在回放中会产生同样的动作事件。
   */
  feed(s: Sample): FeedResult {
    if (s.tMs <= this.lastT || s.seq <= this.lastSeq)
      return { accepted: false, calibrated: this.calibrated, reason: '样本乱序或重复' }
    const gap = this.lastT >= 0 && s.tMs - this.lastT > 100
    if (gap) {
      this.stable = []
      this.aim.reset()
    }
    this.lastT = s.tMs
    this.lastSeq = s.seq
    const rawGyro = mappedGyro(s)
    const source: Telemetry['linearSource'] = vector(s.accel)
      ? 'direct'
      : vector(s.accelGravity)
        ? 'gravity-removed'
        : 'none'
    const raw = this.baseTelemetry(s, rawGyro, source)
    if (!rawGyro || !fresh(s) || (!vector(s.accel) && !vector(s.accelGravity))) {
      this.stable = []
      if (this.calibrated) {
        this.aim.reset()
        this.phase = 'ready'
        this.status = '姿态或六轴信号过旧 · 已中断本次挥拍'
      }
      // 陈旧/不完整数据不能继续当作有效读数展示。
      this.telemetry = { ...raw, gyro: null, rateDegS: null }
      return { accepted: true, calibrated: this.calibrated, gap, reason: '信号缺失或姿态过旧' }
    }
    const q = pose(s)
    if (!this.calibrated || this.phase === 'calibrating' || this.phase === 'idle') {
      if (this.phase !== 'calibrating') {
        // 未显式开始校准的样本只更新实时读数，不偷偷建立基线。
        this.telemetry = raw
        return { accepted: true, calibrated: false, gap }
      }
      const result = this.calibrating(s, q, rawGyro)
      this.telemetry = { ...raw, calibrated: this.calibrated }
      return { ...result, gap }
    }
    const c = this.calibration!
    const rel = c.qRef.clone().invert().multiply(q)
    const correctedGyro = new Vector3(
      rawGyro.x - c.gyroBias.x,
      rawGyro.y - c.gyroBias.y,
      rawGyro.z - c.gyroBias.z,
    )
    // Gyro bias is measured in device coordinates. Apply the same screen transform as acceleration.
    const gyroRef = correctedGyro.applyAxisAngle(AXIS_Z, s.screenAngle * D2R).applyQuaternion(rel)
    const input = c.mode === 'direct' ? screenAccel(s) : screenGravity(s)
    const bias = c.mode === 'direct' ? c.linearBias : c.gravityRef
    const lin =
      input && bias ? input.applyQuaternion(rel).sub(new Vector3(bias.x, bias.y, bias.z)) : null
    const front = new Vector3(0, 0, -1).applyQuaternion(rel)
    const yaw = Math.atan2(front.x, -front.z) * R2D
    const pitch = Math.asin(clamp(front.y, -1, 1)) * R2D
    const roll = new Euler().setFromQuaternion(rel, 'YXZ').z * R2D
    this.telemetry = {
      timeMs: s.tMs,
      calibrated: true,
      gyro: toVec(gyroRef),
      accel: lin ? toVec(lin) : null,
      gravityIncluded: raw.gravityIncluded,
      yaw,
      pitch,
      roll,
      rateDegS: gyroRef.length(),
      aim: lin ? this.aim.step(s.tMs, yaw, pitch, gyroRef.length()) : null,
      linearSource: lin ? (c.mode === 'direct' ? 'direct' : 'gravity-removed') : 'none',
    }
    if (!lin) {
      this.aim.reset()
      this.phase = 'ready'
      this.status = '缺少线性加速度读数 · 等待恢复'
      return { accepted: true, calibrated: true, gap, reason: '缺少加速度' }
    }
    if (gap) {
      this.status = '采样间断 · 已重置挥拍状态'
    }
    return { accepted: true, calibrated: true, gap }
  }
}
