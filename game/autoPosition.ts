import { MathUtils } from 'three'

// The feed clock (seconds) drives footwork. The racket should arrive
// before the bounce at 0.6 s and stay on its side through the follow-through.
export function autoPosition(target: number, time: number) {
  const ready = MathUtils.smoothstep(time, 0.04, 0.5)
  const recover = MathUtils.smoothstep(time, 1.32, 1.85)
  return target * ready * (1 - recover)
}
