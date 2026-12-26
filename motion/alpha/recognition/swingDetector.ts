import type { Hand } from '../../../shared/protocol'
import type { RecognitionSettings } from '../config'
import { solvePlacement } from '../placement'
import {
  ACTION_LABELS,
  type Vec3,
  type ActionKind,
  type StrokeEvent,
  type StrokeFeatures,
  type StrokeSide,
  type StrokeStyle,
  type SwingSignal,
} from '../types'
import { candidateRejection, hasTimedCut } from './alpha2'
import { power } from './strength'
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const clamp01 = (v: number) => clamp(v, 0, 1)
const round = (v: number, digits = 3) => Number(v.toFixed(digits))

function magnitude(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z)
}

function wrapDegrees(a: number): number {
  return ((a + 540) % 360) - 180
}

type ActivePoint = {
  t: number
  rawRate: number
  ema: number
  lin: Vec3
  gyro: Vec3
  yaw: number
  pitch: number
  roll: number
}

type ActiveStroke = {
  prev?: ActivePoint
  announced?: number
  maxSlope: number
  turns: number
  rollMin: number
  rollMax: number
  rollOffset: number

  tStart: number
  tLast: number
  lastYaw: number
  yawAccum: number
  peakRate: number
  peakRawRate: number
  peakAccel: number
  peakTime: number
  lateral: number
  lateralMax: number
  lateralMin: number
  vertical: number
  verticalMax: number
  verticalMaxAt: number
  verticalMinAt: number
  verticalMin: number
  yawExtreme: number
  peakYawDeg: number
  pitchAtPeakDeg: number
  rollAtPeakDeg: number
  gyroAtPeak: Vec3
  accelAtPeak: Vec3
  count: number
}

type DetectorPhase = 'ready' | 'swing' | 'confirming' | 'recover'

type PendingStroke = {
  event: StrokeEvent
  peakRate: number
  finishedAt: number
}

/**
 * 一次挥拍状态机。输入已校准坐标系下的角速度与线性加速度，输出单次事件。
 * - 触点：平滑角速度越过 triggerRate。
 * - 结束：越过峰值后回落，或超过 MAX_SWING_MS 兜底。
 * - 确认：先缓存候选，不立即振动；在 confirmMs 内若出现更强的后续波峰（真实的引拍/预备
 *   动作先过线，随后才是主挥拍），撤销候选并让更强的主挥拍成为新的候选，避免把引拍当成
 *   一次反向击球先报出去。只有确认窗口结束才真正输出事件。
 * - 恢复：冷却结束且速度低于重新武装门限，防止随挥被算成第二拍。
 */
export class SwingDetector {
  phase: DetectorPhase = 'ready'
  private active: ActiveStroke | null = null
  private pending: PendingStroke | null = null
  private history: ActivePoint[] = []
  private prevT = -1
  private prevEma = 0
  private lastEmitT = -Infinity
  private nextId = 1
  private readonly alpha = 0.6
  private readonly maxSwingMs = 480
  private readonly maxGapMs = 95
  private readonly confirmMs = 150
  private readonly latMin = 0.22
  private readonly yawMin = 4

  constructor(
    private sessionId: string,
    private signal?: (s: SwingSignal) => void,
    private readonly algorithm: 'alpha-1' | 'alpha-2' = 'alpha-2',
  ) {}
  private currentId = ''
  private cancel(reason: 'interrupted' | 'weak' | 'superseded', filter?: 'acceleration' | 'roll') {
    if (this.currentId)
      this.signal?.({
        type: 'swingCancelled',
        id: this.currentId,
        atMs: this.prevT,
        reason,
        ...(filter && { filter }),
      })
    this.currentId = ''
  }

  reset() {
    this.cancel('interrupted')
    this.phase = 'ready'
    this.active = null
    this.pending = null
    this.history = []
    this.prevT = -1
    this.prevEma = 0
    this.lastEmitT = -Infinity
  }

  /** 断流/姿态过旧时调用；校准保留，但绝不允许跨缺口累计动作特征。 */
  interrupt() {
    this.cancel('interrupted')
    this.active = null
    this.pending = null
    this.phase = 'ready'
    this.history = []
    this.prevT = -1
    this.lastEmitT = -Infinity
  }

  private pushHistory(p: ActivePoint) {
    this.history.push(p)
    while (this.history.length > 1 && this.history[0].t < p.t - 120) this.history.shift()
  }

