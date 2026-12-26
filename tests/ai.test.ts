import { expect, test } from 'vitest'
import { AI_PARAMS, planOpponent } from '../game/ai'
import type { OpponentInput, OpponentPlan } from '../game/opponent'

type Scenario = Omit<OpponentInput, 'seed'>

const SEEDS = Array.from({ length: 1000 }, (_, seed) => seed)

const example: Scenario = {
  round: 1,
  shot: 1,
  startX: 0,
  interceptX: -0.06,
  availableMs: 650,
  power: 0.25,
  short: false,
  playerReach: 0.45,
}

const run = (
  input: Scenario,
  seeds: readonly number[] = SEEDS,
): OpponentPlan[] => seeds.map((seed) => planOpponent({ ...input, seed }))

const returns = (plans: OpponentPlan[]) =>
  plans.filter((plan) => plan.canReturn).length

const travelBudget = (input: Scenario, reactionMs: number) => {
  const speed =
    AI_PARAMS.moveSpeedMps * (input.short ? AI_PARAMS.shortSpeedFactor : 1)
  return (speed * Math.max(0, input.availableMs - reactionMs)) / 1000
}

// Typical deep-ball flight: 150 ms after landing + baseFlightSeconds(power).
const deepMs = (power: number) => 690 - 160 * power

// Each scenario varies one kind of pressure while keeping a realistic lateral
// layout. All are single planner inputs, not simulated rally histories.
const scenarios = {
  centralSoft: example,
  centralMedium: {
    ...example,
    interceptX: 0.12,
    availableMs: 600,
    power: 0.5,
    playerReach: 0.2,
  },
  centralHard: {
    ...example,
    interceptX: 0.1,
    availableMs: deepMs(0.9),
    power: 0.9,
    playerReach: -0.2,
  },
  wideFromCentre: {
    ...example,
    interceptX: 0.7,
    availableMs: deepMs(0.5),
    power: 0.5,
    playerReach: 0.4,
  },
  wideHardFull: {
    ...example,
    interceptX: 0.7,
    availableMs: deepMs(1),
    power: 1,
    playerReach: 0.4,
  },
  repeatedWideSlow: {
    ...example,
    startX: -0.18,
    interceptX: 0.72,
    availableMs: deepMs(0.3),
    power: 0.3,
    playerReach: 0.4,
  },
  repeatedWideMedium: {
    ...example,
    startX: -0.18,
    interceptX: 0.72,
    availableMs: deepMs(0.5),
    power: 0.5,
    playerReach: 0.4,
  },
  repeatedWideFast: {
    ...example,
    startX: -0.18,
    interceptX: 0.72,
    availableMs: deepMs(0.55),
    power: 0.55,
    playerReach: 0.4,
  },
  repeatedWideHard: {
    ...example,
    startX: 0.15,
    interceptX: -0.72,
    availableMs: deepMs(0.8),
    power: 0.8,
    playerReach: -0.4,
  },
  shortCentral: {
    ...example,
    interceptX: 0.1,
    availableMs: 575,
    power: 0.5,
    short: true,
    playerReach: 0.2,
  },
  shortWide: {
    ...example,
    startX: -0.1,
    interceptX: 0.62,
    availableMs: 560,
    power: 0.8,
    short: true,
    playerReach: 0.4,
  },
} satisfies Record<string, Scenario>

test('keeps the documented tuning parameters', () => {
  expect(AI_PARAMS).toEqual({
    reactionBaseMs: 150,
    reactionPowerMs: 30,
    reactionShortMs: 6,
    reactionJitterMs: 24,
    minAvailableMs: 140,
    moveSpeedMps: 2,
    shortSpeedFactor: 0.95,
    missGapM: 0.12,
    pressureEffortWeight: 0.5,
    pressurePowerWeight: 0.28,
    pressureInteractionWeight: 0.22,
    pressureShortWeight: 0.04,
    errorBase: 0.004,
    errorPressureScale: 0.34,
    errorPressureExponent: 1.35,
    errorMax: 0.45,
    targetOpenChance: 0.5,
    targetBodyChance: 0.28,
    targetOpenMin: 0.6,
    targetOpenMax: 0.8,
    targetBodyMin: 0.35,
    targetBodyMax: 0.62,
    targetCenterMin: 0.04,
    targetCenterMax: 0.2,
    targetLimit: 0.8,
  })
})

