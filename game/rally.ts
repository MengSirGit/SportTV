import { MathUtils, Vector3 } from 'three'
import type { OpponentPlan, OpponentPlanner } from './opponent'

interface Reply {
  plan: OpponentPlan
  point: Vector3
  start: number
  end: number
  from: Vector3
}

export class Rally {
  round = 1
  shot = 0
  origin?: Vector3
  reply?: Reply
  outcome?: '对手漏接' | '我方漏接' | '我方出界'
  previousReach = 0
  private nextTarget?: number

  constructor(
    private readonly planner: OpponentPlanner,
    private readonly sessionSeed: number,
  ) {}

  target(serves: number[]) {
    return this.nextTarget ?? serves[(this.round - 1) % serves.length]
  }

  serve() {
    if (this.outcome) {
      this.round++
      this.shot = 0
    }
    this.origin = this.reply = this.outcome = this.nextTarget = undefined
    this.previousReach = 0
  }

  plan(
    start: number,
    flight: number,
    point: Vector3,
    power: number,
    short: boolean,
    playerReach: number,
  ) {
    this.shot++
    const from = this.paddle(start).point
    const plan = this.planner({
      round: this.round,
      shot: this.shot,
      startX: from.x,
      interceptX: point.x,
      availableMs: flight * 1000,
      power,
      short,
      playerReach,
      // The planner mixes round and shot once. Repeating that XOR here
      // cancels both counters and makes every ball use identical rolls.
      seed: this.sessionSeed >>> 0,
    })
    this.reply = { plan, point, start, end: start + flight, from }
  }

  receive(previousReach: number) {
    const { point, plan } = this.reply!
    this.origin = point
    this.previousReach = previousReach
    this.nextTarget = plan.target
    this.reply = undefined
  }

  // The blade touches the ball at the exact join between the two flights.
  // Recover partway towards centre before the player hits the next ball.
  paddle(time: number) {
    const home = new Vector3((this.origin?.x ?? 0) * 0.25, 1.012, -1.62)
    const reply = this.reply
    if (reply) {
      const { from, start, end, point, plan } = reply
      const begin = start + plan.reactionMs / 1000
      const progress = MathUtils.smoothstep(time, begin, end)
      const goal = point.clone()
      goal.x = plan.moveX
      if (!plan.canReturn) goal.y += 0.12
      const blade = from.clone().lerp(goal, progress)
      blade.z -= 0.13 * Math.sin(Math.PI * progress)
      if (!plan.canReturn) {
        home.x = 0
        blade.lerp(home, MathUtils.smoothstep(time, end + 0.24, end + 1.1))
      }
      const stroke = plan.canReturn
        ? MathUtils.smoothstep(time, end - 0.13, end)
        : 0
      return { point: blade, stroke }
    }
    if (!this.origin) return { point: home, stroke: 0 }
    const point = this.origin
      .clone()
      .lerp(home, MathUtils.smoothstep(time, 0.08, 0.72))
    point.x *= 1 - MathUtils.smoothstep(time, 1.22, 1.9)
    const follow = Math.sin(Math.PI * MathUtils.clamp(time / 0.32, 0, 1))
    // Keep the swing compact when leaning across the far edge for a drop.
    point.z +=
      (0.16 - 0.12 * MathUtils.smoothstep(this.origin.z, -1.5, -1.02)) * follow
    point.y += 0.08 * follow
    return { point, stroke: 1 - MathUtils.smoothstep(time, 0.04, 0.36) }
  }
}
