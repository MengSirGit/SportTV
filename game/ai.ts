import type { OpponentPlanner } from './opponent'

// The default intermediate opponent. Everything is a pure function of the
// supplied shot: time in milliseconds, positions in metres, speed in m/s.
// All tuning knobs live here; parameters are explained in docs/ai-tuning.md.
export const AI_PARAMS = {
  // Visual recognition + decision time. Fast balls are read a little slower
  // and short balls need a small extra look; the seeded jitter gives
  // reproducible ball-to-ball variation.
  reactionBaseMs: 150,
  reactionPowerMs: 30,
  reactionShortMs: 6,
  reactionJitterMs: 24,
  minAvailableMs: 140,
  // Lateral paddle speed after the reaction delay.
  moveSpeedMps: 2,
  shortSpeedFactor: 0.95,
  // A missed ball leaves at least this much room between blade and ball where
  // the remaining distance allows it, so the miss is visible in the render.
  missGapM: 0.12,
  // Pressure combines how much of the movement budget is needed, how hard the
  // shot is, their interaction, and a small short-ball penalty.
  pressureEffortWeight: 0.5,
  pressurePowerWeight: 0.28,
  pressureInteractionWeight: 0.22,
  pressureShortWeight: 0.04,
  // Reproducible error chance on physically reachable balls:
  // errorBase + errorPressureScale * pressure ^ errorPressureExponent, capped.
  errorBase: 0.004,
  errorPressureScale: 0.34,
  errorPressureExponent: 1.35,
  errorMax: 0.45,
  // Return placement, normalized to the player's reach (-1..1).
  // Open: away from the player, deep angle. Body: into the player's side,
  // medium depth. Centre: near the middle with either sign. The remaining
  // probability (1 - open - body) falls into the centre group.
  targetOpenChance: 0.5,
  targetBodyChance: 0.28,
  targetOpenMin: 0.6,
  targetOpenMax: 0.8,
  targetBodyMin: 0.35,
  targetBodyMax: 0.62,
  targetCenterMin: 0.04,
  targetCenterMax: 0.2,
  targetLimit: 0.8,
} as const

const MAX_POSITION_M = 1e6
const MAX_AVAILABLE_MS = 1e6

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))
const clamp01 = (value: number) => clamp(value, 0, 1)
const lerp = (from: number, to: number, t: number) => from + (to - from) * t
const positiveZero = (value: number) => (value === 0 ? 0 : value)

// Guard against malformed sensor/clock values without clipping legitimate
// out-of-table intercepts. The wide limits only bound non-realistic input.
function finitePosition(value: number): number {
  if (Number.isFinite(value))
    return clamp(value, -MAX_POSITION_M, MAX_POSITION_M)
  if (value === Infinity) return MAX_POSITION_M
  if (value === -Infinity) return -MAX_POSITION_M
  return 0
}
function finiteAvailable(value: number): number {
  if (Number.isFinite(value)) return clamp(value, 0, MAX_AVAILABLE_MS)
  return value === Infinity ? MAX_AVAILABLE_MS : 0
}
function finitePower(value: number): number {
  if (Number.isFinite(value)) return clamp01(value)
  return value === Infinity ? 1 : 0
}
function finiteReach(value: number): number {
  if (Number.isFinite(value)) return clamp(value, -1, 1)
  return value === Infinity ? 1 : value === -Infinity ? -1 : 0
}
function positiveInt(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.max(1, Math.min(0xffffffff, Math.floor(value)))
}