  private accum(a: ActiveStroke, p: ActivePoint, prevT: number) {
    const dt = prevT < 0 ? 0 : clamp((p.t - prevT) / 1000, 0, 0.08)
    a.tLast = p.t
    a.count++
    if (a.prev && dt >= 0.004) {
      a.maxSlope = Math.max(a.maxSlope, (p.ema - a.prev.ema) / dt)
      a.rollOffset += wrapDegrees(p.roll - a.prev.roll)
      a.rollMin = Math.min(a.rollMin, a.rollOffset)
      a.rollMax = Math.max(a.rollMax, a.rollOffset)
      const b = a.prev.lin,
        c = p.lin
      if (magnitude(b) > 3 && magnitude(c) > 3 && b.x * c.x + b.y * c.y + b.z * c.z < 0) a.turns++
    }
    a.prev = p
    a.lateral += p.lin.x * dt
    a.lateralMax = Math.max(a.lateralMax, a.lateral)
    a.lateralMin = Math.min(a.lateralMin, a.lateral)
    a.vertical += p.lin.y * dt
    if (a.vertical > a.verticalMax) {
      a.verticalMax = a.vertical
      a.verticalMaxAt = p.t
    }
    if (a.vertical < a.verticalMin) {
      a.verticalMin = a.vertical
      a.verticalMinAt = p.t
    }
    // Orientation yaw wraps at ±180°. Accumulate the shortest per-frame delta instead of
    // comparing wrapped endpoints: a real swing can rotate >180° (e.g. a fast backhand),
    // and wrapping its endpoint would flip the sign and turn 反手 into 正手.
    const yd = wrapDegrees(p.yaw - a.lastYaw)
    a.yawAccum += yd
    a.lastYaw = p.yaw
    if (Math.abs(a.yawAccum) > Math.abs(a.yawExtreme)) a.yawExtreme = a.yawAccum
    if (p.ema > a.peakRate) {
      a.peakRate = p.ema
      a.peakTime = p.t
      a.peakYawDeg = a.yawAccum
      a.pitchAtPeakDeg = p.pitch
      a.rollAtPeakDeg = p.roll
      a.gyroAtPeak = { ...p.gyro }
      a.accelAtPeak = { ...p.lin }
    }
    a.peakRawRate = Math.max(a.peakRawRate, p.rawRate)
    a.peakAccel = Math.max(a.peakAccel, magnitude(p.lin))
  }

  private startFromHistory(settings: RecognitionSettings): ActiveStroke {
    const nowT = this.history[this.history.length - 1].t
    let start = this.history.length - 1
    // 回填越过触发门限前的起势：从上一次安静到最低 30% 门限的最早样本开始。
    while (start > 0 && this.history[start - 1].t >= nowT - 110) start--
    while (start < this.history.length - 1 && this.history[start].ema < settings.triggerRate * 0.3)
      start++
    const first = this.history[start]
    const a: ActiveStroke = {
      maxSlope: 0,
      turns: 0,
      rollOffset: 0,
      rollMin: 0,
      rollMax: 0,
      tStart: first.t,
      tLast: first.t,
      lastYaw: first.yaw,
      yawAccum: 0,
      peakRate: 0,
      peakRawRate: 0,
      peakAccel: 0,
      peakTime: first.t,
      lateral: 0,
      lateralMax: 0,
      lateralMin: 0,
      vertical: 0,
      verticalMax: 0,
      verticalMaxAt: first.t,
      verticalMinAt: first.t,
      verticalMin: 0,
      yawExtreme: 0,
      peakYawDeg: 0,
      pitchAtPeakDeg: 0,
      rollAtPeakDeg: 0,
      gyroAtPeak: { x: 0, y: 0, z: 0 },
      accelAtPeak: { x: 0, y: 0, z: 0 },
      count: 0,
    }
    this.accum(a, first, -1)
    for (let i = start + 1; i < this.history.length; i++)
      this.accum(a, this.history[i], this.history[i - 1].t)
    return a
  }

