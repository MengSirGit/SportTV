import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import model from './assets/paddle.glb?inline'
import avatar from './assets/island-player.glb?inline'
import { farPlayer } from './partner'
import { court, dispose, lighting, table, texture } from './court'
import { pointerPoint } from './aim'
import { Grip, type HandSign } from './grip'
import { ballLayer } from './ball'
import type { Drill } from './drill'

function finishBat(bat: T.Group) {
  const stipple = texture(512, 512, (c) => {
    const pix = c.createImageData(512, 512)
    let seed = 27
    for (let i = 0; i < pix.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const v = 217 + (seed >>> 27)
      pix.data.set([v, v, v, 255], i)
    }
    c.putImageData(pix, 0, 0)
  })
  const wood = texture(256, 512, (c) => {
    c.fillStyle = '#ffedd6'
    c.fillRect(0, 0, 256, 512)
    for (let i = 0; i < 180; i++) {
      c.strokeStyle = i % 3 ? '#8f492828' : '#ffffed77'
      c.lineWidth = (i % 4) + 1
      c.beginPath()
      const x = i * 1.5
      c.moveTo(x, 0)
      c.bezierCurveTo(x + 12, 215, x + 8 * Math.sin(i), 340, x + 3, 512)
      c.stroke()
    }
  })
  bat.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const mat = o.material as T.MeshStandardMaterial
    if (['Skin', 'Palm skin', 'Nail', 'Wristband', 'Stripe'].includes(mat.name)) return
    const rubber = mat.name === 'Vermilion' || mat.name === 'Graphite'
    const pos = o.geometry.getAttribute('position')
    const uv = []
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i)
      uv.push(
        0.5 + x / (rubber ? 0.16 : 0.04),
        0.5 + (y + (rubber ? 0 : 0.12)) / (rubber ? 0.17 : 0.1),
      )
    }
    o.geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    mat.map = rubber ? stipple : wood
    if (rubber) {
      mat.bumpMap = stipple
      mat.bumpScale = 0.00012
    }
  })
}

async function parseAsset(data: string) {
  const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) =>
    c.charCodeAt(0),
  )
  return (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene
}

export async function loadModels() {
  const [bat, partner] = await Promise.all([
    parseAsset(model),
    parseAsset(avatar),
  ])
  finishBat(bat)
  return { bat, partner }
}