// Mulberry32: small, fast, deterministic from a uint32 seed. Round and shot
// are mixed in too, so callers reusing a seed across shots still see new
// rolls. No state survives a call.
function seededRolls(seed: number, round: number, shot: number): () => number {
  let state =
    ((seed >>> 0) ^
      Math.imul(round >>> 0, 0x9e3779b1) ^
      Math.imul(shot >>> 0, 0x85ebca6b) ^
      0x6d2b79f5) >>>
    0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const levels = ['初级', '中级', '高级'] as const
export type Difficulty = (typeof levels)[number]
const profiles = {
  初级: {
    ...AI_PARAMS,
    reactionBaseMs: 215,
    moveSpeedMps: 1.52,
    errorBase: 0.08,
    errorPressureScale: 0.5,
    errorMax: 0.62,
    targetOpenChance: 0.18,
    targetBodyChance: 0.16,
    targetOpenMin: 0.36,
    targetOpenMax: 0.57,
    targetBodyMin: 0.22,
    targetBodyMax: 0.4,
  },
  中级: AI_PARAMS,
  高级: {
    ...AI_PARAMS,
    reactionBaseMs: 108,
    moveSpeedMps: 2.48,
    errorBase: 0.002,
    errorPressureScale: 0.19,
    targetOpenChance: 0.65,
    targetBodyChance: 0.15,
    targetOpenMin: 0.68,
  },
}

export function opponentFor(
  level: Difficulty,
  hand: 'left' | 'right' = 'right',
): OpponentPlanner {
  const params = profiles[level]
  return (input) => {
    const startX = finitePosition(input.startX)
    const interceptX = finitePosition(input.interceptX)
    const availableMs = finiteAvailable(input.availableMs)
    const power = finitePower(input.power)
    const playerReach = finiteReach(input.playerReach)
    const short = !!input.short
    const round = positiveInt(input.round)
    const shot = positiveInt(input.shot)
    const seed = Number.isFinite(input.seed) ? Math.floor(input.seed) >>> 0 : 0

    const {
      reactionBaseMs,
      reactionPowerMs,
      reactionShortMs,
      reactionJitterMs,
      minAvailableMs,
      moveSpeedMps,
      shortSpeedFactor,
      missGapM,
      pressureEffortWeight,
      pressurePowerWeight,
      pressureInteractionWeight,
      pressureShortWeight,
      errorBase,
      errorPressureScale,
      errorPressureExponent,
      errorMax,
      targetOpenChance,
      targetBodyChance,
      targetOpenMin,
      targetOpenMax,
      targetBodyMin,
      targetBodyMax,
      targetCenterMin,
      targetCenterMax,
      targetLimit,
    } = params

    const roll = seededRolls(seed, round, shot)
    // Fixed draw order keeps every decision reproducible. None of these rolls
    // depends on the sign of a coordinate, which preserves mirror symmetry.
    const jitterRoll = roll()
    const errorRoll = roll()
    const modeRoll = roll()
    const magnitudeRoll = roll()
    const sideRoll = roll()

    const reactionMs = Math.min(
      availableMs,
      Math.max(
        0,
        reactionBaseMs +
          reactionPowerMs * power +
          (short ? reactionShortMs : 0) +
          (jitterRoll * 2 - 1) * reactionJitterMs,
      ),
    )
    const moveMs = Math.max(0, availableMs - reactionMs)
    const speed = moveSpeedMps * (short ? shortSpeedFactor : 1)
    const maxTravel = (speed * moveMs) / 1000

    const dx = interceptX - startX
    const distance = Math.abs(dx)
    const reachable = availableMs >= minAvailableMs && distance <= maxTravel
    const effort = maxTravel > 0 ? clamp01(distance / maxTravel) : 0
    const pressure = clamp01(
      pressureEffortWeight * effort * effort +
        pressurePowerWeight * power * power +
        pressureInteractionWeight * effort * power +
        (short ? pressureShortWeight : 0),
    )
    const errorProbability = Math.min(
      errorMax,
      errorBase +
        errorPressureScale * Math.pow(pressure, errorPressureExponent),
    )
    const canReturn = reachable && errorRoll >= errorProbability

    let moveX: number
    if (canReturn) {
      // A return always meets the ball exactly, including outside the table.
      moveX = interceptX
    } else {
      // On a miss the paddle still travels toward the ball, never across it,
      // and keeps a visible gap whenever the ball is farther than that gap.
      const travel =
        distance > 0 ? Math.min(maxTravel, Math.max(0, distance - missGapM)) : 0
      moveX = startX + Math.sign(dx) * travel
    }

    // Next placement. The signed base makes every placement mirror with the
    // court; a perfectly centred state has no preferred side and aims centre.
    const signBase =
      Math.sign(playerReach) || Math.sign(interceptX) || Math.sign(startX)
    let target = 0
    if (signBase !== 0) {
      if (modeRoll < targetOpenChance) {
        target = -signBase * lerp(targetOpenMin, targetOpenMax, magnitudeRoll)
      } else if (modeRoll < targetOpenChance + targetBodyChance) {
        target = signBase * lerp(targetBodyMin, targetBodyMax, magnitudeRoll)
      } else {
        const side = sideRoll < 0.5 ? -1 : 1
        target =
          signBase *
          side *
          lerp(targetCenterMin, targetCenterMax, magnitudeRoll)
      }
      // Attack the open court first. On some of the other balls pressure
      // the player's actual backhand, mirrored for left-handed players.
      if (level === '高级' && modeRoll >= targetOpenChance && modeRoll < 0.87)
        target = (hand === 'left' ? 1 : -1) * lerp(0.55, 0.78, magnitudeRoll)
      target = clamp(target, -targetLimit, targetLimit)
    }

    return {
      canReturn,
      reactionMs,
      moveX: positiveZero(moveX),
      target: positiveZero(target),
    }
  }
}

export const planOpponent = opponentFor('中级')
