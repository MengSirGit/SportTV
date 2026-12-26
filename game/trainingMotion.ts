import type { CourtGrip } from '../motion/engine'
import type { Hand, Sample } from '../shared/protocol'
import { MotionRecognizer } from '../motion/alpha/recognizer'
import type { StrokeEvent, SwingSignal } from '../motion/alpha/types'
import { LinkStats } from '../motion/alpha/sensor/linkStats'
import { timingGrade, TIMING_CONFIG } from './timing'
import { table } from './court'
import type { Drill, TrainingShot } from './drill'
import type { Placement } from './aim'
import { powerFromPeak } from './power'

export type MotionTuning = { sensitivity: number; gain: number; trim: number }
export const defaults: MotionTuning = { sensitivity: 1, gain: 1, trim: 0 }
export const perfectCenter =
  (TIMING_CONFIG.perfectStartMs + TIMING_CONFIG.perfectEndMs) / 2
const bound = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b))
type Reading = {
  ball: number
  label: string
  ms: number
  power: number
  direction: string
  aim: Placement
}
type AlphaReading = Reading & {
  delay: number
  rawPower: number
  accepted: boolean
  controlling: boolean
}
type Candidate = {
  id: string
  start: number
  offset: number
  tuning: MotionTuning
}

// Only the incoming ball, corrected timing and stroke type choose the target.
// Keep raw orientation and legacy pointing out of this interface.
export function projectShot(
  event: Pick<StrokeEvent, 'hand' | 'side' | 'style' | 'strength'>,
  peakMs: number,
  launch: number,
  contactX: number,
  tuning: MotionTuning,
): TrainingShot | undefined {
  if (event.side === 'unknown' || event.style === 'unknown') return
  const error = peakMs - launch - perfectCenter
  const hand = event.hand === 'right' ? 1 : -1
  const drive = event.style === 'drive'
  // Straight through the contact point within ±30 ms. Smoothly approach
  // the chosen corner, reaching full width at ±120 ms by default.
  const u = bound(((Math.abs(error) - 30) * tuning.sensitivity) / 90, 0, 1)
  const blend = u * u * (3 - 2 * u)
  const corner =
    Math.sign(error) * hand * (table.width / 2) * (drive ? 0.88 : 0.68)
  return {
    peakMs,
    style: event.style,
    side: event.side,
    power: bound(event.strength * tuning.gain, 0, 1),
    aim: {
      x: contactX + (corner - contactX) * blend,
      depth: drive ? 1.05 : 0.4,
    },
  }
}

export class TrainingMotion {
  private preferAlpha = true
  missingGyro = false
  get enabled() {
    return this.preferAlpha && !this.missingGyro
  }
  tuning = { ...defaults }
  legacy?: Reading
  alpha?: AlphaReading
  note = ''
  clock = new LinkStats()
  engine = new MotionRecognizer({ onSignal: (s) => this.signal(s) })
  private game?: Drill
  private number = 0
  private candidate?: Candidate
  private now = 0
  private receivedOffset = 0
  private gripAngle?: number
  private syncAt = -Infinity
  constructor() {
    this.engine.beginCalibration()
  }

  reset(hand: Hand) {
    this.clear()
    this.engine.setHand(hand)
    this.engine.beginCalibration()
    this.gripAngle = undefined
    this.missingGyro = false
    this.clock = new LinkStats()
    this.syncAt = -Infinity
  }
  sync(sent: number, phone: number, received: number) {
    if (received < sent || received - sent > 1000 || !Number.isFinite(phone))
      return
    this.clock.sync(sent, phone, received)
    this.syncAt = received
  }
  get synced() {
    return (
      this.now - this.syncAt < 4000 &&
      this.clock.offset !== null &&
      Math.abs(this.clock.offset - this.receivedOffset) < 250
    )
  }
  private clear() {
    this.interrupt()
    this.legacy = undefined
    this.alpha = undefined
    this.note = ''
  }
  interrupt() {
    this.game?.cancelMotion()
    this.candidate = undefined
    if (this.engine.calibrated) this.engine.interrupt()
  }
  attach(game?: Drill) {
    if (game?.rally || game?.done) game = undefined
    if (this.game === game && this.number === (game?.number ?? 0)) return
    if (game !== this.game) this.clear()
    else this.interrupt()
    this.game = game
    if (game) game.autoPlacement = this.enabled
    this.number = game?.number ?? 0
    this.note = ''
  }
  switchTo(enabled: boolean) {
    if (this.enabled === enabled) return
    this.interrupt()
    this.preferAlpha = enabled
    if (this.game) this.game.autoPlacement = this.enabled
    this.note = '切换后从下一次起拍生效'
  }

