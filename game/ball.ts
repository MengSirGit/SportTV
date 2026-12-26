import { Vector3, type PerspectiveCamera, type Vector2 } from 'three'
import { burst, lightningTrail, shockwave } from './smashFx'
import { table } from './court'
import type { Drill } from './drill'

// Keep the cached court and use its camera for the moving ball, shadow
// and contact effects. The foreground hand and blade occlude this layer.
export function ballLayer(
  canvas: HTMLCanvasElement,
  shadow: HTMLDivElement,
  camera: PerspectiveCamera,
) {
  const ctx = canvas.getContext('2d')!
  const width = 1440,
    height = 810
  const p = new Vector3()
  function project(point: Vector3) {
    p.copy(point).project(camera)
    return { x: ((1 + p.x) * width) / 2, y: ((1 - p.y) * height) / 2 }
  }
  // A long miss falls behind the table. The flight canvas sits above
  // the cached court, so clip the part that would show through the wood.
  const silhouette = new Path2D()
  camera.updateMatrixWorld()
  silhouette.rect(0, 0, width, height)
  for (const [side, end] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const corner = project(
      new Vector3(
        (side * table.width) / 2,
        table.height,
        (end * table.length) / 2,
      ),
    )
    if (side === -1 && end === -1) silhouette.moveTo(corner.x, corner.y)
    else silhouette.lineTo(corner.x, corner.y)
  }
  silhouette.closePath()
  function ring(
    x: number,
    y: number,
    r: number,
    ratio: number,
    color: string,
    line: number,
  ) {
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * ratio, 0, 0, Math.PI * 2)
    ctx.lineWidth = line
    ctx.strokeStyle = color
    ctx.stroke()
  }
  function preview(game: Drill) {
    const target = game.placement
    const { x, y } = project(new Vector3(target.x, table.height, -target.depth))
    const color = !game.zone
      ? '#ff6254'
      : game.locked
        ? '#ffe361'
        : game.centering
          ? '#ffffff'
          : '#64ffdf'
    const radius = 37 - 8 * target.depth
    ctx.save()
    ctx.beginPath()
    ctx.ellipse(x, y, radius, radius * 0.33, 0, 0, Math.PI * 2)
    ctx.fillStyle = color + '45'
    ctx.fill()
    ring(x, y, radius, 0.33, '#05356399', 8)
    ring(x, y, radius, 0.33, color, 4)
    ring(x, y, radius * 0.46, 0.33, 'white', 2)
    ctx.beginPath()
    ctx.arc(x, y, 3, 0, Math.PI * 2)
    ctx.fillStyle = 'white'
    ctx.fill()
    ctx.restore()
  }
  function paint(game: Drill, sparkOffset: Vector2) {
    ctx.clearRect(0, 0, width, height)
    shadow.style.display = 'none'
    if (game.done || game.paused) return
    const contact = game.impact
    const ball = game.ball()
    const bounce = game.bounce
    const first = game.serviceBounce
    if (first && first.age >= 0 && first.age < 0.18) {
      const mark = project(first.point.setY(table.height))
      ctx.globalAlpha = 1 - first.age / 0.18
      ring(mark.x, mark.y, 13 + 210 * first.age, 0.36, 'white', 4)
      ctx.globalAlpha = 1
    }
    if (game.canAim || (game.locked && (!game.impact || bounce.age < 0)))
      preview(game)
    if (bounce.out && bounce.age >= 0 && bounce.age < 0.8) {
      const { x, y } = project(bounce.point.clone().setY(table.height))
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(Math.PI / 4)
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(-13, 0)
      ctx.lineTo(13, 0)
      ctx.moveTo(0, -13)
      ctx.lineTo(0, 13)
      ctx.lineWidth = 10
      ctx.strokeStyle = 'white'
      ctx.stroke()
      ctx.strokeStyle = '#e6323a'
      ctx.lineWidth = 6
      ctx.stroke()
      ctx.restore()
    } else if (bounce.age >= 0 && bounce.age < 0.24) {
      const { x, y } = project(bounce.point.clone().setY(table.height))
      if (contact?.smash) shockwave(ctx, x, y, bounce.age)
      ctx.globalAlpha = 1 - bounce.age / 0.24
      ring(x, y, 15 + 240 * bounce.age, 0.36, 'white', 5)
      ctx.globalAlpha = 1
    }
    if (!ball) return
    const { x, y } = project(ball)
    const r = project(new Vector3(ball.x + 0.024, ball.y, ball.z)).x - x
    if (
      Math.abs(ball.z) <= table.length / 2 &&
      Math.abs(ball.x) <= table.width / 2 &&
      ball.y >= table.height
    ) {
      const ground = project(new Vector3(ball.x, table.height, ball.z))
      const h = ball.y - table.height
      const radius = r * (1.25 + 2 * h)
      shadow.style.left = (100 * ground.x) / width + '%'
      shadow.style.top = (100 * ground.y) / height + '%'
      shadow.style.width = (200 * radius) / width + '%'
      shadow.style.display = 'block'
    }
    if (contact && contact.age < 0.35) {
      const origin = project(contact.point)
      ctx.save()
      ctx.translate(
        origin.x + sparkOffset.x * width,
        origin.y + sparkOffset.y * height,
      )
      burst(ctx, contact.age, contact.power, contact.smash)
      ctx.restore()
    }
    const falling = bounce.out && bounce.age > 0
    if (falling) {
      ctx.save()
      ctx.clip(silhouette, 'evenodd')
    }
    // Short trail sampled from the same path, independent of frame rate.
    if (contact?.smash) {
      const trail = [{ x, y }]
      for (let i = 1; i <= 18 && i * 0.009 <= contact.age; i++) {
        const q = game.ball(game.time - i * 0.009)
        if (q) trail.push(project(q))
      }
      lightningTrail(ctx, trail, r, contact.age)
    } else {
      for (let i = 7; i > 0; i--) {
        const t = game.time - i * 0.009
        if (contact && i * 0.009 > contact.age) continue
        const previous = game.ball(t)
        if (!previous) continue
        const q = project(previous)
        ctx.beginPath()
        ctx.arc(q.x, q.y, r * (1 - i * 0.1), 0, Math.PI * 2)
        ctx.fillStyle =
          contact?.band === '重击'
            ? '#ffbb3c91'
            : contact?.band === '正常'
              ? '#fff56d6b'
              : '#fffce442'
        ctx.fill()
      }
    }
    const skin = ctx.createRadialGradient(
      x - 0.34 * r,
      y - 0.45 * r,
      0,
      x,
      y,
      r,
    )
    skin.addColorStop(0, '#fffddd')
    skin.addColorStop(0.24, contact?.smash ? '#ffffef' : '#ffce42')
    skin.addColorStop(0.68, '#ff8b05')
    skin.addColorStop(1, '#de4705')
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = skin
    ctx.fill()
    ctx.lineWidth = contact?.smash ? 3 : 1.6
    ctx.strokeStyle = contact?.smash ? '#fff' : '#fff4b5'
    ctx.stroke()
    if (falling) ctx.restore()
  }
  return {
    resize(w: number, h: number) {
      canvas.width = w
      canvas.height = h
      ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
    },
    paint,
  }
}