test('returns the complete legal plan for the documented example', () => {
  const plan = planOpponent({ ...example, seed: 42 })
  expect(plan.canReturn).toBe(true)
  expect(plan.reactionMs).toBeGreaterThan(0)
  expect(plan.reactionMs).toBeLessThanOrEqual(example.availableMs)
  expect(plan.moveX).toBe(example.interceptX)
  expect(plan.target).toBeGreaterThanOrEqual(-0.8)
  expect(plan.target).toBeLessThanOrEqual(0.8)
  expect(plan.target).not.toBe(0)
  for (const value of [plan.reactionMs, plan.moveX, plan.target]) {
    expect(Number.isFinite(value)).toBe(true)
  }
})

test('is deterministic, stateless and accepts seed 0', () => {
  const first = planOpponent({ ...example, seed: 42 })
  const snapshot = { ...example }
  expect(planOpponent({ ...example, seed: 42 })).toEqual(first)
  for (let seed = 0; seed < 8; seed++) {
    planOpponent({ ...example, seed: seed * 7919, power: 0.8, short: true })
  }
  expect(planOpponent({ ...example, seed: 42 })).toEqual(first)
  expect(example).toEqual(snapshot)

  const zero = planOpponent({ ...example, seed: 0 })
  expect(planOpponent({ ...example, seed: 0 })).toEqual(zero)
  expect(Number.isFinite(zero.reactionMs)).toBe(true)
  expect(Number.isFinite(zero.target)).toBe(true)
  const maxSeed = planOpponent({ ...example, seed: 0xffffffff })
  expect(Number.isFinite(maxSeed.reactionMs)).toBe(true)
  expect(Number.isFinite(maxSeed.moveX)).toBe(true)

  const distinct = new Set(
    SEEDS.slice(0, 64).map((seed) =>
      JSON.stringify(planOpponent({ ...example, seed })),
    ),
  )
  expect(distinct.size).toBeGreaterThan(8)
})

test('mirrors every lateral input with the same seed', () => {
  const centres: Scenario[] = [
    example,
    {
      ...example,
      startX: 0.3,
      interceptX: -0.72,
      availableMs: deepMs(0.55),
      power: 0.55,
      playerReach: 0.4,
    },
    {
      ...example,
      startX: -0.18,
      interceptX: 0.95,
      availableMs: 560,
      power: 0.3,
      short: true,
      playerReach: -0.6,
    },
    { ...example, startX: 0.1, interceptX: 0.1, power: 0.9, playerReach: 0 },
    { ...example, startX: 0, interceptX: 0, playerReach: 0 },
  ]
  for (const input of centres) {
    for (let seed = 0; seed < 128; seed++) {
      const original = planOpponent({ ...input, seed })
      const mirrored = planOpponent({
        ...input,
        seed,
        startX: -input.startX,
        interceptX: -input.interceptX,
        playerReach: -input.playerReach,
      })
      expect(mirrored.canReturn).toBe(original.canReturn)
      expect(mirrored.reactionMs).toBeCloseTo(original.reactionMs, 12)
      expect(mirrored.moveX).toBeCloseTo(-original.moveX, 12)
      expect(mirrored.target).toBeCloseTo(-original.target, 12)
    }
  }
  // With no lateral cue at all, mirror symmetry fixes the only symmetric aim.
  expect(
    planOpponent({
      ...example,
      startX: 0,
      interceptX: 0,
      playerReach: 0,
      seed: 42,
    }).target,
  ).toBe(0)
})

test('cannot organise a return with very short available time', () => {
  for (const availableMs of [0, 1, 16.7, 60, 100, 139.9]) {
    for (const interceptX of [0, 0.05, 0.7]) {
      for (let seed = 0; seed < 32; seed++) {
        const input = { ...example, interceptX, availableMs, seed }
        const plan = planOpponent(input)
        expect(plan.canReturn).toBe(false)
        expect(plan.reactionMs).toBeGreaterThanOrEqual(0)
        expect(plan.reactionMs).toBeLessThanOrEqual(availableMs)
        expect(Number.isFinite(plan.moveX)).toBe(true)
        expect(Number.isFinite(plan.target)).toBe(true)
        expect(Math.abs(plan.moveX - input.startX)).toBeLessThanOrEqual(
          (AI_PARAMS.moveSpeedMps * availableMs) / 1000 + 1e-12,
        )
      }
    }
  }
})

