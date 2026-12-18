import { MathUtils } from 'three'
import type { Hand } from '../shared/protocol'
import type { Settings } from './settings'
type Frame = { t: number; x: number; z: number; rate: number; yaw: number }
export const labels = ['正手', '反手', '未判定'] as const
export class Swing {
  phase = '准备'
  power = 0
  counts = [0, 0, 0]
  last = '—'
  origin = 0
  hit = false
  private frames: Frame[] = []
  private triggered = -Infinity
  private quiet = -1
  private locked = false
  constructor(
    private p: Settings,
    private hand: Hand,
  ) {}
  interrupt() {
    this.frames = []
    this.quiet = -1
    this.hit = false
    this.phase = this.locked ? '恢复' : '准备'
  }
  step(f: Frame, x: number, moving: boolean) {
    this.hit = false
    const { t, rate, z } = f
    this.frames.push(f)
    while (this.frames[0].t < t - 160) this.frames.shift()
    if (this.locked) {
      if (rate < 30 && Math.abs(z) < 0.7 && Math.abs(f.x) < 0.7) {
        if (this.quiet < 0) this.quiet = t
      } else this.quiet = -1
      const age = t - this.triggered
      this.phase = age < 85 ? '挥拍' : age < 200 ? '随挥' : '恢复'
      if (age >= this.p.cooldown && this.quiet >= 0 && t - this.quiet >= 100) {
        this.locked = false
        this.interrupt()
      }
      return true
    }
    const window = this.frames
    const forward = Math.max(...window.map((v) => -v.z)),
      peak = Math.max(...window.map((v) => v.rate))
    const candidates = window.filter((v) => -v.z > this.p.swing * 0.6)
    const first = candidates[0]
    if (!first || peak < 45) {
      this.phase = moving ? '横移' : z > 1.2 ? '引拍' : '准备'
      return false
    }
    this.phase = '引拍'
    if (
      forward >= this.p.swing &&
      peak >= 65 &&
      candidates.length >= 3 &&
      candidates.at(-1)!.t - first.t >= 45
    ) {
      const dx = candidates.reduce((sum, v) => sum + v.x, 0) / candidates.length
      const turn = MathUtils.euclideanModulo(f.yaw - first.yaw + 180, 360) - 180
      const side =
        Math.abs(dx) < 0.65 || Math.abs(turn) < 1.5 || dx * turn >= 0
          ? 2
          : dx * (this.hand === 'right' ? 1 : -1) < 0
            ? 0
            : 1
      this.counts[side]++
      this.last = labels[side]
      this.power = Math.round(
        Math.min(100, Math.hypot(dx, forward) * 6 + peak * 0.14),
      )
      this.triggered = t
      this.locked = this.hit = true
      this.origin = x
      this.phase = '挥拍'
    }
    return true
  }
}
