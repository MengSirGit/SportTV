export type Impact = 'bat' | 'opponent' | 'near' | 'far' | 'smash'

// A fixed sample rate bounds synthesis work even on a 96 kHz output.
export const voiceRate = 24000
const tau = 2 * Math.PI
function noise(seed: number) {
  let n = seed
  return () => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0
    return n / 2147483648 - 1
  }
}

// A ball excites several short, inharmonic resonances at once. The ball
// shell is common to the table and both paddles. Decay times are in ms.
export function impactSound(kind: Impact, power: number, variant: number) {
  if (kind === 'smash') return thunder(variant)
  const rate = voiceRate
  const p = Math.max(0, Math.min(1, power || 0))
  const bat = kind === 'bat' || kind === 'opponent'
  const snap = bat ? Math.max(0, (p - 0.36) / 0.64) : 0
  const smash = kind === 'bat' ? Math.min(1, snap * 1.3) ** 2 : 0
  const random = noise(8543 + Math.imul(variant, 78893))
  const samples = new Float32Array(Math.ceil(rate * 0.085))
  const tuning = (kind === 'opponent' ? 0.94 : 1) * (1 + random() * 0.041)
  function mode(hz: number, ms: number, level: number) {
    const step = (tau * hz * tuning * (1 + random() * 0.012)) / rate
    const decay = Math.exp(-1000 / (ms * rate))
    const phase = random() * 1.75
    const end = Math.min(samples.length, Math.ceil(rate * ms * 0.007))
    for (let i = 0; i < end; i++) {
      samples[i] += level * Math.sin(i * step + phase)
      level *= decay
    }
  }
  mode(2620 + 160 * p, 2.9, 0.27)
  mode(3460 + 180 * p, 2.2, 0.23)
  mode(5380, 1.9, 0.15 + snap * 0.26)
  if (bat) {
    // A rubber pop, the wooden blade, then a short low punch on drives.
    mode(465, 9.2, 0.24)
    mode(722, 12, 0.24)
    mode(915 + p * 45, 8.3, 0.32)
    mode(1123 + p * 110, 6.1, 0.46)
    mode(1420 + p * 110, 5, 0.27)
    mode(1940, 3.6, 0.15 + 0.3 * snap)
    mode(4140, 2.5, 0.09 + 0.36 * snap)
    mode(322, 10, 0.17 * snap)
  } else {
    mode(268, 14, 0.23)
    mode(445, 12, 0.28)
    mode(621, 10, 0.55)
    mode(787, 9, 0.25)
    mode(1070, 7.5, 0.28)
    mode(1775, 5.5, 0.24)
  }
  // Broadband impact and rubber release. Stronger contact compresses
  // the attack and excites a wider band instead of just turning it up.
  let low = 0,
    body = 0
  const bodyFilter = 1 - Math.exp((-tau * 1850) / rate)
  const filter = 1 - Math.exp((-tau * (bat ? 3800 + 3300 * snap : 3100)) / rate)
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const ms = (i * 1000) / rate
    low += filter * (random() - low)
    body += bodyFilter * (low - body)
    const release = Math.max(0, ms - 0.72)
    const crack =
      1.25 * Math.exp(-ms / 0.85) +
      (0.91 + snap * 1.18) * Math.exp(-release / 3.15)
    const attack = Math.min(1, ms / 0.085)
    const air = (low - body) * snap * 0.46 * Math.exp(-ms / 10)
    const thump =
      smash *
      0.79 *
      Math.exp(-ms / 18) *
      Math.sin(tau * (0.127 * ms + 0.88 * (1 - Math.exp(-ms / 5))))
    const v =
      (samples[i] +
        low * crack +
        body * 1.1 * Math.exp(-ms / 7) +
        air +
        thump) *
      attack
    samples[i] = Math.tanh((0.67 + 0.45 * snap) * v)
    peak = Math.max(peak, Math.abs(samples[i]))
  }
  const level =
    kind === 'bat'
      ? 0.35 + 0.45 * p
      : kind === 'opponent'
        ? 0.28 + 0.23 * p
        : kind === 'near'
          ? 0.27 + 0.11 * p
          : 0.19 + 0.11 * p
  for (let i = 0; i < samples.length; i++)
    samples[i] *= (level / peak) * Math.min(1, (samples.length - 1 - i) / 120)
  return samples
}

// Keep the dry rubber attack, then let the rush fall away before the bounce.
function thunder(variant: number) {
  const bat = impactSound('bat', 1, variant)
  const samples = new Float32Array(Math.round(voiceRate * 0.26))
  const random = noise(5193 + variant)
  let low = 0,
    high = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / voiceRate
    const glide = Math.exp(-t * 32)
    low += (0.12 + 0.6 * glide) * (random() - low)
    high += 0.08 * (low - high)
    const rush = (low - high) * 0.52 * Math.exp(-16 * t)
    const body =
      0.45 * Math.sin(tau * (69 * t + 4 * (1 - glide))) * Math.exp(-21 * t)
    const hit = (bat[i] ?? 0) + (rush + body) * Math.min(1, t * 130)
    samples[i] =
      0.85 * Math.tanh(hit * 1.42) * Math.min(1, (samples.length - i - 1) / 240)
  }
  return samples
}

// One shared stereo room impulse. Early wall reflections give the court its
// size. High frequencies die out sooner than the diffuse low-mid tail.
export function hallImpulse(rate: number, side: -1 | 1) {
  const ir = new Float32Array(Math.ceil(rate * 0.48))
  const random = noise(side === -1 ? 701 : 911)
  const reflections = [
    [8, 0.15, 0.22],
    [13, -0.11, -0.85],
    [19, 0.105, 1.6],
    [27, 0.08, -1.2],
    [36, -0.06, 2.3],
    [49, 0.046, -3.5],
  ]
  for (const [ms, level, offset] of reflections) {
    ir[Math.round((rate * (ms + side * offset)) / 1000)] = level
  }
  let low = 0
  const filter = 1 - Math.exp((-tau * 3200) / rate)
  const gain = 0.032 * Math.sqrt(48000 / rate)
  for (let i = Math.ceil(0.017 * rate); i < ir.length; i++) {
    const t = i / rate - 0.017
    const n = random()
    low += filter * (n - low)
    ir[i] +=
      gain *
      Math.min(1, t / 0.022) *
      (low * Math.exp(-t * 9) + 0.44 * (n - low) * Math.exp(-t * 16))
  }
  return ir
}

export function roomSend(kind: Impact, power: number) {
  if (kind === 'smash') return 1.45
  return kind === 'bat'
    ? 0.94 + Math.max(0, Math.min(1, power || 0)) * 0.41
    : kind === 'opponent'
      ? 1.4
      : kind === 'near'
        ? 0.88
        : 1.18
}
