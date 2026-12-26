import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import type { Lab } from './lab'
import { ArmControl } from '../motion/arm'
function racket() {
  const g = new T.Group(),
    blade = new T.Shape()
  blade.moveTo(0, 1.43)
  blade.bezierCurveTo(0.91, 1.43, 1.21, 0.26, 0.47, -0.25)
  blade.lineTo(0.16, -0.48)
  blade.lineTo(-0.16, -0.48)
  blade.lineTo(-0.47, -0.25)
  blade.bezierCurveTo(-1.21, 0.26, -0.91, 1.43, 0, 1.43)
  function piece(
    shape: T.Shape,
    color: number,
    z: number,
    depth: number,
    bevel = 0.014,
  ) {
    const geo = new T.ExtrudeGeometry(shape, {
      depth,
      bevelSegments: 4,
      bevelThickness: bevel,
      bevelSize: bevel,
      curveSegments: 48,
    })
    const mesh = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({ color, roughness: 0.64 }),
    )
    mesh.position.z = z - depth / 2
    g.add(mesh)
    return mesh
  }
  piece(blade, 0xebb980, 0, 0.115)
  piece(blade, 0xe42b3b, 0.095, 0.05)
  piece(blade, 0x171b22, -0.095, 0.05)
  function grip(w: number, h: number) {
    const s = new T.Shape()
    s.moveTo(-w, -0.28)
    s.lineTo(w, -0.28)
    s.quadraticCurveTo(0.65 * w, -0.85, 1.13 * w, -h)
    s.lineTo(-1.13 * w, -h)
    s.quadraticCurveTo(-0.65 * w, -0.85, -w, -0.28)
    return s
  }
  piece(grip(0.142, 1.37), 0xc1864d, 0, 0.282, 0.038)
  for (const sign of [-1, 1]) {
    piece(grip(0.087, 1.37), 0x563125, sign * 0.18, 0.01, 0.004)
    piece(grip(0.022, 1.37), 0xffce83, sign * 0.192, 0.006, 0.002)
  }
  return g
}
export function Stage({ lab: l }: { lab: Lab }) {
  const ref = useRef<HTMLDivElement>(null),
    [trail, toggle] = useState(true),
    [failed, fail] = useState(false)
  const x = l.engine.x
  useEffect(() => {
    const container = ref.current!,
      scene = new T.Scene(),
      camera = new T.OrthographicCamera(-4, 4, 2, -2, 0.1, 50)
    let renderer: T.WebGLRenderer
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
    } catch {
      fail(true)
      return
    }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    const paddle = racket(),
      light = new T.DirectionalLight(0xfff1e2, 2.6),
      rim = new T.DirectionalLight(0xffeecc, 2)
    light.position.set(-3, 5, 4)
    rim.position.set(4, 2, -4)
    scene.add(
      paddle,
      light,
      rim,
      new T.HemisphereLight(0xffffff, 0xb6c2d2, 1.45),
    )
    camera.position.z = 10
    container.append(renderer.domElement)
    const offset = new T.Quaternion().setFromEuler(
      new T.Euler(-0.12, -0.38, -0.24),
    )
    let w = 0,
      frame = 0,
      dirty = true
    const resize = new ResizeObserver(() => {
      const width = container.clientWidth,
        height = container.clientHeight
      w = Math.max(2.3, (2 * width) / height)
      camera.left = -w
      camera.right = w
      camera.updateProjectionMatrix()
      renderer.setSize(width, height)
      dirty = true
    })
    resize.observe(container)
    let previous = NaN,
      previousStroke = NaN
    const fixed = new T.Quaternion()
    const rotation = new T.Quaternion()
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const pos = l.engine.x * w * 0.76
      const arm = l.engine.swing instanceof ArmControl ? l.engine.swing : null
      const pose = arm ? fixed : l.engine.q
      const stroke = arm ? arm.stroke * (arm.speed === '快挥' ? 1.4 : 1) : 0
      if (
        previous === pos &&
        previousStroke === stroke &&
        rotation.equals(pose) &&
        !dirty
      )
        return
      dirty = false
      previous = pos
      previousStroke = stroke
      rotation.copy(pose)
      paddle.position.set(pos, stroke * 0.32, -stroke)
      paddle.scale.setScalar(1 - stroke * 0.16)
      paddle.quaternion.copy(pose).multiply(offset)
      renderer.render(scene, camera)
    }
    draw()
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      renderer.domElement.remove()
      paddle.children.forEach((m) => {
        if (m instanceof T.Mesh) {
          m.geometry.dispose()
          m.material.dispose()
        }
      })
      renderer.dispose()
    }
  }, [l])
  return (
    <section className="stage">
      <div className="stagebar">
        <span className={'dot ' + (l.lost ? 'bad' : '')}>{l.message}</span>
        <label>
          <input
            type="checkbox"
            checked={trail}
            onChange={() => toggle(!trail)}
          />{' '}
          短轨迹
        </label>
      </div>
      <div className="field">
        {l.engine.swing instanceof ArmControl && (
          <div className="zones">
            <span>{l.engine.hand === 'right' ? '反手' : '正手'}</span>
            <span>{l.engine.hand === 'right' ? '正手' : '反手'}</span>
          </div>
        )}
        {l.prompt && <div className="prompt">{l.prompt}</div>}
        <div className="ruler">
          {[-100, -50, 0, 50, 100].map((n, i) => (
            <div key={n} style={{ left: i * 25 + '%' }}>
              <span>
                {n > 0 ? '+' : ''}
                {n}%
              </span>
            </div>
          ))}
          {trail &&
            l.history
              .slice(-50)
              .filter((_, i) => i % 3 === 0)
              .map((p, i) => (
                <i
                  key={i}
                  style={{ left: 50 + p.x * 50 + '%', opacity: i / 23 }}
                />
              ))}
          <strong style={{ left: 50 + x * 50 + '%' }}>
            {x > 0.0005 ? '+' : ''}
            {(x * 100).toFixed(1)}%
          </strong>
        </div>
        <div ref={ref} className="canvas">
          {failed && (
            <p style={{ position: 'absolute', left: 50 + x * 38 + '%' }}>
              ● WebGL 不可用
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
