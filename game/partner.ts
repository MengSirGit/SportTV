import * as T from 'three'
import { dispose, lighting, table } from './court'
import type { Drill } from './drill'

type Pose = NonNullable<Drill['opponent']>
const up = new T.Vector3(0, 1, 0)
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const { smoothstep, clamp } = T.MathUtils

// The ball owns the blade centre. Work backwards from the grip to the
// shoulder so fast drives and short balls cannot detach from the hand.
export function partnerPose({ point, stroke }: Pose, seconds: number) {
  const side = Math.tanh(point.x * 4)
  const flip = smoothstep(point.x, 0.12, 0.33)
  const grip = new T.Quaternion().setFromEuler(
    new T.Euler(
      -0.24 + 0.39 * stroke,
      -0.31 * side + Math.PI * flip,
      0.73 - 1.48 * flip - 0.24 * side - 0.17 * stroke,
      'ZXY',
    ),
  )
  const wrist = v(-0.047, -0.157, 0)
    .multiplyScalar(1.21)
    .applyQuaternion(grip)
    .add(point)
  const reach = smoothstep(wrist.z, -1.34, -0.78)
  const breathe = Math.sin(seconds * 3.1)
  const tilt = 0.14 + 0.63 * reach + 0.045 * stroke
  const torso = new T.Quaternion().setFromEuler(
    new T.Euler(tilt, 0.2 * side + 0.1 + 0.26 * reach, -0.12 * side, 'YXZ'),
  )
  const hips = v(
    0.198 +
      0.54 * point.x -
      (0.165 + 0.15 * reach) * smoothstep(point.x, -0.18, 0.64),
    0.635 - 0.032 * Math.abs(side) + 0.022 * reach + 0.007 * breathe,
    Math.min(-1.59, wrist.z - 0.365 - Math.sin(tilt) * 0.36),
  )
  const local = (x: number, y: number, z: number) =>
    v(x, y, z).applyQuaternion(torso).add(hips)
  const shoulder = local(-0.175, 0.36, 0)
  // A ball landing on the sideline can travel well beyond it before
  // contact. Step across once the arm is near full extension.
  const offset = wrist.clone().sub(shoulder)
  const span = Math.sqrt(
    Math.max(0, 0.505 ** 2 - offset.y ** 2 - offset.z ** 2),
  )
  const step = offset.x - clamp(offset.x, -span, span)
  hips.x += step
  shoulder.x += step
  const head = local(0, 0.436, 0.038)
  const balance = local(0.175, 0.36, 0)
  // Counterbalance a reach over the table by drawing the free hand back.
  const fist = local(
    0.302 + 0.065 * side + 0.08 * reach,
    0.324 + 0.044 * stroke + 0.014 * breathe + 0.09 * reach,
    0.266 - 0.08 * side - 0.26 * reach,
  )
  return {
    grip,
    wrist,
    torso,
    hips,
    head,
    shoulder,
    balance,
    fist,
    side,
    reach,
  }
}

// Two-link inverse kinematics. The pole selects which side of the joint
// plane the knee or elbow bends towards.
export function bend(
  a: T.Vector3,
  b: T.Vector3,
  pole: T.Vector3,
  upper: number,
  lower: number,
) {
  const axis = b.clone().sub(a)
  const d = Math.max(axis.length(), 1e-6)
  axis.divideScalar(d)
  const along = clamp((d * d + upper * upper - lower * lower) / (2 * d), 0, d)
  const height = Math.sqrt(Math.max(0, upper * upper - along * along))
  const outward = pole
    .clone()
    .addScaledVector(axis, -axis.dot(pole))
    .normalize()
  return a.clone().addScaledVector(axis, along).addScaledVector(outward, height)
}

function link(part: T.Object3D, a: T.Vector3, b: T.Vector3, length: number) {
  const direction = b.clone().sub(a)
  part.position.copy(a)
  part.scale.y = direction.length() / length
  part.quaternion.setFromUnitVectors(up, direction.normalize())
}