test('keeps every return within the movement budget and misses with a visible gap', () => {
  const inputs: Scenario[] = [
    { ...example, startX: -2, interceptX: 2, availableMs: 600, power: 0.5 },
    { ...example, startX: 0.6, interceptX: -0.9, availableMs: 300, power: 0.8 },
    {
      ...example,
      startX: 0.15,
      interceptX: -0.72,
      availableMs: deepMs(0.8),
      power: 0.8,
      playerReach: -0.4,
    },
    {
      ...example,
      startX: -0.3,
      interceptX: 0.95,
      availableMs: 660,
      power: 0.25,
    },
    { ...example, startX: 0.2, interceptX: 0.2, availableMs: 600, power: 0.95 },
  ]
  for (const input of inputs) {
    for (let seed = 0; seed < 128; seed++) {
      const plan = planOpponent({ ...input, seed })
      const budget = travelBudget(input, plan.reactionMs)
      const distance = Math.abs(input.interceptX - input.startX)
      expect(plan.reactionMs).toBeGreaterThanOrEqual(0)
      expect(plan.reactionMs).toBeLessThanOrEqual(input.availableMs)
      if (plan.canReturn) {
        expect(plan.moveX).toBe(input.interceptX)
        expect(distance).toBeLessThanOrEqual(budget + 1e-12)
      } else {
        const travelled = Math.abs(plan.moveX - input.startX)
        const gap = Math.abs(input.interceptX - plan.moveX)
        expect(travelled).toBeLessThanOrEqual(budget + 1e-12)
        expect(travelled).toBeLessThanOrEqual(distance + 1e-12)
        // The paddle moves toward the ball but never through it.
        expect(
          (plan.moveX - input.startX) * (input.interceptX - input.startX),
        ).toBeGreaterThanOrEqual(-1e-12)
        expect(
          (input.interceptX - plan.moveX) *
            (input.interceptX - input.startX),
        ).toBeGreaterThanOrEqual(-1e-12)
        expect(gap).toBeGreaterThanOrEqual(
          Math.min(distance, AI_PARAMS.missGapM) - 1e-9,
        )
        if (distance > AI_PARAMS.missGapM && budget > 0) {
          expect(travelled).toBeGreaterThan(0)
        }
      }
    }
  }
  for (const input of inputs.slice(0, 2)) {
    expect(run(input, SEEDS.slice(0, 128)).every((plan) => !plan.canReturn)).toBe(
      true,
    )
  }
})

test('sweeps the reach boundary without returning physically unreachable balls', () => {
  const speed = AI_PARAMS.moveSpeedMps
  const availableMs = 650
  const power = 0.25
  const nominalReaction =
    AI_PARAMS.reactionBaseMs + AI_PARAMS.reactionPowerMs * power
  const minReaction = nominalReaction - AI_PARAMS.reactionJitterMs
  const maxReaction = nominalReaction + AI_PARAMS.reactionJitterMs
  const comfortable =
    ((speed * (availableMs - maxReaction)) / 1000) * 0.8
  const nominal = (speed * (availableMs - nominalReaction)) / 1000
  const tooFar = (speed * (availableMs - minReaction)) / 1000 + 0.02

  const at = (interceptX: number) =>
    returns(
      run({
        ...example,
        startX: 0,
        interceptX,
        availableMs,
        power,
        short: false,
      }),
    )

  // Comfortably inside every possible reaction: only small errors remain.
  expect(at(comfortable)).toBeGreaterThanOrEqual(850)
  // Right at the nominal reaction boundary: some seeds reach, some do not.
  const boundary = at(nominal)
  expect(boundary).toBeGreaterThan(150)
  expect(boundary).toBeLessThan(700)
  // Farther than even the fastest reaction can cover: never returned.
  expect(at(tooFar)).toBe(0)
  // Mirroring the ball keeps the catch count identical.
  expect(at(-nominal)).toBe(boundary)
})

test('returns out-of-table intercepts exactly instead of clipping them to the table edge', () => {
  const halfWidth = 0.7625
  for (const side of [1, -1]) {
    const input: Scenario = {
      ...example,
      startX: 0.3 * side,
      interceptX: 1.1 * side,
      availableMs: 650,
      power: 0.25,
      playerReach: 0.2,
    }
    const plans = run(input, SEEDS.slice(0, 64))
    const made = plans.filter((plan) => plan.canReturn)
    expect(made.length).toBeGreaterThan(0)
    for (const plan of made) expect(plan.moveX).toBe(1.1 * side)

    // A miss far outside the table still moves toward the ball and is not
    // snapped back to the table edge.
    const far: Scenario = {
      ...input,
      startX: 0.5 * side,
      interceptX: 1.6 * side,
      playerReach: 0.4,
    }
    for (const plan of run(far, SEEDS.slice(0, 32))) {
      expect(plan.canReturn).toBe(false)
      expect(Math.abs(plan.moveX)).toBeGreaterThan(halfWidth)
      expect(Math.abs(plan.moveX)).toBeLessThan(1.6)
      expect(Math.sign(plan.moveX)).toBe(side)
    }
  }
})

