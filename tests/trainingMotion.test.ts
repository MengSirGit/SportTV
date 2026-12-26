import { expect, test, vi } from 'vitest'
import { Drill, type TrainingShot } from '../game/drill'
import { TrainingMotion, projectShot, defaults } from '../game/trainingMotion'
import { Engine } from '../motion/engine'
import { armDefaults } from '../motion/settings'
import { onFarTable } from '../game/aim'
import type { Sample } from '../shared/protocol'

function setup(g = new Drill(0, true)) {
  g.aim.pose(0, 0, 0, false)
  g.onPlayerHit = vi.fn()
  return g
}
function shot(
  ms: number,
  style: TrainingShot['style'] = 'drive',
): TrainingShot {
  return {
    peakMs: 1800 + ms,
    style,
    side:'forehand',
    power: 0.68,
    aim: { x: 0.32, depth: 0.95 },
  }
}
test('a late confirmation uses the peak for scoring and does not rewind or skip the return', () => {
  const g = setup()
  g.previewMotion(2440, 2560)
  g.advance(2820, true)
  const before = g.time
  expect(g.phase).toBe('drive')
  expect(g.hits).toBe(0)
  expect(g.onPlayerHit).not.toHaveBeenCalled()
  expect(g.confirmMotion(2830, shot(760))).toBe(true)
  expect(g.confirmMotion(2830, shot(770))).toBe(false)
  g.swing(2570, 100)
  g.trackPeak(2580, 100)
  g.advance(2830, true)
  expect(g.time).toBeGreaterThanOrEqual(before)
  expect(g.impact?.age).toBeCloseTo(0)
  expect(g.impact?.grade).toBe('Perfect')
  expect(g.impact?.power).toBe(0.68)
  expect(g.confirmMotion(2840, shot(780))).toBe(false)
  g.advance(3200, true)
  expect(g.onPlayerHit).toHaveBeenCalledTimes(1)
  expect(g.hits).toBe(1)
  expect(g.bounce.point.x).toBeCloseTo(0.32)
  expect(g.bounce.point.z).toBeCloseTo(-0.95)
})
test.each([539, 540, 699, 700, 820, 821, 980, 981])(
  'inclusive peak window at %i ms',
  (ms) => {
    const g = setup()
    g.previewMotion(2100, 1800 + ms)
    g.advance(2860, true)
    const ok = ms >= 540 && ms <= 980
    expect(g.confirmMotion(2900, shot(ms))).toBe(ok)
    g.advance(3150, true)
    expect(g.hits).toBe(ok ? 1 : 0)
    expect(g.perfects).toBe(ms >= 700 && ms <= 820 ? 1 : 0)
    if (!ok) expect(g.result).toBe(ms < 540 ? '挥早了' : '挥晚了')
  },
)
test('cancel, expiry and pause cannot score or carry a peak into the next ball', () => {
  for (const action of ['cancel', 'expiry', 'pause']) {
    const g = setup()
    g.previewMotion(2420, 2560)
    if (action === 'cancel') g.cancelMotion()
    if (action === 'pause') {
      g.advance(2650, false)
      expect(g.confirmMotion(2700, shot(760))).toBe(false)
      g.advance(2800, true)
      g.aim.pose(2800, 0, 0, false)
    } else {
      g.advance(3030, true)
      if (action === 'expiry') expect(g.result).toBeUndefined()
      else expect(g.result).toBe('未挥拍')
      expect(g.confirmMotion(3351, shot(760))).toBe(false)
      g.advance(3900, true)
      expect(g.number).toBe(2)
      g.aim.pose(3900, 0, 0, false)
    }
    expect(g.confirmMotion(g.feedStartMs + 700, shot(760))).toBe(false)
    expect(g.hits).toBe(0)
    expect(g.onPlayerHit).not.toHaveBeenCalled()
  }
})
test('training controls are unavailable for mouse, rally and match', () => {
  for (const g of [
    new Drill(0),
    new Drill(0, true, undefined, 0, { difficulty: '中级' }),
    new Drill(0, true, undefined, 0, { match: { bestOf: 3, first: 'ai' } }),
  ]) {
    setup(g)
    g.previewMotion(2410, 2560)
    expect(g.confirmMotion(2790, shot(760))).toBe(false)
    expect(g.locked).toBe(false)
  }
})
test('chop flight takes longer, even a hard chop cannot consume the game bonus', () => {
  const drive = setup(),
    chop = setup()
  for (const g of [drive, chop]) {
    g.energy = 100
    g.confirmMotion(2790, shot(760, g === chop ? 'chop' : 'drive'))
    g.advance(2890, true)
  }
  expect(drive.smashes).toBe(1)
  expect(chop.smashes).toBe(0)
  expect(chop.energy).toBe(100)
  expect(chop.bounce.age).toBeLessThan(drive.bounce.age)
})