export function partnerRig(model: T.Group, bat: T.Group) {
  const pivot = (name: string) => {
    const node = model.getObjectByName(name)
    if (!node) throw new Error('Missing player pivot ' + name)
    return node
  }
  const jersey = pivot('Jersey'),
    shorts = pivot('Shorts'),
    head = pivot('Head'),
    eyes = pivot('Eyes'),
    fist = pivot('Fist')
  head.add(eyes)
  eyes.position.set(0, 0.158, 0)
  const limbs = ['R', 'L'].map((id, i) => ({
    s: i === 0 ? -1 : 1,
    sleeve: pivot('Sleeve' + id),
    forearm: pivot('Forearm' + id),
    thigh: pivot('Thigh' + id),
    shin: pivot('Shin' + id),
    shoe: pivot('Shoe' + id),
  }))
  // Share the wood, rubber, thumb and fingers. The player's long first-
  // person forearm is replaced by the avatar's articulated forearm.
  const blade = new T.Group()
  blade.name = 'PartnerGrip'
  for (const part of bat.children)
    if (!/^(Forearm|Cuff|Trim)/.test(part.name)) blade.add(part.clone())
  blade.scale.setScalar(1.21)
  model.add(blade)
  return (pose: Pose, time: number, ball?: T.Vector3) => {
    const p = partnerPose(pose, time)
    blade.position.copy(pose.point)
    blade.quaternion.copy(p.grip)
    shorts.position.copy(p.hips)
    jersey.position.copy(p.hips)
    jersey.quaternion.copy(p.torso)
    head.position.copy(p.head)
    const look = ball
      ? clamp((ball.x - p.head.x) / Math.max(0.6, ball.z - p.head.z), -0.5, 0.5)
      : 0
    head.rotation.set(
      0.065 + 0.23 * p.reach,
      0.52 * look - 0.09 * p.side,
      -0.09 * p.side,
      'YXZ',
    )
    eyes.scale.y =
      1 - 0.94 * Math.max(0, 1 - Math.abs((time % 4.3) - 3.85) / 0.084)
    fist.position.copy(p.fist)
    fist.rotation.set(0.71, -0.32, 0.47)
    for (const { s, sleeve, forearm, thigh, shin, shoe } of limbs) {
      const start = s < 0 ? p.shoulder : p.balance
      const end = s < 0 ? p.wrist : p.fist
      const elbow = partnerElbow(start, end, s)
      link(sleeve, start, elbow, 0.26)
      link(forearm, elbow, end, 0.25)
      const hip = p.hips.clone().add(v(0.088 * s, -0.022, 0))
      const ankle = p.hips
        .clone()
        .add(v(0.253 * s - 0.054 * p.side, 0, -0.025 + 0.09 * s * p.side))
      ankle.y = 0.08
      const knee = bend(hip, ankle, v(0.39 * s, 0, 1), 0.319, 0.296)
      link(thigh, hip, knee, 0.319)
      link(shin, knee, ankle, 0.296)
      shoe.position.copy(ankle)
      shoe.rotation.set(0, 0.28 * s, 0)
    }
    return p.hips
  }
}

export function partnerElbow(start: T.Vector3, end: T.Vector3, side: number) {
  const forward = smoothstep(end.z, -1.6, -1.14)
  const pole = v(side, -0.97 + forward * 1.12, -0.38)
  return bend(start, end, pole, 0.26, 0.25)
}

// Keep a cropped view of the main perspective. An invisible depth-only
// tabletop hides the legs without drawing the cached court a second time.
export function farPlayer(
  canvas: HTMLCanvasElement,
  courtCamera: T.PerspectiveCamera,
  bat: T.Group,
  model: T.Group,
) {
  const scene = new T.Scene()
  lighting(scene)
  const animate = partnerRig(model, bat)
  scene.add(model)
  const mask = new T.Mesh(
    new T.BoxGeometry(table.width, 0.12, table.length),
    new T.MeshBasicMaterial({ colorWrite: false }),
  )
  mask.position.y = table.height - 0.06
  mask.renderOrder = -1
  scene.add(mask)
  const camera = courtCamera.clone()
  const projected = new T.Vector3()
  const sun = scene.children.find(
    (o): o is T.DirectionalLight => o instanceof T.DirectionalLight,
  )!
  sun.castShadow = true
  sun.shadow.mapSize.set(512, 512)
  Object.assign(sun.shadow.camera, {
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.3,
    far: 6,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.003
  sun.shadow.bias = -0.0006
  scene.add(sun.target)
  model.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true
  })
  let renderer: T.WebGLRenderer | undefined
  return {
    draw(pose: Pose, now: number, ball?: T.Vector3) {
      if (!renderer) {
        renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
        renderer.setSize(768, 648, false)
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = T.PCFShadowMap
      }
      const hips = animate(pose, now / 1000, ball)
      sun.target.position.copy(hips)
      sun.position.copy(hips).add(v(-1.7, 2.9, 2.1))
      projected.copy(hips).project(courtCamera)
      const u = (1 + projected.x) / 2
      canvas.style.left = u * 100 + '%'
      camera.setViewOffset(1600, 900, 1600 * u - 384, 0, 768, 648)
      renderer.render(scene, camera)
    },
    close() {
      model.getObjectByName('PartnerGrip')?.removeFromParent()
      dispose(scene)
      sun.shadow.dispose()
      renderer?.dispose()
    },
  }
}
