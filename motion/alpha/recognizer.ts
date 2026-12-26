import type { Hand, Sample } from '../../shared/protocol'
import { DEFAULT_SETTINGS, normalizeSettings, type RecognitionSettings } from './config'
import type { CalibrationSnapshot, FeedResult, StrokeEvent, Telemetry, SwingSignal } from './types'
import { SwingDetector } from './recognition/swingDetector'
import { SensorPipeline } from './sensor/pipeline'
export { pose } from './sensor/pipeline'

export type MotionRecognizerOptions = {
  hand?: Hand
  settings?: Partial<RecognitionSettings>
  sessionId?: string
  calibrationMs?: number
  /** 仅离线对照需要指定旧版。 */
  algorithm?: 'alpha-1' | 'alpha-2'
  onSignal?: (signal: SwingSignal) => void
}

/**
 * 可直接嵌入游戏的识别入口：输入带时间戳的原始 Sample，输出单次 StrokeEvent。
 * 不依赖 React、Node 或 DOM；校准与规则推理都在类内完成。
 */
export class MotionRecognizer {
  hand: Hand
  settings: RecognitionSettings

  private sensor: SensorPipeline
  get phase() {
    return this.sensor.phase
  }
  get status() {
    return this.sensor.status
  }
  get calibrated() {
    return this.sensor.calibrated
  }
  get telemetry() {
    return this.sensor.telemetry
  }
  calibrationSnapshot() {
    return this.sensor.calibrationSnapshot()
  }
  beginCalibration() {
    this.detector.reset()
    this.sensor.beginCalibration()
  }
  restoreCalibration(c: CalibrationSnapshot) {
    this.detector.reset()
    this.sensor.restoreCalibration(c)
  }
  interrupt() {
    this.detector.interrupt()
    if (this.calibrated) this.sensor.phase = 'ready'
    else if (this.phase === 'calibrating') this.sensor.beginCalibration()
  }
  private readonly detector: SwingDetector

  constructor(options: MotionRecognizerOptions | Hand = {}) {
    const opt = typeof options === 'string' ? { hand: options } : options
    this.sensor = new SensorPipeline(opt.calibrationMs === 2000 ? 2000 : 1000)
    this.hand = opt.hand ?? 'right'
    this.settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...(opt.settings ?? {}) })
    this.detector = new SwingDetector(
      opt.sessionId ?? 'stroke-' + Math.random().toString(36).slice(2, 8),
      opt.onSignal,
      opt.algorithm,
    )
  }

  updateSettings(input: Partial<RecognitionSettings>) {
    this.settings = normalizeSettings({ ...this.settings, ...input })
    this.detector.reset()
    if (this.calibrated) {
      this.sensor.phase = 'ready'
      this.sensor.status = '参数已更新 · 规则状态已重置'
    }
  }

  setHand(hand: Hand) {
    this.hand = hand
    this.detector.reset()
    if (this.calibrated) this.sensor.phase = 'ready'
  }

  feed(s: Sample): FeedResult {
    const result = this.sensor.feed(s)
    if (!result.accepted) return result
    if (result.gap || result.reason) this.detector.interrupt()
    const { gyro, accel, yaw, pitch, roll } = this.telemetry
    if (!result.calibrated || !gyro || !accel || yaw === null || pitch === null || roll === null)
      return result
    const event = this.detector.step(s.tMs, gyro, accel, yaw, pitch, roll, this.settings, this.hand)
    const gap = result.gap
    this.sensor.phase = this.detector.phase
    if (!event) {
      if (!gap)
        this.sensor.status =
          this.phase === 'ready'
            ? '等待挥拍'
            : this.phase === 'swing'
              ? '检测到挥拍 · 正在判断'
              : this.phase === 'confirming'
                ? '主挥拍确认中 · 正在排除引拍候选'
                : '随挥 / 恢复 · 暂不重复计数'
    } else {
      this.sensor.status = `识别完成 · ${event.label}`
    }
    return { accepted: true, calibrated: true, gap, event }
  }
}

export type { CalibrationSnapshot, FeedResult, StrokeEvent, Telemetry }