export function rendererFor(
  field: HTMLCanvasElement,
  hand: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  shadow: HTMLDivElement,
  models: Awaited<ReturnType<typeof loadModels>>,
  opponent: HTMLCanvasElement,
) {
  const { bat } = models
  const renderer = new T.WebGLRenderer({
    canvas: hand,
    alpha: true,
    antialias: true,
  })
  const world = court()
  const partner = farPlayer(opponent, world.camera, bat, models.partner)
  const ray = new T.Raycaster()
  const surface = new T.Plane(new T.Vector3(0, 1, 0), -table.height)
  const cursor = new T.Vector3()
  const ball = ballLayer(overlay, shadow, world.camera)
  const foreground = new T.Scene()
  lighting(foreground)
  const key = foreground.children.find(
    (o): o is T.DirectionalLight => o instanceof T.DirectionalLight,
  )!
  key.castShadow = true
  key.shadow.mapSize.set(512, 512)
  key.position.set(-0.3, 0.6, 0.65)
  Object.assign(key.shadow.camera, {
    left: -0.28,
    right: 0.28,
    bottom: -0.28,
    top: 0.28,
    near: 0.2,
    far: 1.6,
  })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = 0.0015
  key.shadow.bias = -0.0002
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  bat.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true
  })
  const player = new T.Group()
  player.add(bat)
  const arm = new T.Group()
  player.add(arm)
  for (const part of [...bat.children]) {
    if (/^(Forearm|Cuff|Trim)/.test(part.name)) arm.add(part)
  }
  const wrist = new T.Vector3(-0.047, -0.157, 0)
  foreground.add(player)
  const grip = new Grip()
  // The forearm extends towards the player's elbow, beyond the blade.
  const camera = new T.PerspectiveCamera(38, 1.8, 0.01, 2)
  camera.position.z = 0.52
  camera.updateMatrixWorld()
  const projectedBall = new T.Vector3()
  const blade = new T.Vector3()
  const rubber = new T.Vector3()
  const sparkOffset = new T.Vector2()
  let lastImpact: T.Vector3 | undefined
  const ctx = field.getContext('2d')!
  let lastStroke = -1,
    lastFast = false,
    lastSide = 0,
    lastTurn = -1,
    lastLeft = NaN,
    lastTop = NaN,
    idle = true
  // The viewpoint never moves. Cache the lit 3D court at display resolution
  // and reuse the same GL context for the smaller, moving foreground.
  function resize() {
    const w = Math.max(
      16,
      Math.round(Math.min(2560, field.clientWidth * devicePixelRatio)),
    )
    const h = Math.round((w * 9) / 16)
    field.width = w
    field.height = h
    ball.resize(w, h)
    world.ball.visible = world.contact.visible = idle
    renderer.setSize(w, h, false)
    renderer.render(world.scene, world.camera)
    ctx.drawImage(hand, 0, 0)
    const side = Math.round(h * 0.8)
    renderer.setSize(Math.round(side * camera.aspect), side, false)
    lastStroke = -1
  }
  const observer = new ResizeObserver(resize)
  observer.observe(field)
  resize()
  return {
    pickPoint(u: number, v: number) {
      ray.setFromCamera(new T.Vector2(2 * u - 1, 1 - 2 * v), world.camera)
      if (ray.ray.intersectPlane(surface, cursor))
        return pointerPoint(cursor.x, cursor.z)
    },
    update(
      x: number,
      stroke: number,
      fast: boolean,
      waiting: boolean,
      side: HandSign,
      now: number,
      drill?: Drill,
    ) {
      if (idle !== waiting) {
        idle = waiting
        resize()
      }
      const pose = drill?.opponent
      if (pose) partner.draw(pose, now, drill?.ball())
      const turn = grip.update(now, x, side, stroke, fast)
      let left = 50 + x * 35,
        top = 72
      // Set up just below the incoming ball so the nearer blade doesn't
      // obscure the bounce. Ease back to the usual height after the drive.
      if (drill?.servingStroke)
        top += 10 * (1 - T.MathUtils.smoothstep(drill.time, 0.09, 0.32))
      else if (drill && !drill.paused && !drill.done)
        top +=
          10 *
          T.MathUtils.smoothstep(drill.time, 0.24, 0.56) *
          (1 - T.MathUtils.smoothstep(drill.time, 0.88, 1.22))
      const point = stroke > 0 && drill?.strikePoint
      if (point) {
        // Align the two cameras at the centre of a ball touching the far
        // surface, not at the centre plane of the blade.
        projectedBall.copy(point).project(world.camera)
        grip.contactPoint(blade, side, 0.021).project(camera)
        if (drill.impact && lastImpact !== point) {
          // Freeze the flash at contact instead of following the wrist.
          lastImpact = point
          grip.contactPoint(rubber, side).project(camera)
          sparkOffset.set(
            ((rubber.x - blade.x) * hand.width) / (2 * field.width),
            ((blade.y - rubber.y) * hand.height) / (2 * field.height),
          )
        }
        const weight = stroke * stroke
        left +=
          weight *
          (50 +
            50 * projectedBall.x -
            left -
            (50 * blade.x * hand.width) / field.width)
        top +=
          weight *
          (50 -
            50 * projectedBall.y -
            top +
            (50 * blade.y * hand.height) / field.height)
      }
      if (drill) ball.paint(drill, sparkOffset)
      if (lastLeft !== left) {
        hand.style.left = left + '%'
        lastLeft = left
      }
      if (lastTop !== top) {
        hand.style.top = top + '%'
        lastTop = top
      }
      if (
        lastStroke === stroke &&
        fast === lastFast &&
        lastSide === side &&
        lastTurn === turn
      )
        return
      lastTurn = turn
      lastStroke = stroke
      lastFast = fast
      lastSide = side
      player.scale.x = side
      bat.position.copy(grip.position)
      bat.quaternion.copy(grip.rotation)
      arm.position.copy(wrist).applyQuaternion(bat.quaternion).add(bat.position)
      arm.rotation.set(-0.42, 0, T.MathUtils.lerp(-0.12, 0.65, turn))
      hand.dataset.face = turn === 0 ? 'red' : turn === 1 ? 'black' : 'turning'
      renderer.render(foreground, camera)
    },
    close() {
      observer.disconnect()
      partner.close()
      dispose(world.scene)
      dispose(foreground)
      key.shadow.dispose()
      renderer.dispose()
    },
  }
}
