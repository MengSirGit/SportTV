// All distances are in the flight layer's 1440 × 810 reference frame.
// Animate from contact time, never from a frame counter or wall clock.
type Point = { x: number; y: number }
type Paint = CanvasRenderingContext2D
const tau = Math.PI * 2
const gold = '#ffbd22',
  ice = '#59f6ff'

function glow(ctx: Paint, x: number, y: number, size: number, color: string) {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, size)
  halo.addColorStop(0, '#ffffec')
  halo.addColorStop(0.35, color + 'bb')
  halo.addColorStop(1, color + '00')
  ctx.fillStyle = halo
  ctx.fillRect(x - size, y - size, size * 2, size * 2)
}

function bolt(ctx: Paint, color: string, width: number) {
  for (const [factor, alpha] of [
    [3.8, '45'],
    [1.7, 'cc'],
    [0.68, 'ff'],
  ] as const) {
    ctx.strokeStyle = factor < 1 ? '#fffde8' : color + alpha
    ctx.lineWidth = width * factor
    ctx.stroke()
  }
}

// Shards and branched rays emerge from behind the blade. Ordinary shots
// use a smaller burst and reserve the forked lightning for a full meter.
export function burst(ctx: Paint, age: number, power: number, smash: boolean) {
  const t = age / (smash ? 0.35 : 0.21)
  if (t >= 1) return
  const fade = 1 - t
  const reach = 1 - fade * fade
  const strength = smash ? 1.65 : 0.58 + 0.42 * power
  const color = smash ? '#ffae17' : power > 0.45 ? gold : ice
  ctx.save()
  ctx.globalAlpha = fade
  glow(ctx, 0, 0, 125 + 67 * strength, color)
  ctx.rotate(-0.23)
  if (smash) {
    ctx.lineJoin = 'round'
    for (let i = 0; i < 6; i++) {
      ctx.rotate(tau / 6)
      const length = 128 + reach * (i % 2 === 0 ? 210 : 125)
      const bend = 24 * Math.sin(i * 42 + age * 30)
      ctx.beginPath()
      ctx.moveTo(72, 0)
      ctx.lineTo(length * 0.62, -27 + bend)
      ctx.lineTo(length * 0.54, 6 + bend)
      ctx.lineTo(length * 0.82, -21)
      ctx.lineTo(length * 0.77, -5)
      ctx.lineTo(length, -62 + bend)
      bolt(ctx, i % 2 === 0 ? ice : gold, 5 * fade + 1)
    }
  }
  const count = smash ? 38 : 10 + Math.round(8 * power)
  for (let i = 0; i < count; i++) {
    ctx.rotate(tau / count)
    const size = 0.62 + 0.38 * Math.sin(781 * i)
    const radius = 83 + (40 + 100 * size) * reach * strength
    const length = (19 + 62 * size) * strength * fade
    const w = (i % 4 === 0 ? 6 : 3.5) * strength
    ctx.fillStyle = i % 3 === 0 ? '#fff' : smash && i % 2 === 0 ? ice : color
    ctx.beginPath()
    ctx.moveTo(radius, 0)
    ctx.lineTo(radius + length * 0.22, w)
    ctx.lineTo(radius + length, 0)
    ctx.lineTo(radius + length * 0.22, -w)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

// Sampled positions run from the moving ball backwards along its real arc.
// Taper the hot core and curl the two electric filaments around it.
export function lightningTrail(
  ctx: Paint,
  trail: Point[],
  r: number,
  age: number,
) {
  const { x, y } = trail[0]
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // One continuous ribbon per colour avoids seams where transparent
  // segments would otherwise overlap. Use local normals at the bounce.
  const edges = trail.map((a, i) => {
    const prev = trail[Math.max(0, i - 1)]
    const next = trail[Math.min(trail.length - 1, i + 1)]
    const dx = next.x - prev.x,
      dy = next.y - prev.y
    const w = (r * (1 - i / trail.length)) / Math.max(1, Math.hypot(dx, dy))
    return { x: a.x, y: a.y, nx: dy * w, ny: -dx * w }
  })
  for (const [size, color] of [
    [1.85, '#ff620491'],
    [1.05, '#ffc31bee'],
    [0.54, '#fffccb'],
  ] as const) {
    ctx.beginPath()
    for (const a of edges) ctx.lineTo(a.x + a.nx * size, a.y + a.ny * size)
    for (let i = edges.length - 1; i >= 0; i--) {
      const a = edges[i]
      ctx.lineTo(a.x - a.nx * size, a.y - a.ny * size)
    }
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
  }
  ctx.globalAlpha = 0.9
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i],
        b = trail[i - 1]
      const dx = a.x - b.x,
        dy = a.y - b.y
      const offset =
        (side *
          r *
          (1.4 + 0.7 * Math.sin(i * 2.4 + age * 38 + side)) *
          Math.sin((i * Math.PI) / trail.length)) /
        Math.max(1, Math.hypot(dx, dy))
      ctx.lineTo(a.x + dy * offset, a.y - dx * offset)
    }
    bolt(ctx, ice, 2.5)
  }
  glow(ctx, x, y, 3.6 * r, gold)
  ctx.restore()
}

export function shockwave(ctx: Paint, x: number, y: number, age: number) {
  const f = age / 0.24
  ctx.save()
  ctx.translate(x, y)
  ctx.globalAlpha = 1 - f
  ctx.scale(1, 0.32)
  glow(ctx, 0, 0, 80 + f * 100, gold)
  for (const [radius, color] of [
    [25 + 136 * f, gold],
    [17 + 88 * f, ice],
  ] as const) {
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, tau)
    bolt(ctx, color, 6 * (1 - f) + 1)
  }
  ctx.restore()
}
