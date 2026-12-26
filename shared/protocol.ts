export type XYZ = { x: number | null; y: number | null; z: number | null }
export type Angles = {
  alpha: number | null
  beta: number | null
  gamma: number | null
}
export type Hand = 'left' | 'right'
export type DepthControl = 'tip-left' | 'tip-right' | 'face'
export function isDepthControl(value: unknown): value is DepthControl {
  return value === 'tip-left' || value === 'tip-right' || value === 'face'
}
export type Sample = {
  v: 1
  type: 'sample'
  seq: number
  tMs: number
  orientationTMs: number | null
  accel: XYZ | null
  accelGravity: XYZ | null
  rotationRate: Angles | null
  orientation: Angles | null
  screenAngle: number
}
export const finite = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n)
export const vector = (
  a: XYZ | null,
): a is { x: number; y: number; z: number } =>
  !!a && finite(a.x) && finite(a.y) && finite(a.z)
export const angles = (
  a: Angles | null,
): a is { alpha: number; beta: number; gamma: number } =>
  !!a && finite(a.alpha) && finite(a.beta) && finite(a.gamma)
export const fresh = (s: Sample) =>
  angles(s.orientation) &&
  s.orientationTMs !== null &&
  s.tMs >= s.orientationTMs &&
  s.tMs - s.orientationTMs <= 100
export const time = (n: unknown): n is number => finite(n) && n >= 0 && n < 1e12
function group(g: any, keys: string[]) {
  return (
    g === null ||
    (!!g &&
      keys.every(
        (k) => g[k] === null || (finite(g[k]) && Math.abs(g[k]) < 1e5),
      ))
  )
}
export function sample(s: any): s is Sample {
  const xyz = ['x', 'y', 'z'],
    abc = ['alpha', 'beta', 'gamma']
  return (
    s?.v === 1 &&
    s.type === 'sample' &&
    Number.isSafeInteger(s.seq) &&
    s.seq >= 0 &&
    time(s.tMs) &&
    (s.orientationTMs === null ||
      (time(s.orientationTMs) && s.orientationTMs <= s.tMs)) &&
    group(s.accel, xyz) &&
    group(s.accelGravity, xyz) &&
    group(s.orientation, abc) &&
    group(s.rotationRate, abc) &&
    finite(s.screenAngle) &&
    s.screenAngle % 90 === 0 &&
    Math.abs(s.screenAngle) <= 360
  )
}
export type Role = 'display' | 'controller'
export type Control = {
  v: 1
  type:
    | 'pause'
    | 'resume'
    | 'calibrate'
    | 'ping'
    | 'pong'
    | 'ready'
    | 'haptic'
    | 'error'
  tMs: number
  phoneMs?: number
  id?: string
  hand?: Hand
  depthControl?: DepthControl
  device?: string
  message?: string
  band?: '轻击' | '正常' | '重击'
}
export function allowed(role: Role, m: any) {
  if (m?.v !== 1) return false
  if (role === 'controller' && m.type === 'sample') return sample(m)
  if (!time(m.tMs)) return false
  if (role === 'controller') {
    if (m.type === 'resume')
      return (
        ['left', 'right'].includes(m.hand) &&
        (m.depthControl === undefined || isDepthControl(m.depthControl)) &&
        typeof m.device === 'string' &&
        m.device.length <= 512
      )
    return (
      (m.type === 'pong' && (m.phoneMs === undefined || time(m.phoneMs))) ||
      ['pause', 'calibrate'].includes(m.type) ||
      (m.type === 'error' &&
        typeof m.message === 'string' &&
        m.message.length < 256)
    )
  }
  return (
    ['ping', 'calibrate', 'ready'].includes(m.type) ||
    (m.type === 'haptic' &&
      typeof m.id === 'string' &&
      m.id.length <= 64 &&
      (m.band === undefined || ['轻击', '正常', '重击'].includes(m.band))) ||
    (m.type === 'error' &&
      typeof m.message === 'string' &&
      m.message.length < 256)
  )
}