test('varies target side and amplitude without fixed alternation or long one-sided runs', () => {
  const plans = run(example)
  const targets = plans.map((plan) => plan.target)
  const positive = targets.filter((target) => target > 0).length
  const negative = targets.filter((target) => target < 0).length
  expect(positive).toBe(360)
  expect(negative).toBe(640)
  expect(positive + negative).toBe(SEEDS.length)

  const near = targets.filter((target) => {
    const magnitude = Math.abs(target)
    return magnitude > 0 && magnitude <= 0.2
  }).length
  const medium = targets.filter((target) => {
    const magnitude = Math.abs(target)
    return magnitude > 0.2 && magnitude <= 0.6
  }).length
  const wide = targets.filter((target) => Math.abs(target) > 0.6).length
  expect(near).toBe(217)
  expect(medium).toBe(243)
  expect(wide).toBe(540)
  const magnitudes = targets.map((target) => Math.abs(target))
  const meanMagnitude =
    magnitudes.reduce((sum, magnitude) => sum + magnitude, 0) / targets.length
  expect(meanMagnitude).toBeGreaterThan(0.4)
  expect(meanMagnitude).toBeLessThan(0.65)
  expect(Math.max(...magnitudes)).toBeGreaterThan(0.75)
  expect(Math.max(...magnitudes)).toBeLessThanOrEqual(0.8)
  expect(Math.min(...magnitudes)).toBeGreaterThan(0)
  for (const target of targets) {
    expect(Number.isFinite(target)).toBe(true)
    expect(target).toBeGreaterThanOrEqual(-0.8)
    expect(target).toBeLessThanOrEqual(0.8)
  }

  // Mirroring the player's position swaps the target-side counts exactly.
  const mirrored = run({ ...example, playerReach: -example.playerReach })
  const mirroredTargets = mirrored.map((plan) => plan.target)
  expect(mirroredTargets.filter((target) => target > 0).length).toBe(negative)
  expect(mirroredTargets.filter((target) => target < 0).length).toBe(positive)

  // Even when the opponent misses, complete placement information is returned
  // and it still covers both sides.
  const missPlans = run(
    {
      ...example,
      startX: -2,
      interceptX: 2,
      availableMs: 300,
      power: 0.9,
    },
    SEEDS.slice(0, 500),
  )
  expect(missPlans.every((plan) => !plan.canReturn)).toBe(true)
  expect(
    missPlans.some((plan) => plan.target > 0) &&
      missPlans.some((plan) => plan.target < 0),
  ).toBe(true)

  // Rally-like sequence: each next player position is the previous target.
  // Seeds are fixed so the sequence is fully reproducible.
  let reach = example.playerReach
  const signs: number[] = []
  for (let shot = 1; shot <= 200; shot++) {
    const seed = Math.imul(shot + 1, 0x9e3779b1) >>> 0
    const plan = planOpponent({
      round: 1,
      shot,
      startX: 0,
      interceptX: 0,
      availableMs: 620,
      power: 0.45,
      short: false,
      playerReach: reach,
      seed,
    })
    expect(plan.target).toBeGreaterThanOrEqual(-0.8)
    expect(plan.target).toBeLessThanOrEqual(0.8)
    expect(plan.target).not.toBe(0)
    signs.push(Math.sign(plan.target))
    reach = plan.target
  }
  expect(signs.filter((sign) => sign > 0).length).toBe(96)
  expect(signs.filter((sign) => sign < 0).length).toBe(104)
  let changes = 0
  for (let i = 1; i < signs.length; i++) {
    if (signs[i] !== signs[i - 1]) changes++
  }
  expect(changes).toBe(130)
  let runLength = 1
  let maxRun = 1
  for (let i = 1; i < signs.length; i++) {
    runLength = signs[i] === signs[i - 1] ? runLength + 1 : 1
    maxRun = Math.max(maxRun, runLength)
  }
  expect(maxRun).toBe(7)
})

