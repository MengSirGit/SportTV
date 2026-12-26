import type { Hand } from '../../shared/protocol'
import type { ShotPlacement } from './placement'

export type Vec3 = { x: number; y: number; z: number }
export type StrokeSide = 'forehand' | 'backhand' | 'unknown'
export type StrokeStyle = 'drive' | 'chop' | 'unknown'
export type ActionKind =
  | 'forehand_drive'
  | 'backhand_drive'
  | 'forehand_chop'
  | 'backhand_chop'
  | 'unknown_swing'

export type SwingSignal =
  | { type: 'swingStart'; id: string; atMs: number }
  // Visual preparation only. A stronger peak can still cancel this candidate.
  | { type: 'swingPrepared'; id: string; atMs: number; side: StrokeSide; style: StrokeStyle; strength: number; waitMs: number }
  | { type: 'swingPeak'; id: string; atMs: number; timeMs: number; rate: number; strength: number }
  | {
      type: 'swingCancelled'
      id: string
      atMs: number
      reason: 'superseded' | 'interrupted' | 'weak'
      filter?: 'acceleration' | 'roll'
    }
  | { type: 'strokeConfirmed'; id: string; atMs: number; event: StrokeEvent }

export type StrokeFeatures = {
  riseMs?: number
  angularAcceleration?: number
  rollRangeDeg?: number
  reversalCount?: number
  inclineDeg?: number
  /** 本段动作内平滑角速度幅值的峰值，单位 °/s。 */
  peakRateDegS: number
  /** 本段动作内校准坐标系线性加速度向量的最大模，单位 m/s²。 */
  peakAccelMs2: number
  /** 从超过触发前的最低活动样本到活跃段结束判定之间的时间，不含之后的确认窗口，单位 ms。 */
  durationMs: number
  /** detectedAtMs 减去峰值时刻，包含主挥拍确认窗口的等待；不是仅到活跃段结束的时间。 */
  detectionDelayMs: number
  /** 运动前半段累计速度变化的最大绝对值；不是挥拍结束时的净速度。 */
  lateralDeltaV: number
  /** 保留整段绝对值最大的有符号竖向变化，用于历史对比。 */
  verticalDeltaV: number
  verticalMinDeltaV?: number
  verticalMaxDeltaV?: number
  /** 极值时间相对平滑角速度主峰，单位 ms。 */
  verticalMinOffsetMs?: number
  verticalMaxOffsetMs?: number
  chopEvidence?: 'dominant' | 'timing'
  /** 自挥拍起点逐帧累积的带符号偏航变化，可超过 ±180°；负值为右手正手方向。 */
  yawTurnDeg: number
  /** 到达平滑角速度峰值时的累计偏航角，作为峰值时刻拍面/挥拍方向代理。 */
  peakYawDeg: number
  /** 峰值时刻的相对俯仰/横滚（校准参考系），留作后续瞄准标定的拍面特征。 */
  pitchAtPeakDeg: number
  rollAtPeakDeg: number
  /** 峰值时刻的校准后角速度向量（°/s）和去重力线性加速度向量（m/s²），用于轨迹建模。 */
  gyroAtPeak: Vec3
  accelAtPeak: Vec3
}

export type StrokeEvent = {
  type: 'stroke'
  id: string
  timeMs: number
  /** 检测完成、可用于显示或触发反馈的时刻（同一手机时间轴）。 */
  detectedAtMs: number
  kind: ActionKind
  label: string
  side: StrokeSide
  style: StrokeStyle
  hand: Hand
  /** 0..1 相对力度，仅用于游戏参数。 */
  strength: number
  /** 0..1 规则引擎对本次分类的置信度，不是统计概率。 */
  confidence: number
  features: StrokeFeatures
  /**
   * 落点意向与简化重力弹道的预测落点（placement-prior-v1 实验版）。
   * 不带来球时 timingBand=unknown；游戏可在拿到接触时刻后调用 solvePlacement(event,{timingErrorMs}) 重算。
   */
  placement?: ShotPlacement
}

export type RecognitionPhase = 'idle' | 'calibrating' | 'ready' | 'swing' | 'confirming' | 'recover'

export type LinearSource = 'direct' | 'gravity-removed' | 'none'

export type Telemetry = {
  aim?: { yaw: number; pitch: number } | null
  timeMs: number | null
  calibrated: boolean
  /** 校准参考坐标系下的去偏角速度，°/s；无有效读数时为空。 */
  gyro: Vec3 | null
  /** 去重力的校准坐标系线性加速度，m/s²。 */
  accel: Vec3 | null
  /** 原始含重力加速度，设备坐标，m/s²。 */
  gravityIncluded: Vec3 | null
  yaw: number | null
  pitch: number | null
  roll: number | null
  rateDegS: number | null
  linearSource: LinearSource
}

export type CalibrationSnapshot = {
  qRef: [number, number, number, number]
  gyroBias: Vec3
  linearBias: Vec3
  gravityRef: Vec3 | null
  mode: 'direct' | 'gravity'
  noiseMs2: number
  samples: number
}

export type FeedResult = {
  accepted: boolean
  calibrated: boolean
  justCalibrated?: boolean
  gap?: boolean
  event?: StrokeEvent
  reason?: string
}

export const ACTION_LABELS: Record<ActionKind, string> = {
  forehand_drive: '正手攻球',
  backhand_drive: '反手攻球',
  forehand_chop: '正手搓球',
  backhand_chop: '反手搓球',
  unknown_swing: '挥拍 · 未判定',
}

export const MAIN_ACTIONS: ActionKind[] = [
  'forehand_drive',
  'backhand_drive',
  'forehand_chop',
  'backhand_chop',
]

export function actionLabel(kind: ActionKind) {
  return ACTION_LABELS[kind]
}

export const PHASE_LABELS: Record<RecognitionPhase, string> = {
  idle: '未校准备',
  calibrating: '校准中',
  ready: '准备就绪',
  swing: '挥拍中',
  confirming: '主挥拍确认',
  recover: '随挥 / 恢复',
}
