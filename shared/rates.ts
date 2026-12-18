import { angles, fresh, vector, type Sample } from './protocol'
export class Rates {
  motion: number[] = []
  orientation: number[] = []
  last = -1
  add(s: Sample, t: number) {
    if (vector(s.accel) || vector(s.accelGravity) || angles(s.rotationRate))
      this.motion.push(t)
    if (fresh(s) && s.orientationTMs! > this.last) {
      this.orientation.push(t)
      this.last = s.orientationTMs!
    }
  }
  read(t: number) {
    for (const buf of [this.motion, this.orientation])
      while (buf.length && buf[0] <= t - 1000) buf.shift()
    return [this.motion.length, this.orientation.length]
  }
}
