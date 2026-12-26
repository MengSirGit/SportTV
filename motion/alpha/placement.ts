import type { Hand } from '../../shared/protocol'
import type { StrokeEvent, StrokeSide, StrokeStyle, Vec3 } from './types'

/**
 * 落点试验版规则（placement-prior-v1）。
 *
 * 重要边界：真机上还没有“瞄准方向/落点”人工标签，因此这里的 aimX 只是可解释的初始先验，
 * calibrated=false。IMU 无法直接测量球的真实落点；真正的物理落点由游戏根据出球速度、旋转、
 * 阻力/重力计算。本模块提供：
 *   1) 击球后由挥拍轨迹估计的落点意向（左/中/右、前/中/深）；
 *   2) 由意向生成击球初速，再用简化重力弹道积分得到的预测落点。
 * 后续必须采集“实际瞄准/实际落点”标签来拟合系数并替换这里的先验。
 */

export type PlacementDirection = 'left' | 'center' | 'right'
export type PlacementDepth = 'short' | 'mid' | 'deep'
export type TimingBand = 'unknown' | 'on_time' | 'early' | 'late' | 'too_early' | 'too_late'

export type PlacementOptions = {
  /**
   * 与来球/接触时刻对齐后的时机误差：contactTimeMs - swingPeakTimeMs。
   * 正数=挥拍峰值早于接触（early），负数=晚于接触（late）；未接入来球时不传或为 null。
   */
  timingErrorMs?: number | null
}

export type PlacementIntent = {
  source: 'imu_prior_v1'
  /** 规则系数未用真机瞄准/落点标签拟合。 */
  calibrated: false
  /** 球员视角的横向意向：-1=左侧，0=中路，+1=右侧。 */
  aimX: number
  /** 纵向意向：0=近网前场，1=对方底线深区。 */
  aimDepth: number
  direction: PlacementDirection
  depth: PlacementDepth
  zone: `${PlacementDirection}_${PlacementDepth}`
  timingBand: TimingBand
  timingErrorMs: number | null
  /** 规则证据分，不是命中概率，也不等同于动作分类置信度。 */
  confidence: number
  basis: {
    hand: Hand
    side: StrokeSide
    style: StrokeStyle
    strength: number
    peakYawDeg: number
    yawTurnDeg: number
  }
}

export type CourtModel = {
  /** 国际乒联标准球台尺寸（米）。 */
  halfWidth: number
  halfLength: number
  netHeight: number
  ballRadius: number
  gravity: number
  /** 弧圈击球位置（球心），z<0 为己方半场，网在 z=0。 */
  hitX: number
  hitY: number
  hitZ: number
}

export const TABLE_COURT: CourtModel = {
  halfWidth: 0.7625,
  halfLength: 1.37,
  netHeight: 0.1525,
  ballRadius: 0.02,
  gravity: 9.80665,
  hitX: 0,
  hitY: 0.34,
  hitZ: -1.15,
}

export type ShotLaunch = {
  model: 'arcade-launch-v1'
  /** 初始速度（m/s），坐标系 x 向右、y 向上、z 向对方场地。 */
  velocity: Vec3
  speedMs: number
  /** 从击球到落台的标称飞行时间。 */
  flightTimeMs: number
  /** 由落点意向映射的标称目标（米）。 */
  targetX: number
  targetZ: number
}

export type PredictedLanding = {
  model: 'gravity-ballistic-v1'
  x: number
  z: number
  /** 击球后到第一次落台的时间，ms。 */
  timeMs: number
  inBounds: boolean
  /** 过网时球心高于网顶的余量；负值表示下网。 */
  netClearanceM: number | null
  apexHeightM: number
}

