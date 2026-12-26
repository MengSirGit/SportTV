import type { Sample } from '../../../shared/protocol'
// Minimum round trip estimate over the most recent 10 exchanges. No assumption of shared time origins.
export class LinkStats {
  private offsets: { rtt: number; delta: number }[] = []
  private last?: Sample
  private intervals: number[] = []
  lost = 0
  gaps = 0
  sync(sent: number, phone: number, received: number) {
    const rtt = received - sent
    if (!Number.isFinite(phone) || rtt < 0 || rtt > 1000) return
    this.offsets.push({ rtt, delta: (received + sent) / 2 - phone })
    if (this.offsets.length > 10) this.offsets.shift()
  }
  get offset() {
    return this.offsets.length
      ? this.offsets.reduce((a, b) => (a.rtt <= b.rtt ? a : b)).delta
      : null
  }
  get jitter() {
    const a = this.intervals
    if (a.length < 2) return null
    const mean = a.reduce((p, c) => p + c, 0) / a.length
    return Math.sqrt(a.reduce((p, c) => p + (c - mean) ** 2, 0) / a.length)
  }
  observe(s: Sample) {
    if (this.last) {
      this.lost += Math.max(0, s.seq - this.last.seq - 1)
      const dt = s.tMs - this.last.tMs
      if (dt > 100) this.gaps++
      else {
        this.intervals.push(dt)
        if (this.intervals.length > 120) this.intervals.shift()
      }
    }
    this.last = s
  }
}
