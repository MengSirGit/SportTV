import { Euler, MathUtils, Quaternion, Vector3 } from 'three'

export type HandSign = 1 | -1
// Centre plane to the outside of either rubber in build_paddle.py, in metres.
const rubberOffset = 0.0069

// Follow the racket position, not the phone's roll. A small overlap at the
// centre keeps sensor noise from flipping the blade as the player waits.
export class Grip {
  private backhand = false
  private turn = 0
  private previous: number | undefined
  private readonly angles = new Euler()
  private readonly grip = new Vector3()
  private readonly ready = new Quaternion()
  readonly rotation = new Quaternion()
  readonly position = new Vector3()

  // Local +Z points out of the red rubber. The foreground camera looks
  // down -Z, so use whichever face points away from the player at impact.
  contactPoint(out: Vector3, hand: HandSign, clearance = 0) {
    out.set(0, 0, 1).applyQuaternion(this.rotation)
    if (out.z > 0) out.negate()
    out.multiplyScalar(rubberOffset + clearance).add(this.position)
    out.x *= hand
    return out
  }

  update(
    now: number,
    x: number,
    hand: HandSign,
    stroke: number,
    fast: boolean,
  ) {
    const reach = x * hand
    if (Math.abs(reach) > 0.035 || stroke > 0) this.backhand = reach < 0
    const dt =
      this.previous === undefined ? 1 : Math.max(0, now - this.previous) / 140
    this.previous = now
    this.turn = MathUtils.clamp(this.turn + (this.backhand ? dt : -dt), 0, 1)
    const blend = MathUtils.smoothstep(this.turn, 0, 1)
    const drive = stroke * (fast ? 1.2 : 1)
    const pitch = MathUtils.lerp(-17, -10, blend)
    const yaw = MathUtils.lerp(28, 146, blend)
    const tilt =
      MathUtils.lerp(-37, -58, blend) + 15 * Math.sin(Math.PI * blend)
    const deg = MathUtils.DEG2RAD
    this.ready.setFromEuler(this.angles.set(pitch * deg, yaw * deg, tilt * deg))
    this.rotation.setFromEuler(
      this.angles.set(
        (pitch + drive * 9) * deg,
        (yaw + MathUtils.lerp(-18, 14, blend) * drive) * deg,
        (tilt + MathUtils.lerp(17, 11, blend) * drive) * deg,
      ),
    )
    // Rotate about the hand 11 cm below the blade, then drive the wrist
    // forwards and inwards. Only the virtual hand is mirrored for lefties.
    this.position.set(0, -0.11, 0).applyQuaternion(this.ready)
    this.position.sub(this.grip.set(0, -0.11, 0).applyQuaternion(this.rotation))
    this.position.x += MathUtils.lerp(-0.024, 0.021, blend) * drive
    this.position.y += 0.018 * drive
    this.position.z -= 0.137 * drive
    return blend
  }
}