export type ShotPlacement = {
  model: 'placement-prior-v1'
  intent: PlacementIntent
  launch: ShotLaunch
  landing: PredictedLanding
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const round = (v: number, digits = 3) => Number(v.toFixed(digits))

/** 时机分档：+30…+90 ms 为稍早，-90…-30 ms 为稍晚；超出 ±90 ms 视为过早/过晚。 */
export const PLACEMENT_TIMING = {
  onTimeMs: 30,
  windowMs: 90,
} as const

export function classifyTiming(timingErrorMs?: number | null): {
  band: TimingBand
  timingErrorMs: number | null
} {
  if (timingErrorMs === null || timingErrorMs === undefined || !Number.isFinite(timingErrorMs))
    return { band: 'unknown', timingErrorMs: null }
  const e = Math.round(timingErrorMs)
  const abs = Math.abs(e)
  if (abs <= PLACEMENT_TIMING.onTimeMs) return { band: 'on_time', timingErrorMs: e }
  if (e > 0)
    return {
      band: e <= PLACEMENT_TIMING.windowMs ? 'early' : 'too_early',
      timingErrorMs: e,
    }
  return {
    band: -e <= PLACEMENT_TIMING.windowMs ? 'late' : 'too_late',
    timingErrorMs: e,
  }
}

/**
 * 计算落点意向。无来球时机时只用挥拍轨迹先验；传入 timingErrorMs 后按 ACE 式可观察规则加入：
 * 时机正好→近中线，稍早→持拍手对侧，稍晚→持拍手侧；左手镜像。
 */
export function computePlacementIntent(
  event: StrokeEvent,
  options: PlacementOptions = {},
): PlacementIntent {
  const handSign = event.hand === 'right' ? 1 : -1
  const yawAim = clamp(event.features.peakYawDeg / 120, -1, 1)
  const { band, timingErrorMs } = classifyTiming(options.timingErrorMs)
  let aimX = 0.85 * yawAim

  if(timingErrorMs!==null){
    // Keep the feedback bands, but vary aim smoothly across both boundaries.
    const u=clamp((Math.abs(timingErrorMs)-14)/70,0,1)
    const blend=u*u*(3-2*u)
    aimX=0.12*yawAim*(1-blend)-Math.sign(timingErrorMs)*handSign*blend
  }
  aimX = round(clamp(aimX, -1, 1), 3)

  const baseDepth: Record<StrokeStyle, number> = {
    drive: 0.68,
    chop: 0.3,
    unknown: 0.5,
  }
  const aimDepth = round(
    clamp(baseDepth[event.style] + (event.strength - 0.5) * 0.28, 0.12, 0.98),
    3,
  )
  const direction: PlacementDirection = aimX <= -0.3 ? 'left' : aimX >= 0.3 ? 'right' : 'center'
  const depth: PlacementDepth = aimDepth < 0.45 ? 'short' : aimDepth >= 0.8 ? 'deep' : 'mid'

  // 仅表示方向规则证据强弱：未接入来球时机时故意保持较低；过早/过晚降为低可信。
  const timingConfidence: Record<TimingBand, number> = {
    unknown: 0.3,
    on_time: 0.65,
    early: 0.55,
    late: 0.55,
    too_early: 0.15,
    too_late: 0.15,
  }
  const confidence = round(
    clamp(timingConfidence[band] + clamp(event.confidence, 0, 1) * 0.15, 0.05, 0.8),
    3,
  )

  return {
    source: 'imu_prior_v1',
    calibrated: false,
    aimX,
    aimDepth,
    direction,
    depth,
    zone: `${direction}_${depth}`,
    timingBand: band,
    timingErrorMs,
    confidence,
    basis: {
      hand: event.hand,
      side: event.side,
      style: event.style,
      strength: event.strength,
      peakYawDeg: event.features.peakYawDeg,
      yawTurnDeg: event.features.yawTurnDeg,
    },
  }
}

/**
 * 数值积分简化弹道（只含重力，无空气阻力/旋转/弹跳）。保留独立函数便于以后替换为
 * 带阻力、马格努斯力和落台弹跳的物理模型，而不改变落点意向接口。
 */
export function predictLanding(
  start: Vec3,
  velocity: Vec3,
  court: CourtModel = TABLE_COURT,
): PredictedLanding {
  const dt = 0.0005
  let { x, y, z } = start
  let { x: vx, y: vy, z: vz } = velocity
  let t = 0
  let netClearanceM: number | null = null
  let apexHeightM = y
  while (t < 3) {
    const prev = { x, y, z, t }
    vy -= court.gravity * dt
    x += vx * dt
    y += vy * dt
    z += vz * dt
    t += dt
    apexHeightM = Math.max(apexHeightM, y)
    if (netClearanceM === null && prev.z < 0 && z >= 0) {
      const f = (0 - prev.z) / (z - prev.z)
      netClearanceM = prev.y + (y - prev.y) * f - (court.netHeight + court.ballRadius)
    }
    if (t > dt && y <= court.ballRadius && vy < 0) {
      const f = (prev.y - court.ballRadius) / (prev.y - y)
      const bx = prev.x + (x - prev.x) * f
      const bz = prev.z + (z - prev.z) * f
      const bt = prev.t + (t - prev.t) * f
      const inBounds =
        bz >= 0 &&
        bz <= court.halfLength - court.ballRadius &&
        Math.abs(bx) <= court.halfWidth - court.ballRadius &&
        netClearanceM !== null &&
        netClearanceM >= 0
      return {
        model: 'gravity-ballistic-v1',
        x: round(bx),
        z: round(bz),
        timeMs: Math.round(bt * 1000),
        inBounds,
        netClearanceM: netClearanceM === null ? null : round(netClearanceM),
        apexHeightM: round(apexHeightM),
      }
    }
  }
  // 3 秒仍未落台：返回当前位置，inBounds=false，不伪装成有效落点。
  return {
    model: 'gravity-ballistic-v1',
    x: round(x),
    z: round(z),
    timeMs: 3000,
    inBounds: false,
    netClearanceM: netClearanceM === null ? null : round(netClearanceM),
    apexHeightM: round(apexHeightM),
  }
}

/**
 * 先把归一化意向映射到对方台面的标称目标，再反解出球初速，最后用弹道积分预测第一次落台。
 * 这是一套街机式“意图→出球”映射，不代表从手机 IMU 直接测得了物理出球参数。
 */
export function solvePlacement(
  event: StrokeEvent,
  options: PlacementOptions = {},
  court: CourtModel = TABLE_COURT,
): ShotPlacement {
  const intent = computePlacementIntent(event, options)
  // 留出球半径与边线余量，aimX=±1 仍落在台内；正 x 为球员右侧。
  const targetX = intent.aimX * (court.halfWidth - court.ballRadius) * 0.94
  // 近网留 0.18 m，最深处靠近对方底线但不出台。
  const farMargin = 0.18
  const targetZ =
    farMargin + intent.aimDepth * (court.halfLength - court.ballRadius - farMargin)
  const targetY = court.ballRadius

  const baseFlightMs: Record<StrokeStyle, number> = {
    drive: 390,
    chop: 480,
    unknown: 400,
  }
  // 相对力度越大，球越快、留空时间越短；只作为游戏化参数。
  const flightFactor = 1.12 - 0.24 * clamp(event.strength, 0, 1)
  const flightTimeS = (baseFlightMs[event.style] * flightFactor) / 1000

  const start: Vec3 = { x: court.hitX, y: court.hitY, z: court.hitZ }
  const vx = (targetX - start.x) / flightTimeS
  const vz = (targetZ - start.z) / flightTimeS
  const vy =
    (targetY - start.y + 0.5 * court.gravity * flightTimeS * flightTimeS) / flightTimeS
  const velocity: Vec3 = { x: vx, y: vy, z: vz }
  const flightTimeMs = Math.round(flightTimeS * 1000)
  const launch: ShotLaunch = {
    model: 'arcade-launch-v1',
    velocity: { x: round(vx), y: round(vy), z: round(vz) },
    speedMs: round(Math.hypot(vx, vy, vz)),
    flightTimeMs,
    targetX: round(targetX),
    targetZ: round(targetZ),
  }
  return {
    model: 'placement-prior-v1',
    intent,
    launch,
    landing: predictLanding(start, velocity, court),
  }
}