  step(
    t: number,
    rawGyro: Vec3,
    lin: Vec3,
    yaw: number,
    pitch: number,
    roll: number,
    settings: RecognitionSettings,
    hand: Hand,
  ): StrokeEvent | undefined {
    const rawRate = magnitude(rawGyro)
    const dt = this.prevT < 0 ? 0 : (t - this.prevT) / 1000
    if (dt > this.maxGapMs / 1000) {
      this.interrupt()
      // 当前样本重新作为滤波起点，避免把缺口后的速度误认为挥拍。
    }
    const ema =
      this.prevT < 0 || dt <= 0 ? rawRate : this.alpha * rawRate + (1 - this.alpha) * this.prevEma
    this.prevT = t
    this.prevEma = ema
    const p: ActivePoint = { t, rawRate, ema, lin, gyro: rawGyro, yaw, pitch, roll }
    this.pushHistory(p)

    if (this.pending) {
      // 引拍/预备动作也可能越过 triggerRate 并先形成一个回落的候选峰。先不出结果：
      // 若确认窗口内又出现比候选更强的运动，说明前一个峰只是引拍/过渡，丢弃它并从
      // 当前强峰重新积累主挥拍。若窗口结束仍无更强峰，才把候选确认为正式事件。
      if (ema > this.pending.peakRate) {
        this.cancel('superseded')
        this.pending = null
        this.phase = 'ready'
      } else {
        if (t - this.pending.finishedAt < this.confirmMs) return undefined
        const committedAtMs = Math.round(t)
        const event: StrokeEvent = {
          ...this.pending.event,
          detectedAtMs: committedAtMs,
          features: {
            ...this.pending.event.features,
            detectionDelayMs: committedAtMs - this.pending.event.timeMs,
          },
        }
        this.pending = null
        this.lastEmitT = t
        this.phase = 'recover'
        this.currentId = ''
        this.signal?.({ type: 'strokeConfirmed', id: event.id, atMs: t, event })
        return event
      }
    }

    if (this.phase === 'ready') {
      if (this.lastEmitT > -Infinity && t - this.lastEmitT < settings.cooldownMs) {
        this.phase = 'recover'
        return undefined
      }
      if (this.history.length >= 2 && ema >= settings.triggerRate) {
        this.active = this.startFromHistory(settings)
        this.currentId = this.sessionId + '-' + String(this.nextId++).padStart(4, '0')
        this.signal?.({ type: 'swingStart', id: this.currentId, atMs: t })
        this.phase = 'swing'
      }
      return undefined
    }

    if (this.phase === 'recover') {
      if (t - this.lastEmitT >= settings.cooldownMs && ema < settings.triggerRate * 0.65) {
        this.phase = 'ready'
      }
      return undefined
    }

    const a = this.active!
    const prev = this.history[this.history.length - 2]
    this.accum(a, p, prev?.t ?? -1)
    const release = Math.max(settings.triggerRate * 0.45, a.peakRate * 0.35)
    const fell = ema <= release && t > a.peakTime
    const tooLong = t - a.tStart >= this.maxSwingMs
    // Revisions use the same ID. A candidate is never a committed hit.
    if ((ema < a.peakRate || tooLong) && a.announced !== a.peakTime) {
      a.announced = a.peakTime
      this.signal?.({
        type: 'swingPeak',
        id: this.currentId,
        atMs: t,
        timeMs: a.peakTime,
        rate: a.peakRate,
        strength: power(a.peakRate, a.peakAccel, settings),
      })
    }
    if (!fell && !tooLong) return undefined
    // 先撤销引拍或晃动，不占用确认窗口和冷却时间，后续主峰仍能立即触发。
    const filter =
      this.algorithm === 'alpha-2' && !settings.legacyScoring && settings.candidateFilter !== false
        ? candidateRejection(a.peakAccel, a.rollMax - a.rollMin)
        : undefined
    if (filter || a.peakAccel < (settings.minPeakAccel ?? 0)) {
      this.cancel('weak', filter)
      this.active = null
      this.phase = 'ready'
      this.history = []
      return
    }

    const event = this.finish(a, t, settings, hand)
    this.active = null
    this.pending = { event, peakRate: a.peakRate, finishedAt: t }
    this.phase = 'confirming'
    this.signal?.({
      type: 'swingPrepared',
      id: event.id,
      atMs: t,
      side: event.side,
      style: event.style,
      strength: event.strength,
      waitMs: this.confirmMs,
    })
    return undefined
  }