test('reproduces the fixed-seed catch-rate table and pressure ordering', () => {
  const expected: Record<keyof typeof scenarios, [number, number, number]> = {
    // [returns, physically reachable, reachable but failed by the error roll]
    centralSoft: [993, 1000, 7],
    centralMedium: [982, 1000, 18],
    centralHard: [946, 1000, 54],
    wideFromCentre: [875, 1000, 125],
    wideHardFull: [325, 474, 149],
    repeatedWideSlow: [857, 1000, 143],
    repeatedWideMedium: [319, 386, 67],
    repeatedWideFast: [152, 196, 44],
    repeatedWideHard: [0, 0, 0],
    shortCentral: [976, 1000, 24],
    shortWide: [373, 505, 132],
  }
  const measured = {} as Record<keyof typeof scenarios, number>
  for (const name of Object.keys(scenarios) as (keyof typeof scenarios)[]) {
    let made = 0
    let reachable = 0
    let errorMisses = 0
    for (const plan of run(scenarios[name])) {
      if (plan.canReturn) made++
      const distance = Math.abs(
        scenarios[name].interceptX - scenarios[name].startX,
      )
      const physical =
        scenarios[name].availableMs >= AI_PARAMS.minAvailableMs &&
        distance <= travelBudget(scenarios[name], plan.reactionMs)
      if (physical) {
        reachable++
        if (!plan.canReturn) errorMisses++
      }
    }
    measured[name] = made
    expect([name, made, reachable, errorMisses]).toEqual([
      name,
      ...expected[name],
    ])
  }

  // Central slow balls are reliable; pace, reaching wide and short balls add
  // pressure; sustained wide stretching and full-power wide shots break through.
  expect(measured.centralSoft).toBeGreaterThanOrEqual(990)
  expect(measured.centralMedium).toBeGreaterThanOrEqual(950)
  expect(measured.centralHard).toBeGreaterThanOrEqual(900)
  expect(measured.centralHard).toBeLessThan(measured.centralSoft)
  expect(measured.wideFromCentre).toBeLessThan(measured.centralMedium)
  expect(measured.wideHardFull).toBeLessThan(measured.centralHard - 400)
  expect(measured.repeatedWideSlow).toBeGreaterThan(700)
  expect(measured.repeatedWideMedium).toBeLessThan(
    measured.repeatedWideSlow,
  )
  expect(measured.repeatedWideFast).toBeLessThan(250)
  expect(measured.repeatedWideHard).toBeLessThan(50)
  expect(measured.shortCentral).toBeGreaterThanOrEqual(900)
  expect(measured.shortWide).toBeLessThan(measured.shortCentral - 300)
})

test('returns finite, bounded outputs for extreme and malformed numeric inputs', () => {
  const inputs: OpponentInput[] = [
    { ...example, availableMs: 0, seed: 1 },
    {
      ...example,
      availableMs: -500,
      startX: NaN,
      interceptX: Infinity,
      power: NaN,
      playerReach: NaN,
      seed: NaN,
    },
    {
      ...example,
      availableMs: Infinity,
      startX: Infinity,
      interceptX: -Infinity,
      power: Infinity,
      playerReach: Infinity,
      seed: 0xffffffff,
      round: 0,
      shot: -2,
    },
    {
      ...example,
      availableMs: 1e12,
      startX: 1e12,
      interceptX: -1e12,
      power: 1e9,
      short: true,
      playerReach: 5,
      seed: -1,
    },
    {
      ...example,
      startX: Number.MIN_VALUE,
      interceptX: -Number.MIN_VALUE,
      availableMs: Number.MIN_VALUE,
      power: Number.MIN_VALUE,
      playerReach: Number.MIN_VALUE,
      seed: 0,
    },
    { ...example, power: -Infinity, playerReach: -Infinity, seed: 7 },
  ]
  for (const input of inputs) {
    const plan = planOpponent(input)
    expect(typeof plan.canReturn).toBe('boolean')
    for (const value of [plan.reactionMs, plan.moveX, plan.target]) {
      expect(Number.isFinite(value)).toBe(true)
    }
    expect(plan.reactionMs).toBeGreaterThanOrEqual(0)
    expect(plan.target).toBeGreaterThanOrEqual(-0.8)
    expect(plan.target).toBeLessThanOrEqual(0.8)
    if (Number.isFinite(input.availableMs) && input.availableMs >= 0) {
      expect(plan.reactionMs).toBeLessThanOrEqual(input.availableMs)
    }
  }
})
