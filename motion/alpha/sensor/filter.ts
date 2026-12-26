// Causal adaptive smoothing for the pointing path only. Never damp stroke samples.
export class AimFilter {
  private state?: { yaw: number; pitch: number; t: number }
  reset() {
    this.state = undefined
  }
  step(t: number, yaw: number, pitch: number, speed: number) {
    const p = this.state
    if (p && t > p.t && t - p.t <= 100) {
      const firstOrder =
        1 - Math.exp((-2 * Math.PI * (1.6 + Math.min(28, speed / 12)) * (t - p.t)) / 1000)
      const move = (delta: number) => {
        const u = Math.min(1, Math.max(0, (Math.abs(delta) - 0.12) / 0.38))
        return delta * firstOrder * u * u * (3 - 2 * u)
      }
      yaw = ((p.yaw + move(((yaw - p.yaw + 540) % 360) - 180) + 540) % 360) - 180
      pitch = p.pitch + move(pitch - p.pitch)
    }
    this.state = { yaw, pitch, t }
    return { yaw, pitch }
  }
}
