import { Engine, gripPose, type CourtGrip } from '../motion/engine'
import { link, type Invite } from '../shared/link'
import { Rates } from '../shared/rates'
import {
  angles,
  vector,
  fresh,
  type Hand,
  type DepthControl,
  isDepthControl,
  type Control,
  type Sample,
} from '../shared/protocol'
import { armDefaults, type Settings } from '../motion/settings'
import { mark, Replay, tape, type Tape, type Mark } from '../replay/tape'
import { armDemo, simulated } from '../replay/sim'
import { reportConnection } from '../shared/perf'
export type Point = { t: number; a: number | null; x: number; v: number }
export const gripPreparationMs = 1500
export class Lab {
  // A game can take over feedback when a recognized stroke needs ball contact.
  onStroke?: (now: number) => boolean
  // A court can share the validated baseline with the training recognizer.
  onGripReady?: (grip: CourtGrip) => void
  onMotionSample?: (sample: Sample, now: number) => void
  onMotionReset?: (hand: Hand) => void
  onClockSync?: (sent: number, phone: number, received: number) => void
  onPose?: (sample: Sample, now: number) => void
  invite?: Invite
  paired = false
  active = false
  source: '真机' | '模拟' | '回放' = '真机'
  params: Settings = { ...armDefaults }
  hand: Hand = 'right'
  depthControl: DepthControl = 'face'
  device = ''
  notice = '等待手机连接'
  error = ''
  conn?: ReturnType<typeof link>
  rates = new Rates()
  rtt: number | null = null
  fps = 0
  stalePoseCount = 0
  disconnectCount = 0
  reconnectCount = 0
  calibrationCount = 0
  private offline = false
  private wasStalePose = false
  last = -1
  lastValid = -1
  lastPing = -1
  data?: Tape
  recording = false
  player?: Replay
  playing = false
  sim = 0
  history: Point[] = []
  sample?: Sample
  paused = false
  engine = new Engine(this.params, this.hand)
  prompt = ''
  guide = 0
  private stage = 0
  private since = -1
  private gripUntil = 0
  gripMs = 0
  retry = ''
  private readyAt = -Infinity
  get calibrating() {
    return (
      this.source === '真机' && this.paired && this.active && !this.engine.base
    )
  }
  get justCalibrated() {
    return (
      this.active &&
      !!this.engine.base?.linear &&
      performance.now() - this.readyAt < 1600
    )
  }
  get lost() {
    return (
      (this.source === '真机' ? this.active : this.playing) &&
      this.lastValid >= 0 &&
      performance.now() - this.lastValid > 500
    )
  }
  get message() {
    return this.lost
      ? '断流 · 球拍已冻结'
      : this.player &&
          !this.playing &&
          this.player.index < this.player.data.samples.length
        ? '回放已暂停'
        : this.notice === '采集中' && this.justCalibrated
          ? '校准成功 · 保持同一握法'
          : this.notice
  }
  start() {
    let tvCode = ''
    try {
      const query = new URLSearchParams(location.search)
      const hash = location.hash.startsWith('#tv=')
        ? decodeURIComponent(location.hash.slice(4))
        : ''
      tvCode = query.get('tv') || hash
      if (tvCode) {
        query.delete('tv')
        const rest = query.toString()
        history.replaceState(
          {},
          '',
          location.pathname + (rest ? '?' + rest : ''),
        )
      }
    } catch {
      /* Malformed URL: treat as the ordinary local display. */
    }
    this.conn = link('display', (m) => this.receive(m), tvCode)
    let frames = 0,
      prev = performance.now(),
      last = prev
    const tick = (now: number) => {
      frames++
      if (now - prev >= 1000) {
        this.fps = Math.round((frames * 1000) / (now - prev))
        frames = 0
        prev = now
        if (this.paired) {
          this.lastPing = performance.now()
          this.conn?.send({ type: 'ping', tMs: this.lastPing })
        }
        const [motion, orientation] = this.rates.read(now)
        if (this.recording && this.data) {
          this.data.stats.push({
            fps: this.fps,
            motion,
            orientation,
            rtt: this.rtt,
          })
        }
        reportConnection({
          loopFps: this.fps,
          motionHz: motion,
          orientationHz: orientation,
          rttMs: this.rtt,
          stalePoses: this.stalePoseCount,
          disconnects: this.disconnectCount,
          reconnects: this.reconnectCount,
          lost: this.lost,
          paired: this.paired,
          active: this.active,
          source: this.source,
        })
      }
      if (this.playing && this.player) {
        const done = this.player.advance(
          this.player.index ? now - last : 0,
          (s) => {
            if (!this.paused) this.feed(s, now)
          },
          (e) => {
            if (e.name === 'calibrate' || e.name === 'resume') {
              this.reset()
              this.paused = false
            }
            if (e.name === 'pause') this.paused = true
          },
        )
        if (done) {
          this.playing = false
          this.notice = '播放结束'
        }
      }
      last = now
      id = requestAnimationFrame(tick)
    }
    let id = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(id)
      this.conn?.close()
      reportConnection(null)
    }
  }
  receive(m: any) {
    const wasOnline = this.paired || this.active || !!this.invite
    if (m.type === 'invite') {
      this.invite = m
      if (this.offline) {
        this.reconnectCount++
        this.offline = false
      }
    }
    if (m.type === 'paired') {
      this.paired = true
      this.invite = undefined
      this.active = false
      if (this.offline) {
        this.reconnectCount++
        this.offline = false
      }
      if (this.source === '真机') this.notice = '等待手机启用体感'
    }
    if (['offline', 'expired'].includes(m.type)) {
      if (wasOnline && !this.offline) {
        this.disconnectCount++
        this.offline = true
      }
      this.active = this.paired = false
      this.rtt = null
      this.invite = undefined
      if (this.source === '真机') {
        this.stop()
        this.notice = '已掉线 · 重连后重新校准'
      }
    }
    if (m.type === 'pong' && m.tMs === this.lastPing) {
      const received = performance.now()
      this.rtt = received - m.tMs
      if (Number.isFinite(m.phoneMs))
        this.onClockSync?.(m.tMs, m.phoneMs, received)
    }
    if (['pause', 'offline', 'expired'].includes(m.type))
      this.onMotionReset?.(this.hand)
    if (m.type === 'resume') {
      if (this.source === '真机') this.error = ''
      this.active = true
      this.hand = m.hand
      this.depthControl = isDepthControl(m.depthControl)
        ? m.depthControl
        : 'face'
      this.device = m.device
    }
    if (m.type === 'pause') this.active = false
    if (this.source !== '真机') return
    if (m.type === 'error') this.error = m.message
    if (m.type === 'pause') {
      this.stop()
      this.notice = '已暂停'
    }
    if (m.type === 'resume' || m.type === 'calibrate') {
      if (this.recording && this.data) mark(this.data, m.type, m.tMs)
      this.reset()
      // A phone button may be pressed with the screen facing the player.
      // Give them time to take their grip before accepting a baseline.
      if (Number.isFinite(m.tMs)) {
        this.gripMs = gripPreparationMs
        this.gripUntil = m.tMs + this.gripMs
        this.notice = '请横握手机，屏幕朝侧面'
      }
    }
    if (m.type === 'sample' && this.active) {
      const now = performance.now()
      const stale = !!m.orientation && !fresh(m)
      if (stale && !this.wasStalePose) this.stalePoseCount++
      this.wasStalePose = stale
      this.gripMs = Math.max(0, this.gripUntil - m.tMs)
      // A ready landscape grip can skip the remainder of the setup grace
      // period. Preserve the full grace period for other poses and recordings.
      if (
        this.gripMs > 0 &&
        this.onGripReady &&
        !this.recording &&
        this.gripMs <= gripPreparationMs - 200 &&
        gripPose(m) === 'side'
      ) {
        this.gripUntil = this.gripMs = 0
      }
      if (this.gripMs > 0) {
        // Count live signal health, but keep the setup motion out of the
        // recording so the exact same samples calibrate during playback.
        this.observe(m, now)
        return
      }
      if (this.recording && this.data) {
        this.data.samples.push(m)
        if (this.data.samples.length >= 60000) {
          this.stop()
          this.error = '已达 60000 帧，请导出录制'
        }
      }
      this.feed(m, now)
    }
  }
  reset() {
    this.onMotionReset?.(this.hand)
    this.gripUntil = this.gripMs = 0
    this.wasStalePose = false
    this.retry = ''
    this.readyAt = -Infinity
    this.last = -1
    this.lastValid = performance.now()
    this.notice = '等待稳定信号'
    this.history = []
    this.sample = undefined
    this.rates = new Rates()
    this.stage = 0
    this.since = -1
    this.prompt = ''
    this.engine = new Engine(
      this.params,
      this.source === '真机' ? this.hand : this.data!.hand,
      this.source === '真机' && !this.recording ? this.onGripReady : undefined,
    )
  }
  private observe(s: Sample, now: number) {
    this.last = now
    this.sample = s
    this.rates.add(s, now)
    if (
      fresh(s) &&
      (vector(s.accel) || vector(s.accelGravity) || angles(s.rotationRate))
    )
      this.lastValid = now
  }
  feed(s: Sample, now: number) {
    if (this.guide && this.sample && s.tMs - this.sample.tMs > 500) {
      this.stop()
      this.error = '向导因断流中止，请导出后重试'
    }
    this.observe(s, now)
    const e = this.engine,
      calibrated = !!e.base,
      old = this.notice
    const accepted = e.feed(s)
    this.notice = e.status
    if (this.source === '真机') {
      if (!e.base && /移动|抖动|间隔过长|姿态过旧|缺线性/.test(e.status))
        this.retry = e.status.split('，')[0]
      if (e.base?.linear) this.onMotionSample?.(s, now)
      if (accepted && calibrated && e.a !== null) this.onPose?.(s, now)
      if (!calibrated && e.base) {
        this.retry = ''
        this.readyAt = now
        this.calibrationCount++
        this.conn?.send({ type: 'ready', tMs: s.tMs })
        if (this.recording && this.data) {
          this.data.baseline = e.base
          mark(this.data, 'ready', s.tMs)
        }
      }
      if (old !== this.notice && /移动|抖动|缺线性/.test(this.notice))
        this.conn?.send({ type: 'error', tMs: s.tMs, message: this.notice })
      if (e.swing.hit && !this.onStroke?.(now)) {
        this.vibrate(s.tMs)
      }
    }
    if (this.guide && e.base && this.recording) this.advanceGuide(s.tMs)
    this.history.push({ t: s.tMs, x: e.x, v: e.v, a: e.a })
    while (this.history.length && this.history[0].t < s.tMs - 5000)
      this.history.shift()
  }
  vibrate(tMs: number, message?: '命中', band?: Control['band']) {
    const id = crypto.randomUUID()
    this.conn?.send({ type: 'haptic', tMs, id, message, band })
    if (this.recording && this.data) mark(this.data, 'haptic', tMs, id)
  }
  calibrate() {
    this.reset()
    if (this.recording && this.data) mark(this.data, 'calibrate')
    this.conn?.send({ type: 'calibrate', tMs: performance.now() })
  }
  private advanceGuide(t: number) {
    if (!this.engine.base?.linear) {
      this.stop()
      this.error = '平移向导需要线性加速度'
      return
    }
    if (this.since < 0) this.since = t
    const start = this.guide > 0 ? '开始右移' : '开始左移'
    const prompts = ['中央静止', start + ' 30 cm', '侧面停住', '移回中央']
    const events: Mark[] = [start, '停住', '开始回程', '已归位']
    const duration = [3000, 1800, 5000, 1800]
    if (t - this.since >= duration[this.stage]) {
      this.marker(events[this.stage++])
      this.since = t
      if (this.stage === 4) {
        this.stop()
        return
      }
    }
    this.prompt =
      prompts[this.stage] +
      ' · ' +
      ((duration[this.stage] - t + this.since) / 1000).toFixed(1) +
      ' s'
  }
  record(guide = 0) {
    this.guide = guide
    this.data = tape('真机', this.device, this.hand, this.params)
    this.error = ''
    this.recording = true
    this.calibrate()
  }
  stop() {
    if (this.recording && this.data) mark(this.data, 'pause')
    this.recording = false
    this.guide = 0
    this.prompt = ''
  }
  marker(name: Mark) {
    if (this.recording && this.data) mark(this.data, name)
  }
  play(data: Tape, source: '模拟' | '回放' = '回放', original = false) {
    this.stop()
    this.source = source
    this.data = data
    if (original) this.params = { ...data.params }
    this.reset()
    this.error = ''
    this.player = new Replay(data)
    this.playing = true
    this.paused = false
  }
  simulate(kind: number) {
    if (kind !== armDemo) this.sim = kind
    const data = simulated(kind, this.hand)
    data.params = { ...this.params }
    this.play(data, '模拟')
  }
  live() {
    this.source = '真机'
    this.playing = false
    this.player = undefined
    this.reset()
    if (this.active) this.calibrate()
    else this.notice = this.paired ? '等待手机启用体感' : '等待手机连接'
  }
  change(p: Settings) {
    this.params = p
    if (this.source !== '真机' && this.data) this.play(this.data, this.source)
    else if (this.active) this.calibrate()
    else this.reset()
  }
}