// The sensor clock starts 5 s ahead. Packets arrive 40 ms after sensing.
// Use a continuous 240 ms turn with a peak 760 ms after launch.
function pulse({
  gamma = -90,
  screenAngle = 0,
  vertical = 45,
  sign = 1,
  enabled = true,
  sync = true,
  gain = 1,
  sensitivity = 1,
  trim = 0,
  interrupt = false,
  weak = false,
  pointing = { x: 0, depth: 1.04 },
  yawScale = 1,
} = {}) {
  const m = new TrainingMotion(),
    g = setup()
  const sensor = new Engine(armDefaults, 'right', (grip) => m.useGrip(grip))
  g.aim.point = pointing
  m.attach(g)
  m.switchTo(enabled)
  m.tuning = { gain, sensitivity, trim }
  let alpha = 0
  const axis = -gamma / 90
  for (let seq = 0; seq < 206; seq++) {
    const now = seq * 16,
      u = (now - 2432) / 240,
      p = u >= 0 && u <= 1 ? Math.sin(Math.PI * u) ** 2 : 0
    if (seq === 100 && sync) m.sync(1590, 6600, 1610)
    alpha += sign * yawScale * 900 * p * 0.016
    const s: Sample = {
      v: 1,
      type: 'sample',
      seq,
      tMs: now + 5000,
      orientationTMs: now + 5000,
      orientation: { alpha, beta: 0, gamma },
      screenAngle,
      accel: {
        x: weak ? 0 : vertical * axis * p,
        y: weak ? 0 : 55 * axis * p,
        z: 0,
      },
      accelGravity: null,
      rotationRate: { alpha: 0, beta: sign * 900 * axis * p, gamma: 0 },
    }
    sensor.feed(s)
    m.feed(s, now + 40)
    if (seq === 165 && interrupt) {
      m.switchTo(false)
      m.switchTo(true)
    }
    g.advance(now + 40, true)
  }
  return { g, m }
}
test('either landscape grip and screen rotation give the same side and peak', () => {
  for (const gamma of [-90, 90])
    for (const screenAngle of [0, 90, 270]) {
      const { m, g } = pulse({ gamma, screenAngle })
      expect(m.alpha?.label).toBe('正手攻球')
      expect(m.alpha?.ms).toBe(760)
      expect(m.alpha?.delay).toBeGreaterThan(150)
      expect(g.impact?.grade).toBe('Perfect')
      expect(g.onPlayerHit).toHaveBeenCalledTimes(1)
    }
})
test('changing phone pointing, yaw amplitude or gain does not steer an automatic return', () => {
  const base = pulse().m.alpha!
  const { g, m } = pulse({
    gain: 1.4,
    pointing: { x: -0.72, depth: 0.14 },
    yawScale: 0.55,
  })
  expect(m.alpha?.label).toBe(base.label)
  expect(m.alpha?.aim).toEqual(base.aim)
  expect(g.impact?.power).toBeCloseTo(base.power * 1.4)
  expect(g.bounce.point.x).toBeCloseTo(g.trainingContactX)
  expect(g.bounce.point.z).toBeCloseTo(-1.05)
  expect(g.placement).toEqual(base.aim)
  expect(g.aimingNext).toBe(false)
  expect(g.canAim).toBe(false)
  m.switchTo(false)
  expect(g.aimingNext).toBe(true)
  expect(g.placement.x).toBe(-0.72)
  expect(g.bounce.point.x).toBeCloseTo(base.aim.x)
})
test('automatic flight needs no pointing origin and never waits for manual centering', () => {
  const m = new TrainingMotion(),
    g = new Drill(0, true)
  m.switchTo(true)
  m.attach(g)
  expect(g.centering).toBe(false)
  expect(g.zone).toBeUndefined()
  g.advance(2500, true)
  expect(g.feedStartMs).toBe(1800)
  g.swing(2550, 60)
  expect(g.locked).toBe(false)
  expect(g.confirmMotion(2800, shot(760))).toBe(true)
  g.advance(2900, true)
  expect(g.hits).toBe(1)
  g.advance(4510, true)
  m.attach(g)
  expect(g.number).toBe(2)
  expect(g.centering).toBe(false)
  expect(g.zone).toBeUndefined()
  m.switchTo(false)
  expect(g.centering).toBe(true)
})
test('timing steers, strokes set depth, and trims apply before grading and placement', () => {
  const base = pulse().m.alpha!
  const cut = pulse({ vertical: -45, sign: -1 }).m.alpha!
  expect(cut.label).toBe('反手搓球')
  expect(cut.aim.depth).toBeCloseTo(0.4)
  expect(cut.aim.x).toBeCloseTo(base.aim.x)
  expect(pulse({ sync: false }).m.alpha?.ms).toBe(800)
  const corrected = pulse({ sync: false, trim: -40 }).m.alpha!
  expect(corrected.ms).toBe(760)
  expect(corrected.aim).toEqual(base.aim)
  const late = pulse({ trim: 90 })
  expect(late.g.impact?.grade).toBe('Good')
  expect(late.g.bounce.point.x).toBeGreaterThan(base.aim.x)
  expect(pulse({ trim: 90, sensitivity: 0.5 }).g.bounce.point.x).toBeLessThan(
    late.g.bounce.point.x,
  )
  expect(pulse({ trim: -90 }).g.bounce.point.x).toBeLessThan(base.aim.x)
})
test('both hands and styles follow the same timing rule across the table', () => {
  for (const hand of ['left', 'right'] as const)
    for (const side of ['forehand', 'backhand'] as const)
      for (const style of ['chop', 'drive'] as const)
        for (const x of [-0.33, 0.33]) {
          const at = (ms: number, strength = 0.4) =>
            projectShot(
              { hand, side, style, strength },
              1800 + ms,
              1800,
              x,
              defaults,
            )!.aim
          for (const ms of [730, 760, 790]) expect(at(ms).x).toBeCloseTo(x)
          expect(at(620).x * (hand === 'right' ? 1 : -1)).toBeLessThan(-0.5)
          expect(at(900).x * (hand === 'right' ? 1 : -1)).toBeGreaterThan(0.5)
          for (let ms = 540; ms <= 980; ms += 10) {
            const aim = at(ms)
            expect(at(ms, 1)).toEqual(aim)
            expect(onFarTable(aim.x, aim.depth)).toBe(true)
            expect(aim.depth).toBe(style === 'drive' ? 1.05 : 0.4)
          }
        }
})
test('shadow mode observes without scoring, switching or filtering cancels candidates', () => {
  const shadow = pulse({ enabled: false })
  expect(shadow.m.alpha?.accepted).toBe(false)
  expect(shadow.g.hits).toBe(0)
  for (const { m, g } of [pulse({ interrupt: true }), pulse({ weak: true })]) {
    expect(m.alpha).toBeUndefined()
    expect(g.result).toBe('未挥拍')
    expect(g.onPlayerHit).not.toHaveBeenCalled()
  }
})