  useGrip({
    reference,
    screenAngle,
    linearBias,
    gyroBias,
    noise,
    samples,
  }: CourtGrip) {
    this.missingGyro = !gyroBias
    if (this.game) this.game.autoPlacement = this.enabled
    if (!gyroBias) return
    // The court already expressed the reference and linear bias in grip axes.
    // The sensor pipeline expects the gyro bias in native device axes.
    this.gripAngle = screenAngle
    this.engine.restoreCalibration({
      qRef: reference.toArray(),
      linearBias,
      gyroBias,
      noiseMs2: noise,
      samples,
      mode: 'direct',
      gravityRef: null,
    })
  }

  feed(s: Sample, now: number) {
    if (!this.engine.calibrated) return
    this.now = now
    this.receivedOffset = now - s.tMs
    this.engine.feed(
      this.gripAngle === undefined ? s : { ...s, screenAngle: this.gripAngle },
    )
  }
  recordLegacy(now: number, label: string, peak: number) {
    const g = this.game
    if (!g || g.paused || g.done || (g.result && !this.enabled)) return
    const ms = now - g.feedStartMs
    if (ms < 0 || ms > 1220) return
    this.legacy = {
      ball: g.number,
      label,
      ms,
      power: powerFromPeak(peak),
      direction: g.trainingDirection(g.aim.point),
      aim: { ...g.aim.point },
    }
  }
  trackLegacy(now: number, peak: number) {
    const last = this.legacy,
      g = this.game
    if (!last || !g || last.ball !== g.number) return
    const contact = Math.max(865, last.ms + 90)
    if (now - g.feedStartMs <= contact)
      last.power = Math.max(last.power, powerFromPeak(peak))
  }

  private signal(s: SwingSignal) {
    const g = this.game
    if (!g || g.paused || g.done || g.number !== this.number) return
    if (s.type === 'swingStart') {
      const offset = this.synced ? this.clock.offset! : this.receivedOffset
      const start = s.atMs + offset
      if (
        start < g.feedStartMs ||
        start > g.feedStartMs + 1220 ||
        (this.enabled && (g.result || g.locked))
      )
        return
      this.candidate = {
        id: s.id,
        start,
        offset,
        tuning: { ...this.tuning },
      }
      this.note = '起拍'
      if (this.enabled) g.previewMotion(start)
      return
    }
    const c = this.candidate
    if (!c || s.id !== c.id) return
    if (s.type === 'swingCancelled') {
      this.candidate = undefined
      if (this.enabled) g.cancelMotion()
      this.note =
        s.reason === 'weak'
          ? '已过滤弱动作'
          : s.reason === 'superseded'
            ? '已排除引拍'
            : '已中断'
      return
    }
    if(s.type==='swingPrepared'){
      if(this.enabled && s.side!=='unknown' && s.style!=='unknown'){
        g.prepareStroke(this.now,s.waitMs,{
          side:s.side, style:s.style, power:bound(s.strength*c.tuning.gain,0,1)
        })
      }
      return
    }
    const peakMs =
      (s.type === 'swingPeak' ? s.timeMs : s.event.timeMs) +
      c.offset +
      c.tuning.trim
    const ms = peakMs - g.feedStartMs
    if (s.type === 'swingPeak') {
      this.note = timingGrade(ms)
        ? '峰值在窗口内 · 待确认'
        : '峰值在窗口外 · 待确认'
      if (this.enabled) g.previewMotion(c.start, peakMs)
      return
    }
    this.candidate = undefined
    const event = s.event
    const shot = projectShot(
      event,
      peakMs,
      g.feedStartMs,
      g.trainingContactX,
      c.tuning,
    )
    if (!shot) {
      if(this.enabled)g.cancelMotion()
      this.note = '动作未判定 · 不击球'
      return
    }
    const accepted = this.enabled && g.confirmMotion(this.now, shot)
    this.alpha = {
      ball: g.number,
      label: event.label,
      ms,
      power: shot.power,
      direction: g.trainingDirection(shot.aim),
      aim: shot.aim,
      delay: event.features.detectionDelayMs,
      rawPower: event.strength,
      accepted,
      controlling: this.enabled,
    }
    this.note = !this.enabled
      ? '仅对照'
      : accepted
        ? '已提交'
        : timingGrade(ms)
          ? '本球已结束或锁定'
          : '峰值在窗口外'
  }
}
