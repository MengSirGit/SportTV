import { Engine } from '../motion/engine'
import { link, type Invite } from '../shared/link'
import { Rates } from '../shared/rates'
import {
  angles,
  vector,
  fresh,
  type Hand,
  type Sample,
} from '../shared/protocol'
import { defaults, type Settings } from '../motion/settings'
import { mark, Replay, tape, type Tape, type Mark } from '../replay/tape'
import { simulated } from '../replay/sim'
export type Point = { t: number; a: number | null; x: number; v: number }
export class Lab {
  invite?: Invite
  paired = false
  active = false
  source: '真机' | '模拟' | '回放' = '真机'
  params = { ...defaults }
  hand: Hand = 'right'
  device = ''
  notice = '等待手机连接'
  error = ''
  conn?: ReturnType<typeof link>
  rates = new Rates()
  rtt: number | null = null
  fps = 0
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
        : this.notice
  }
  start() {
    this.conn = link('display', (m) => this.receive(m))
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
        if (this.recording && this.data) {
          const [motion, orientation] = this.rates.read(now)
          this.data.stats.push({
            fps: this.fps,
            motion,
            orientation,
            rtt: this.rtt,
          })
        }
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
    }
  }
  receive(m: any) {
    if (m.type === 'invite') this.invite = m
    if (m.type === 'paired') {
      this.paired = true
      this.invite = undefined
      this.active = false
      if (this.source === '真机') this.notice = '等待手机启用体感'
    }
    if (['offline', 'expired'].includes(m.type)) {
      this.active = this.paired = false
      this.rtt = null
      this.invite = undefined
      if (this.source === '真机') {
        this.stop()
        this.notice = '已掉线 · 重连后重新校准'
      }
    }
    if (m.type === 'pong' && m.tMs === this.lastPing)
      this.rtt = performance.now() - m.tMs
    if (m.type === 'resume') {
      this.active = true
      this.hand = m.hand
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
    }
    if (m.type === 'sample' && this.active) {
      if (this.recording && this.data) {
        this.data.samples.push(m)
        if (this.data.samples.length >= 60000) {
          this.stop()
          this.error = '已达 60000 帧，请导出录制'
        }
      }
      this.feed(m, performance.now())
    }
  }
  reset() {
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
    )
  }
  feed(s: Sample, now: number) {
    if (this.guide && this.sample && s.tMs - this.sample.tMs > 500) {
      this.stop()
      this.error = '向导因断流中止，请导出后重试'
    }
    this.last = now
    this.sample = s
    this.rates.add(s, now)
    if (
      fresh(s) &&
      (vector(s.accel) || vector(s.accelGravity) || angles(s.rotationRate))
    )
      this.lastValid = now
    const e = this.engine,
      calibrated = !!e.base,
      old = this.notice
    e.feed(s)
    this.notice = e.status
    if (this.source === '真机') {
      if (!calibrated && e.base) {
        this.conn?.send({ type: 'ready', tMs: s.tMs })
        if (this.recording && this.data) {
          this.data.baseline = e.base
          mark(this.data, 'ready', s.tMs)
        }
      }
      if (old !== this.notice && /移动|抖动|缺线性/.test(this.notice))
        this.conn?.send({ type: 'error', tMs: s.tMs, message: this.notice })
      if (e.swing.hit) {
        const id = crypto.randomUUID()
        this.conn?.send({ type: 'haptic', tMs: s.tMs, id })
        if (this.recording && this.data) mark(this.data, 'haptic', s.tMs, id)
      }
    }
    if (this.guide && e.base && this.recording) this.advanceGuide(s.tMs)
    this.history.push({ t: s.tMs, x: e.x, v: e.v, a: e.a })
    while (this.history.length && this.history[0].t < s.tMs - 5000)
      this.history.shift()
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
    this.sim = kind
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