  private finish(
    a: ActiveStroke,
    endT: number,
    settings: RecognitionSettings,
    hand: Hand,
  ): StrokeEvent {
    const rate = a.peakRate
    const accel = a.peakAccel
    const handSign = hand === 'right' ? 1 : -1
    const lateral = Math.abs(a.lateralMax) >= Math.abs(a.lateralMin) ? a.lateralMax : a.lateralMin
    const vertical =
      Math.abs(a.verticalMax) >= Math.abs(a.verticalMin) ? a.verticalMax : a.verticalMin
    const yawTurn = a.yawExtreme

    // 惯用手镜像后的偏航符号决定正反手。握持参考系中 +X 向右、+Y 向上、+Z 指向持机者；
    // 右手正手挥拍时屏幕法线由左向右转，即绕 +Y 正向旋转，后向向量 -Z 转向 -X，所以
    // yaw = atan2(front.x, -front.z) 为负；反手相反，左手再整体取反。
    // 真机数据中主挥拍阶段侧向 Δv 与偏航同号：右手正手两者均为负、右手反手均为正，左手镜像。
    // 但预备/随挥阶段侧向加速度可能反号，因此仍只把偏航方向作为正反手硬门限；
    // 侧向 Δv 与偏航同号时增加置信度，反号或过小只降低证据分，不单独决定左右手。
    const directionSign = handSign * (settings.sidePolarity === -1 ? -1 : 1)
    const yawSide = yawTurn * directionSign
    let side: StrokeSide = 'unknown'
    if (yawSide <= -this.yawMin) side = 'forehand'
    else if (yawSide >= this.yawMin) side = 'backhand'

    const strength = power(rate, accel, settings)
    const alpha2 = this.algorithm === 'alpha-2' && !settings.legacyScoring
    const minOffset = Math.round(a.verticalMinAt - a.peakTime)
    const maxOffset = Math.round(a.verticalMaxAt - a.peakTime)
    const dominant = vertical <= -settings.chopVerticalDeltaV
    const timed =
      alpha2 &&
      !dominant &&
      hasTimedCut(a.verticalMin, minOffset, maxOffset, settings.chopVerticalDeltaV)
    const style: StrokeStyle = dominant || timed ? 'chop' : 'drive'

    const kind: ActionKind =
      side === 'unknown' ? 'unknown_swing' : (`${side}_${style}` as ActionKind)

    // 只做相对强度评分；不把 IMU 读数冒充真实拍速。
    const peakConf = clamp01(
      0.3 + (0.7 * (rate - settings.triggerRate)) / (settings.triggerRate * 2.2),
    )
    const yawEvidence = clamp01(Math.abs(yawTurn) / (this.yawMin * 3))
    const lateralAlongSide =
      side === 'forehand'
        ? -lateral * directionSign
        : side === 'backhand'
          ? lateral * directionSign
          : 0
    const lateralEvidence = clamp01(lateralAlongSide / (this.latMin * 2.5))
    const sideEvidence = side === 'unknown' ? 0 : 0.65 * yawEvidence + 0.35 * lateralEvidence
    const cutDeltaV = timed ? a.verticalMin : vertical
    let styleEvidence = 0.55
    if (style === 'chop')
      styleEvidence = clamp01(0.55 + 0.45 * (-cutDeltaV / (settings.chopVerticalDeltaV * 2)))
    else
      styleEvidence =
        clamp01(0.6 + 0.4 * (vertical / (settings.chopVerticalDeltaV * 1.6))) *
        (vertical < 0 ? clamp01(1 + vertical / settings.chopVerticalDeltaV) : 1)
    const confidence =
      side === 'unknown'
        ? clamp01(0.25 * peakConf + 0.3 * styleEvidence)
        : clamp01(0.4 * peakConf + 0.3 * sideEvidence + 0.3 * styleEvidence)

    const features: StrokeFeatures = {
      riseMs: Math.round(a.peakTime - a.tStart),
      angularAcceleration: Math.round(a.maxSlope),
      rollRangeDeg: round(a.rollMax - a.rollMin, 1),
      reversalCount: a.turns,
      inclineDeg: round((Math.atan2(vertical, Math.abs(lateral)) * 180) / Math.PI, 1),
      peakRateDegS: round(rate, 1),
      peakAccelMs2: round(accel, 2),
      durationMs: Math.round(endT - a.tStart),
      detectionDelayMs: Math.round(endT - a.peakTime),
      lateralDeltaV: round(lateral, 3),
      verticalDeltaV: round(vertical, 3),
      ...(alpha2 && {
        verticalMinDeltaV: round(a.verticalMin, 3),
        verticalMaxDeltaV: round(a.verticalMax, 3),
        verticalMinOffsetMs: minOffset,
        verticalMaxOffsetMs: maxOffset,
        chopEvidence: style === 'chop' ? (timed ? 'timing' : 'dominant') : undefined,
      }),
      yawTurnDeg: round(yawTurn, 1),
      peakYawDeg: round(a.peakYawDeg, 1),
      pitchAtPeakDeg: round(a.pitchAtPeakDeg, 1),
      rollAtPeakDeg: round(a.rollAtPeakDeg, 1),
      gyroAtPeak: {
        x: round(a.gyroAtPeak.x, 1),
        y: round(a.gyroAtPeak.y, 1),
        z: round(a.gyroAtPeak.z, 1),
      },
      accelAtPeak: {
        x: round(a.accelAtPeak.x, 2),
        y: round(a.accelAtPeak.y, 2),
        z: round(a.accelAtPeak.z, 2),
      },
    }
    const event: StrokeEvent = {
      type: 'stroke',
      id: this.currentId,
      timeMs: Math.round(a.peakTime),
      detectedAtMs: Math.round(endT),
      kind,
      label: ACTION_LABELS[kind],
      side,
      style,
      hand,
      strength: round(strength, 3),
      confidence: round(confidence, 3),
      features,
    }
    event.placement = solvePlacement(event)
    return event
  }
}
