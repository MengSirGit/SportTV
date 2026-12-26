import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// Metres. The net is at z=0, and the local player faces down -Z.
export const table = {
  width: 1.525,
  length: 2.74,
  height: 0.76,
  netHeight: 0.1525,
}
const { width, length, height, netHeight } = table

export function texture(
  w: number,
  h: number,
  paint: (c: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function surface() {
  return texture(1220, 2192, (c) => {
    const blue = c.createLinearGradient(0, 0, 260, 2192)
    blue.addColorStop(0, '#3382ff')
    blue.addColorStop(0.43, '#1463f6')
    blue.addColorStop(0.5, '#074fd4')
    blue.addColorStop(0.64, '#1462ea')
    blue.addColorStop(1, '#246efa')
    c.fillStyle = blue
    c.fillRect(0, 0, 1220, 2192)
    const sun = c.createRadialGradient(35, 1990, 0, 35, 1990, 1200)
    sun.addColorStop(0, '#a7ccff52')
    sun.addColorStop(1, '#84b6ff00')
    c.fillStyle = sun
    c.fillRect(0, 0, 1220, 2192)
    c.strokeStyle = '#f5faff'
    c.lineWidth = 16
    c.beginPath()
    c.roundRect(8, 8, 1204, 2176, 12)
    c.stroke()
    c.fillStyle = '#ffffffce'
    c.fillRect(608.8, 0, 2.4, 2192)
    // The top tape casts a narrow shadow towards the near right corner.
    c.save()
    c.translate(36, 1144)
    c.fillStyle = 'rgba(4,38,115,0.20)'
    c.fillRect(-50, -4, 1250, 8)
    c.fillStyle = 'rgba(4,35,103,0.12)'
    c.fillRect(-50, -48, 1250, 44)
    c.restore()
    const pixels = c.getImageData(0, 0, 1220, 2192)
    let seed = 907
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      const grain = (seed / 4294967296 - 0.5) * 9
      for (let j = 0; j < 3; j++) pixels.data[i + j] += grain
    }
    c.putImageData(pixels, 0, 0)
  })
}

export function lighting(scene: T.Scene) {
  const sky = new T.HemisphereLight(0xfffcfa, 0xffd1ab, 1.6)
  const sun = new T.DirectionalLight(0xfff6df, 2.4)
  sun.position.set(-3, 6, 3)
  const rim = new T.DirectionalLight(0xbddfff, 2.0)
  rim.position.set(4, 3, -4)
  scene.add(sky, sun, rim)
}

export function court() {
  const scene = new T.Scene()
  lighting(scene)
  const camera = new T.PerspectiveCamera(25.45, 16 / 9, 0.03, 18)
  camera.position.set(0, 1.46, 3.25)
  camera.rotation.x = -0.19
  const navy = new T.MeshStandardMaterial({ color: 0x15316b, metalness: 0.22 })
  const steel = new T.MeshStandardMaterial({
    color: 0x343a50,
    metalness: 0.34,
    roughness: 0.33,
  })
  const white = new T.MeshStandardMaterial({ color: 0xffffff })
  function box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: T.Material,
    r = 0.003,
  ) {
    const mesh = new T.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), m)
    mesh.position.set(x, y, z)
    scene.add(mesh)
    return mesh
  }
  function plane(
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    m: T.Material,
    flat = false,
  ) {
    const mesh = new T.Mesh(new T.PlaneGeometry(w, h), m)
    mesh.position.set(x, y, z)
    if (flat) mesh.rotation.x = -Math.PI / 2
    scene.add(mesh)
    return mesh
  }
  const shade = texture(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    g.addColorStop(0, '#190e1eaf')
    g.addColorStop(0.62, '#44242267')
    g.addColorStop(1, '#35112000')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  const shadow = new T.MeshBasicMaterial({
    map: shade,
    transparent: true,
    depthWrite: false,
  })
  plane(3.6, 5.2, 0.1, 0.002, 0.14, shadow, true)
  box(width, 0.044, length, 0, height - 0.022, 0, navy, 0.006)
  box(width, 0.007, length, 0, height - 0.004, 0, white, 0.002)
  plane(
    width,
    length,
    0,
    height + 0.0002,
    0,
    new T.MeshBasicMaterial({ map: surface() }),
    true,
  )
  box(width - 0.086, 0.064, length - 0.126, 0, height - 0.074, 0, navy, 0.007)
  for (const s of [-1, 1]) {
    for (const z of [-1.1, 1.1]) {
      box(0.068, 0.68, 0.068, s * 0.658, 0.34, z, steel, 0.008)
      box(0.08, 0.055, 0.08, s * 0.658, 0.03, z, navy)
    }
    const x = s * (width / 2 + 0.138)
    box(
      0.21,
      0.026,
      0.048,
      s * (width / 2 + 0.062),
      height - 0.012,
      0,
      steel,
      0.006,
    )
    box(0.042, 0.078, 0.055, s * 0.784, height - 0.04, 0, steel, 0.005)
    const post = new T.Mesh(
      new T.CylinderGeometry(0.016, 0.018, netHeight + 0.015, 24),
      steel,
    )
    post.position.set(x, height + netHeight / 2, 0)
    scene.add(post)
    box(0.036, 0.009, 0.035, x, height + netHeight + 0.006, 0, steel, 0.004)
    plane(0.18, 0.095, s * 0.738, height + 0.0006, 0.024, shadow, true)
  }
  const net = texture(1820, 152, (c) => {
    c.fillStyle = '#0b1937'
    for (let x = 0; x < 1820; x += 12) c.fillRect(x, 0, 2.6, 152)
    for (let y = 0; y < 152; y += 12) c.fillRect(0, y, 1820, 2.6)
    c.fillRect(0, 148, 1820, 4)
  })
  plane(
    1.8,
    netHeight,
    0,
    height + netHeight / 2,
    0,
    new T.MeshBasicMaterial({ map: net, transparent: true }),
  )
  box(1.8, 0.018, 0.006, 0, height + netHeight - 0.009, 0, white, 0.002)
  // A resting practice ball decorates the entrance, leaving a clear training surface.
  const ball = new T.Mesh(
    new T.SphereGeometry(0.021, 32, 24),
    new T.MeshStandardMaterial({ color: 0xff8707, roughness: 0.38 }),
  )
  ball.position.set(0.126, height + 0.021, 0.67)
  scene.add(ball)
  const contact = plane(
    0.088,
    0.059,
    0.135,
    height + 0.0008,
    0.679,
    shadow,
    true,
  )
  return { scene, camera, ball, contact }
}

export function dispose(scene: T.Scene) {
  const materials = new Set<T.Material>()
  scene.traverse((m) => {
    if (m instanceof T.Mesh) {
      m.geometry.dispose()
      for (const mat of [m.material].flat()) materials.add(mat)
    }
  })
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof T.Texture) v.dispose()
    m.dispose()
  }
}
