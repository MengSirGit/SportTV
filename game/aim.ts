import { table } from './court'
import type { ArmControl } from '../motion/arm'

// Rows run from the far baseline towards the net, as seen by the player.
// Both hands use the same screen directions.
export const zones = ['左深', '中深', '右深', '左浅', '中浅', '右浅'].map(
  (label, i) => ({
    label,
    column: i % 3,
    short: i >= 3,
    x: (((i % 3) - 1) * table.width) / 3,
    depth: i >= 3 ? 0.4 : 1.04,
  }),
)
export function onFarTable(x: number, depth: number) {
  return (
    Math.abs(x) <= table.width / 2 && depth > 0 && depth <= table.length / 2
  )
}

export function zoneAt(x: number, z: number) {
  if (!onFarTable(x, -z)) return
  const col = x < -table.width / 6 ? 0 : x > table.width / 6 ? 2 : 1
  return zones[col + (z > -table.length / 4 ? 3 : 0)]
}

// Metres from the centre line and from the net towards the far baseline.
// The preview is pinned to the painted lines. Keep the ball's radius clear of
// the net, while the sidelines and baseline themselves count as in.
export type Placement = { x: number; depth: number }
export const netMargin = 0.021
const sideLimit = table.width / 2
const deepLimit = table.length / 2
// Fingers and the mouse can still overshoot. Clamp that overshoot to the
// table instead of refusing the move or letting the marker leave the court.
const pointerMargin = 0.24
const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n))
function bounded(x: number, depth: number): Placement {
  return {
    x: clamp(x, -sideLimit, sideLimit),
    depth: clamp(depth, netMargin, deepLimit),
  }
}

// Ignore clicks far away from the playing surface: the entire court is also
// a hit button. Sampling a little past the lines keeps the edge easy to reach.
export function pointerPoint(x: number, z: number) {
  if (
    Math.abs(x) <= sideLimit + pointerMargin &&
    z <= 0 &&
    z >= -deepLimit - pointerMargin
  )
    return bounded(x, -z)
}

export function arrowPoint(point: Placement, key: string, fine = false) {
  const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
  const dy = key === 'ArrowDown' ? -1 : key === 'ArrowUp' ? 1 : 0
  const stride = dy > 0 && point.depth >= 1 ? 0.22 : 0.5
  return bounded(
    point.x + dx * (fine ? 0.02 : 0.45),
    point.depth + dy * (fine ? 0.02 : stride),
  )
}

const turn = (yaw: number, origin: number) => ((yaw - origin + 540) % 360) - 180
const travel = (degrees: number) => Math.max(0, degrees - 3)
// Filter sensor steps just enough to hide single-frame noise. The old 22 ms
// filter and the frozen-preview tail added visible lag to wrist movements.
const AIM_SMOOTH_MS = 12
// A brief acceleration trough inside a swing must not forget its snapshot.
const WINDUP_HOLD_MS = 160
export class Aim {
  point: Placement = { x: 0, depth: zones[1].depth }
  private origin?: { yaw: number; depthAngle: number }
  private last = -Infinity
  // The live coordinate at the start of the current acceleration episode.
  // Use it instead of the moving pose at the hit frame, which can be far past
  // the intended target. A later aiming gesture replaces it after a calm gap.
  private shot?: Placement
  private windingUntil = -Infinity

  get zone() {
    return zoneAt(this.point.x, -this.point.depth)
  }
  reset() {
    this.point = { x: 0, depth: zones[1].depth }
    this.origin = undefined
    this.last = -Infinity
    this.shot = undefined
    this.windingUntil = -Infinity
  }
  get centered() {
    return !!this.origin
  }
  phonePose(
    t: number,
    yaw: number,
    pitch: number,
    arm: ArmControl,
    depthAngle = pitch,
  ) {
    if (
      t <= this.last ||
      !Number.isFinite(depthAngle) ||
      !Number.isFinite(pitch) ||
      !Number.isFinite(yaw)
    )
      return
    // Moderate wrist acceleration is ordinary aiming. Keep the preview live,
    // while remembering where it was when the acceleration began. A real
    // backswing or the hit frame uses that coordinate for the shot; the old
    // 100 ms freeze after ordinary movements is gone.
    const winding = arm.preparing || arm.phase === '引拍' || arm.hit
    if (winding) {
      if (!this.shot || t - this.windingUntil > WINDUP_HOLD_MS)
        this.shot = { ...this.point }
      this.windingUntil = t
    }
    const frozen = arm.phase === '引拍' || arm.hit
    if (frozen && this.shot) this.point = this.shot
    this.pose(t, yaw, pitch, frozen, depthAngle)
  }
  pose(
    t: number,
    yaw: number,
    pitch: number,
    moving: boolean,
    depthAngle = pitch,
  ) {
    if (
      t <= this.last ||
      !Number.isFinite(yaw) ||
      !Number.isFinite(pitch) ||
      !Number.isFinite(depthAngle)
    )
      return
    const dt = t - this.last
    this.last = t
    // A frozen preview still consumes timestamps so it can resume smoothly.
    // Pitch guards the heading of the screen normal in both control modes.
    if (moving || Math.abs(pitch) > 75) return
    if (!this.origin) {
      this.origin = { yaw, depthAngle }
      return
    }
    const dx = turn(yaw, this.origin.yaw)
    const down = this.origin.depthAngle - depthAngle
    // Preserve familiar pointing distances (17° laterally and 15° shallow),
    // continuing past them to the edges. Opposite tilt can now go long.
    const goal = bounded(
      (Math.sign(dx) * travel(Math.abs(dx)) * zones[2].x) / 14,
      zones[1].depth - (travel(down) * 0.64) / 12 + (travel(-down) * 0.33) / 9,
    )
    const alpha = 1 - Math.exp(-Math.min(dt, 50) / AIM_SMOOTH_MS)
    this.point = {
      x: this.point.x + (goal.x - this.point.x) * alpha,
      depth: this.point.depth + (goal.depth - this.point.depth) * alpha,
    }
  }
}
