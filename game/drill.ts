import { MathUtils, Vector3 } from 'three'
import { Rally } from './rally'
import type { OpponentPlanner } from './opponent'
import { table } from './court'
import { autoPosition } from './autoPosition'
import { Aim, zones, zoneAt, onFarTable, type Placement } from './aim'
import { armDefaults } from '../motion/settings'
import { baseFlightSeconds, powerBand, powerFromPeak } from './power'
import { opponentFor, type Difficulty } from './ai'
import { Match, type MatchOptions } from './match'
import type { Hand } from '../shared/protocol'
import type { StrokeAction, StrokePose } from './grip'
import { timingGrade } from './timing'

// Metres and seconds. Feed from behind the far edge, bounce once on
// the near half, then enter the player's striking zone.
const gravity = 9.81
const floor = table.height + 0.021
const feedZ = -table.length / 2 - 0.1
const bounceTime = 0.6
const reachTime = 0.865
const deadline = 0.98
// Keep a short run-up for the stroke animation and phone acceleration peak.
// The input time, not the end of this interval, decides whether it counts.
const driveTime = 0.09
const missTime = 1.22
const contactZ = 1.66
const firstBounce = 0.14
const startHeight = 0.14
const targets = [0.45, -0.45, 0.6, -0.32, -0.68, 0.34, 0.72, -0.52, 0.5, -0.62]
export const total = targets.length

// A normalized arm reach of 1 places the paddle 35% of a screen from
// centre. At the contact plane this corresponds to about 46 cm.
export function incoming(
  reach: number,
  t: number,
  origin?: Vector3,
  bounceAt = bounceTime,
  serve = false,
) {
  // Ease the ball through the contact zone for late strokes. Sample the
  // same parabola for the ball, its trail and the start of the return.
  if (t > reachTime) {
    const late = t - reachTime
    // Let a missed ball drop past the near edge once the last possible
    // contact has elapsed, rather than vanishing in front of the blade.
    const past = Math.max(0, t - deadline - driveTime)
    t = reachTime + late / (1 + 14 * late) + 5 * past * past
  }
  const startZ = origin?.z ?? feedZ
  // Training serves stay fixed. In a rally the partner plays wider balls
  // deeper, preserving the same bounce clock and player contact plane.
  const bounceZ = origin ? 0.56 + 0.56 * Math.abs(reach) : 0.75
  const height = origin ? origin.y - floor : startHeight
  const rise = (gravity * bounceAt) / 2 - height / bounceAt
  const rebound = (gravity * bounceAt - rise) * 0.72
  const dt = t - bounceAt
  const z =
    dt < 0
      ? startZ + ((bounceZ - startZ) * t) / bounceAt
      : bounceZ + ((contactZ - bounceZ) * dt) / (reachTime - bounceAt)
  let y =
    dt < 0
      ? height + rise * t - (gravity * t * t) / 2
      : rebound * dt - (gravity * dt * dt) / 2
  if (serve && dt < 0) {
    // Match serves must first land on the serving half.
    y =
      t < firstBounce
        ? (1 - t / firstBounce) * 0.29 + (gravity * t * (firstBounce - t)) / 2
        : (gravity * (t - firstBounce) * (bounceAt - t)) / 2
  }
  return new Vector3(
    MathUtils.lerp(
      origin?.x ?? -reach * 0.23,
      reach * 0.46,
      (z - startZ) / (contactZ - startZ),
    ),
    floor + y,
    z,
  )
}

// A drop just behind the net needs a steeper descent. Cap the arc height
// and ease horizontal travel on these shots instead of lofting off screen.
const arcDepth = (point: Placement) => Math.max(0.3, point.depth)
export function landingTime(power: number, from: Vector3, aim: Placement) {
  // At fraction u of the flight, the ball is over the net. Increase the
  // arc for short, fast shots until the bottom clears the tape by 3 cm.
  const u = from.z / (from.z + arcDepth(aim))
  const lift = table.netHeight + 0.03 - (from.y - floor) * (1 - u)
  const minimum = Math.sqrt((2 * Math.max(0, lift)) / (gravity * u * (1 - u)))
  return Math.max(baseFlightSeconds(power), minimum)
}

// Solve the vertical launch velocity for the selected point and flight time.
export function outgoing(
  from: Vector3,
  aim: Placement,
  duration: number,
  t: number,
) {
  const up = (floor - from.y) / duration + (gravity * duration) / 2
  const dt = t - duration
  const inside = onFarTable(aim.x, aim.depth)
  const y =
    dt < 0 || !inside
      ? from.y + up * t - (gravity * t * t) / 2
      : floor + (gravity * duration - up) * 0.8 * dt - (gravity * dt * dt) / 2
  if (dt === 0) return new Vector3(aim.x, floor, -aim.depth)
  let progress = t / duration
  const depth = arcDepth(aim)
  if (dt < 0 && aim.depth < depth) {
    // At t/T = from.z/(from.z+depth), z must be exactly zero.
    const exponent =
      Math.log(aim.depth / (from.z + aim.depth)) /
      Math.log(depth / (from.z + depth))
    progress = 1 - (1 - progress) ** exponent
  }
  return new Vector3(
    from.x + (aim.x - from.x) * progress,
    y,
    from.z - (from.z + aim.depth) * progress,
  )
}

// A service bounces on our half before the usual net-clearing arc.
function returnPath(
  point: Vector3,
  aim: Placement,
  power: number,
  serve: boolean,
  smash: boolean,
  chop = false,
) {
  const delay = serve ? firstBounce : 0
  // Leave enough distance to carry short serves to the opponent before
  // the second bounce. The rebound stays airborne for 0.8 * arc.
  const nearZ = Math.max(0.86, 1.34 - 1.8 * aim.depth)
  const from = serve
    ? new Vector3(
        MathUtils.lerp(
          point.x,
          aim.x,
          (point.z - nearZ) / (point.z + aim.depth),
        ),
        floor,
        nearZ,
      )
    : point
  // Traverse the same net-safe curve faster, including the rebound up to
  // the AI's contact. A service still touches the near half at 140 ms.
  const arc = landingTime(smash ? 1 : power, from, aim)
  const scale = smash ? 0.8 : chop ? 1.12 : 1
  const duration = delay + arc * scale
  const at = (elapsed: number) => {
    if (elapsed < delay) {
      const p = point.clone().lerp(from, elapsed / delay)
      p.y += (gravity * elapsed * (delay - elapsed)) / 2
      return p
    }
    return outgoing(
      from,
      aim,
      arc,
      elapsed === duration ? arc : (elapsed - delay) / scale,
    )
  }
  const intercept =
    duration +
    scale * Math.max(0.15, ((1 - aim.depth) * arc) / (from.z + aim.depth))
  return { duration, at, intercept, serve }
}

export type TrainingShot = StrokeAction & {
  peakMs: number // display clock, corrected for sensor offset and user trim
  aim: Placement
}
const confirmationLimit = 1.55

export type PlayOptions = {
  difficulty?: Difficulty
  hand?: Hand
  match?: MatchOptions
}

export type Result = '快挥' | '慢挥' | '挥早了' | '挥晚了' | '未挥拍' | '出界'
export function success(result: Result) {
  return result === '快挥' || result === '慢挥'
}
export class Drill {
  readonly rally?: Rally
  readonly match?: Match
  readonly difficulty: Difficulty
  private readonly hand: number
  private serving = false
  // After contact the shot no longer depends on the live aim. Let the phone
  // prepare the next ball straight away instead of waiting for the opponent's
  // return (the old reset happened only in prepare()).
  private nextAim = false
  onOpponentHit?: (power: number) => void
  onPlayerHit?: (
    power: number,
    band: ReturnType<typeof powerBand>,
    smash: boolean,
  ) => void
  results: Result[] = []
  readonly aim = new Aim()
  readonly placements = zones.map(() => 0)
  streak = 0
  best = 0
  hits = 0
  perfects = 0
  energy = 0
  smashes = 0
  get charged() {
    return this.energy === 100
  }
  onBounce?: (far: boolean, power: number) => void
  done = false
  paused = false
  time = -1.8
  private launch: number
  // The scoring clock never slows down. Only the presentation clock can
  // yield a few frames while an in-window candidate awaits confirmation.
  private preview?: {
    start:number
    peak?:number
    prepared?:{action:StrokeAction;at:number;duration:number}
  }
  private presentationDelay = 0
  get feedStartMs() {
    return this.launch
  }
  autoPlacement = false
  get trainingContactX() {
    return this.incoming(reachTime).x
  }
  trainingDirection(aim: Placement) {
    const dx = aim.x - this.trainingContactX
    return Math.abs(dx) < 0.12 ? '直线' : dx < 0 ? '左斜线' : '右斜线'
  }
  private index = 0
  private attempt?: {
    time: number
    peak: number
    motion?: TrainingShot
    shownContact?: number
    leadMs?:number
    serve: boolean
    aim: Placement
  }
  private contact?: {
    time: number
    point: Vector3
    fast: boolean
    smash: boolean
    power: number
    grade: ReturnType<typeof timingGrade>
    aim: Placement
    out: boolean
    path: ReturnType<typeof returnPath>
  }

  constructor(
    now: number,
    private readonly phone = false,
    planner?: OpponentPlanner,
    sessionSeed = 0,
    options: PlayOptions = {},
  ) {
    this.launch = now + 1800
    this.difficulty = options.difficulty ?? '中级'
    this.hand = options.hand === 'left' ? -1 : 1
    if (options.match) this.match = new Match(options.match)
    this.serving = this.match?.server === 'player'
    if (planner || options.match || options.difficulty)
      this.rally = new Rally(
        planner ?? opponentFor(this.difficulty, options.hand),
        sessionSeed,
      )
  }

  get waitingServe() {
    return this.serving && !this.attempt && !this.paused && !this.done
  }
  get servingStroke() {
    return this.serving && !this.done && !this.paused
  }
  private get aiServe() {
    return !!this.match && !this.rally?.origin && !this.serving
  }
  private get bounceAt() {
    // Difficulty changes the flight but keeps the same swing window.
    if (!this.rally?.origin) return bounceTime
    if (this.difficulty === '初级') return 0.66
    if (this.difficulty === '高级')
      return this.rally.shot % 3 === 0 ? 0.635 : 0.56
    return bounceTime
  }
  // Sound only. Estimate the incoming pace from the horizontal distance
  // and time to the first bounce on our side. Do not alter the flight.
  private get incomingVolume() {
    const start = this.rally?.origin
    if (!start) return this.aiServe ? 0.32 : 0
    const landing = this.incoming(this.bounceAt)
    const speed =
      Math.hypot(landing.x - start.x, landing.z - start.z) / this.bounceAt
    return MathUtils.clamp((speed - 2) / 4, 0.18, 0.94)
  }
  get target() {
    if (this.serving) return this.hand * 0.45
    return this.rally?.target(targets) ?? targets[this.index]
  }
  get locked() {
    return (this.autoPlacement || !this.nextAim) && this.hitTime !== undefined
  }
  get aimingNext() {
    return !this.autoPlacement && this.nextAim
  }
  get fast() {
    if (this.attempt?.motion) return this.attempt.motion.power >= 0.55
    return (this.attempt?.peak ?? 0) >= armDefaults.fast
  }
  get centering() {
    return this.phone && this.canAim && !this.aim.centered
  }
  get placement() {
    return this.locked ? this.attempt!.aim : this.aim.point
  }
  get zone() {
    if (this.autoPlacement && !this.locked) return
    const p = this.placement
    return zoneAt(p.x, -p.depth)
  }
  get canAim() {
    return !this.autoPlacement && this.canTrackAim
  }
  // Keep the original engine's comparison reading live in automatic mode.
  get canTrackAim() {
    return (
      !this.done &&
      !this.paused &&
      (this.nextAim || (!this.result && !this.locked && this.time <= deadline))
    )
  }
  get paddleX() {
    if (this.done || this.paused) return 0
    const previous = this.rally?.previousReach ?? 0
    return (
      (this.serving ? this.target : autoPosition(this.target, this.time)) +
      previous * (1 - MathUtils.smoothstep(this.time, 0.04, 0.5))
    )
  }
  get opponent() {
    if (!this.rally || this.paused) return
    const pose = this.rally.paddle(this.time)
    if (!this.rally.origin && !this.serving && this.time < 0.55) {
      const weight =
        MathUtils.smoothstep(this.time, -0.4, 0) *
        (1 - MathUtils.smoothstep(this.time, 0, 0.55))
      pose.point.lerp(this.incoming(0), weight)
      pose.stroke = weight
    }
    return pose
  }
  private incoming(t: number) {
    if (this.serving) return new Vector3(this.hand * 0.2, floor + 0.29, 1.55)
    return incoming(
      this.target,
      t,
      this.rally?.origin,
      this.bounceAt,
      this.aiServe,
    )
  }
  private get hitTime() {
    const a = this.attempt
    if (a?.serve) return driveTime
    if (!a || a.time < bounceTime - 0.06 || a.time > deadline) return
    return Math.max(reachTime, a.time + driveTime, a.shownContact ?? 0)
  }
  get strikePoint() {
    if (this.preview?.peak !== undefined)
      return this.incoming(Math.max(reachTime, this.preview.peak + driveTime))
    const time = this.hitTime
    if (time !== undefined) return this.contact?.point ?? this.incoming(time)
  }
  // Use the detector's real confirmation interval for the approach. The
  // ball's presentation clock slows in this interval, so it cannot time the wrist.
  prepareStroke(now:number,waitMs:number,action:StrokeAction){
    const p=this.preview
    if(!p || p.peak===undefined || this.paused || this.done)return
    const contact=this.launch+1000*Math.max(reachTime,p.peak+driveTime)
    p.prepared={action,at:now,duration:Math.max(waitMs,contact-now)}
  }

  strokePose(now:number): StrokePose|undefined {
    if(this.paused || this.done)return
    const p=this.preview?.prepared
    if(p){
      const phase=MathUtils.clamp((now-p.at)/p.duration-1,-1,-.035)
      return {...p.action,phase}
    }
    if(this.preview)return
    const a=this.attempt, contact=this.hitTime
    if(!a?.motion || contact===undefined)return
    const elapsed=(this.time-contact)*1000
    const recover=a.motion.style==='chop'?340:390
    if(elapsed>=recover)return
    const phase=elapsed<0?Math.max(-1,elapsed/(a.leadMs??150)):elapsed/recover
    return {side:a.motion.side,style:a.motion.style,power:a.motion.power,phase}
  }

  // Synchronise the end of the forward stroke with the ball. A mistimed
  // swing still animates, but never initiates a return.
  get stroke() {
    if (this.preview && !this.paused && !this.done) {
      const age = Math.max(0, this.time - this.preview.start)
      // Avoid playing a generic drive while the detector is still deciding.
      return 0.09 * MathUtils.smoothstep(age,0,0.1)
    }
    const a = this.attempt
    if (!a || this.done || this.paused || this.time <= a.time) return 0
    const peak = this.hitTime ?? a.time + (this.fast ? 0.165 : 0.215)
    const progress =
      this.time <= peak
        ? (this.time - a.time) / (peak - a.time)
        : 1 + (this.time - peak) / (this.fast ? 0.165 : 0.215)
    return progress >= 2 ? 0 : Math.sin((progress * Math.PI) / 2)
  }
  get number() {
    return this.index + 1
  }
  get result(): Result | undefined {
    return this.results[this.index]
  }
  get phase() {
    if (this.done) return 'done'
    if (this.paused) return 'paused'
    if (this.rally?.outcome) return 'over'
    if (this.waitingServe) return 'serve'
    if (this.result === '出界') return 'miss'
    if (this.contact) return 'return'
    if (this.result) return 'miss'
    if (this.time < 0) return 'ready'
    if (this.hitTime !== undefined) return 'drive'
    if (this.preview?.peak !== undefined) return 'drive'
    if (this.time > deadline) return 'late'
    return this.time < this.bounceAt ? 'feed' : 'bounce'
  }
  get message() {
    if (this.match && this.paused) return '比赛已暂停'
    if (this.waitingServe)
      return this.centering ? '回中准备发球' : '瞄准后挥拍发球'
    if (this.paused) return this.rally ? '对拉已暂停' : '训练已暂停'
    if (this.rally?.outcome)
      return this.rally.outcome === '对手漏接' ? '对手漏接' : this.result
    if (this.contact?.out) return this.result ?? '回球中'
    if (this.contact) return this.contact.fast ? '快挥 · 命中' : '慢挥 · 命中'
    if (this.result) return this.result
    if (this.hitTime !== undefined) return '挥拍中'
    if (this.preview?.peak !== undefined) return '挥拍中'
    if (this.time > deadline) return '错过了'
    if (this.time >= this.bounceAt) return '挥拍！'
    if (this.aiServe) return this.time < 0 ? '对手准备发球' : '等球落到我方'
    return this.time < 0 ? '自动走位 · 准备' : '等球落台'
  }

  // Training only. No attempt, feedback, lock or score until the detector commits.
  previewMotion(startMs: number, peakMs?: number) {
    if (
      !this.phone ||
      this.rally ||
      this.done ||
      this.paused ||
      this.result ||
      this.contact ||
      this.locked ||
      this.centering
    )
      return
    const start = (startMs - this.launch) / 1000
    if (start < 0 || start > missTime) return
    const peak =
      peakMs === undefined ? undefined : (peakMs - this.launch) / 1000
    this.preview = {
      start,
      peak: peak !== undefined && timingGrade(peak * 1000) ? peak : undefined,
    }
  }
  cancelMotion() {
    this.preview = undefined
  }
  confirmMotion(now: number, shot: TrainingShot) {
    const prepared=this.preview?.prepared
    this.cancelMotion()
    const elapsed = (now - this.launch) / 1000
    const time = Math.round((shot.peakMs - this.launch) * 1e6) / 1e9
    if (
      !this.phone ||
      this.rally ||
      this.paused ||
      this.done ||
      this.result ||
      this.contact ||
      this.locked ||
      this.centering ||
      !Number.isFinite(time) ||
      time < 0 ||
      time > missTime ||
      elapsed > confirmationLimit ||
      elapsed < 0
    )
      return false
    this.attempt = {
      time,
      peak: 0,
      serve: false,
      aim: { ...shot.aim },
      motion: shot,
      leadMs:prepared?.duration,
      shownContact: this.time,
    }
    const contact = this.hitTime
    if (contact === undefined) return false
    // If confirmation arrived after the planned contact, begin the return
    // here instead of skipping the first part of the ball's flight.
    this.presentationDelay = Math.max(0, elapsed - contact)
    return true
  }

  swing(now: number, peak: number) {
    // Opponent contacts can occur at fractional milliseconds. Keep the
    // inclusive edges stable when subtracting two floating-point timestamps.
    if (this.autoPlacement) return
    const serve = this.waitingServe
    const time = serve ? 0 : Math.round((now - this.launch) * 1e6) / 1e9
    if (
      this.paused ||
      this.done ||
      this.result ||
      (this.centering && !this.rally?.origin) ||
      time < 0 ||
      time > missTime
    )
      return
    if (serve) this.launch = now
    if (!this.locked)
      this.attempt = { time, peak, serve, aim: { ...this.aim.point } }
  }

  // Use the display receive clock, just like swing(). A slow render frame
  // must not let a peak arriving after contact change the flight.
  trackPeak(now: number, peak: number) {
    const a = this.attempt
    const contact = this.hitTime
    if (!a || a.motion || contact === undefined || this.paused || this.result)
      return
    const elapsed = (now - this.launch) / 1000
    if (elapsed >= a.time && elapsed <= contact && peak > a.peak) a.peak = peak
  }

  advance(now: number, live: boolean) {
    if (this.done) return
    if (!live) {
      this.cancelMotion()
      if (!this.paused) this.aim.reset()
      this.nextAim = false
      this.paused = true
      return
    }
    if (this.paused) {
      this.paused = false
      if (this.rally) this.restart(now)
      else if (this.result) this.next(now)
      else this.prepare(now)
      return
    }
    if (this.waitingServe) {
      // An untimed player serve starts only on an actual swing.
      this.time = 0
      return
    }
    // If the previous stroke is still in progress, keep some preparation
    // time in reserve. Never start a feed with an uninitialised phone aim.
    if (this.centering && !this.rally?.origin && !this.contact)
      this.launch = Math.max(this.launch, now + 350)
    const previous = this.time
    const elapsed = (now - this.launch) / 1000
    if (elapsed > confirmationLimit) this.cancelMotion()
    this.time = elapsed - this.presentationDelay
    if (
      this.presentationDelay &&
      this.hitTime !== undefined &&
      this.time + 1e-9 >= this.hitTime
    )
      this.time = Math.max(this.time, this.hitTime)
    if (this.preview?.peak !== undefined && elapsed > reachTime) {
      // Let the ball approach the paddle continuously while confirmation is pending.
      const late = elapsed - reachTime
      this.time = Math.max(previous, reachTime + late / (1 + 14 * late))
    }
    if (
      this.rally &&
      !this.rally.origin &&
      !this.serving &&
      previous < 0 &&
      this.time >= 0 &&
      this.time < firstBounce
    )
      this.onOpponentHit?.(this.incomingVolume)
    if (
      this.aiServe &&
      previous < firstBounce &&
      this.time >= firstBounce &&
      this.time < firstBounce + 0.2
    )
      this.onBounce?.(true, this.incomingVolume)
    if (
      !this.serving &&
      previous < this.bounceAt &&
      this.time >= this.bounceAt &&
      this.time < this.bounceAt + 0.2
    )
      this.onBounce?.(false, this.incomingVolume)
    const a = this.attempt
    const time = this.hitTime
    if (
      !this.contact &&
      !this.result &&
      a &&
      time !== undefined &&
      this.time >= time
    ) {
      // Lock the return speed at contact, including any peak detected
      // after the phone first recognized the stroke.
      const point = this.incoming(time)
      const power = a.motion?.power ?? powerFromPeak(a.peak)
      const zone = this.zone
      const grade = a.serve ? null : timingGrade(a.time * 1000)
      // Resolve once at contact, after the phone's final peak upgrade.
      // A stroke filling the meter cannot also spend it.
      const chop = a.motion?.style === 'chop'
      const smash = !!zone && this.charged && this.fast && !chop
      const path = returnPath(point, a.aim, power, a.serve, smash, chop)
      this.contact = {
        time,
        point,
        fast: this.fast,
        smash,
        aim: a.aim,
        out: !zone,
        path,
        power,
        grade,
      }
      if (zone) {
        if (smash) {
          this.energy = 0
          this.smashes++
        } else {
          this.energy = Math.min(
            100,
            this.energy + (grade === 'Perfect' ? 30 : 20),
          )
        }
        if (grade === 'Perfect') this.perfects++
        this.placements[zones.indexOf(zone)]++
        this.results.push(this.contact.fast ? '快挥' : '慢挥')
        this.hits++
        this.best = Math.max(this.best, ++this.streak)
      }
      this.onPlayerHit?.(power, powerBand(power), smash)
      if (this.rally && zone) {
        // Give a very short drop time to reach the far player's arm.
        const flight = path.intercept
        this.rally.plan(
          time,
          flight,
          path.at(flight),
          smash ? 1 : power,
          zone.short,
          this.target,
        )
      }
      if (this.phone && zone) {
        // The player's return is now fully captured in `contact`. Start the
        // next-ball aiming while the ball is still in flight so moving the
        // phone after a hit takes effect immediately, not after the AI reply.
        // Keep the existing reference: resetting it here would adopt the
        // follow-through posture as the new centre and make the preview swing
        // towards the opposite edge as the arm returns.
        this.nextAim = true
      }
    } else if (!this.contact && !this.result && this.time > missTime) {
      this.streak = 0
      this.results.push(
        !a ? '未挥拍' : a.time < bounceTime - 0.06 ? '挥早了' : '挥晚了',
      )
      if (this.rally) this.rally.outcome = '我方漏接'
    }
    if (this.contact) {
      const landing = this.contact.time + this.contact.path.duration
      const first = this.contact.time + firstBounce
      if (
        this.serving &&
        previous < first &&
        this.time >= first &&
        this.time < first + 0.2
      )
        this.onBounce?.(false, this.contact.power)
      if (this.contact.out) {
        if (!this.result && this.time >= landing) {
          this.results.push('出界')
          this.streak = 0
          if (this.rally) this.rally.outcome = '我方出界'
        }
      } else if (
        previous < landing &&
        this.time >= landing &&
        this.time < landing + 0.2
      )
        this.onBounce?.(true, this.contact.power)
    }
    if (this.rally) {
      const reply = this.rally.reply
      if (reply && this.time >= reply.end) {
        if (reply.plan.canReturn) {
          this.rally.receive(
            this.serving ? this.target : autoPosition(this.target, reply.end),
          )
          this.serving = false
          this.onOpponentHit?.(this.incomingVolume)
          // Preserve sub-frame time so a slow frame never shifts the next window.
          this.prepare(this.launch + reply.end * 1000, 0)
          this.advance(now, true)
          return
        }
        this.rally.outcome = '对手漏接'
      }
      const end = this.contact?.out
        ? this.contact.time + this.contact.path.duration
        : (reply?.end ?? missTime)
      if (this.rally.outcome) {
        this.match?.award(this.rally.outcome)
        if (this.time >= end + (this.match?.gameWinner ? 2.5 : 1.2))
          this.restart(now)
      }
    } else if (
      this.result &&
      this.time >= 2.05 &&
      (!this.contact?.out || this.bounce.age >= 0.8)
    )
      this.next(now)
  }
  private restart(now: number) {
    if (this.match?.winner) {
      this.done = true
      return
    }
    this.match?.next()
    this.nextAim = false
    this.serving = this.match?.server === 'player'
    if (this.match) {
      this.aim.reset()
      this.streak = 0
      this.rally!.shot = 0
    }
    if (this.rally?.outcome) {
      this.streak = 0
    }
    this.rally?.serve()
    this.prepare(now)
  }
  private prepare(now: number, delay = 850) {
    // A phone pose belongs to one feed. Never replay the last accepted
    // direction if the next backswing supplies no usable samples.
    // If next-ball aiming already started after contact, keep its reference;
    // resetting it here would silently turn the player's latest pose into a
    // new centre and wipe the aiming they did during the opponent's flight.
    const keepNextAim = this.phone && this.nextAim && this.aim.centered
    if ((this.phone || this.contact?.out) && !keepNextAim) this.aim.reset()
    this.nextAim = false
    if (this.rally) this.results.length = 0
    this.time = -delay / 1000
    this.cancelMotion()
    this.presentationDelay = 0
    this.launch = now + delay
    this.attempt = undefined
    this.contact = undefined
  }
  private next(now: number) {
    if (this.number === total) this.done = true
    else {
      this.index++
      this.prepare(now)
    }
  }
  ball(t = this.time) {
    if (t < 0 || this.done || this.paused) return
    if (this.contact && t >= this.contact.time) {
      const elapsed = t - this.contact.time
      const { path } = this.contact
      if (elapsed < path.duration + (this.rally ? 0.42 : 0.22)) {
        const ball = path.at(elapsed)
        if (ball.y >= 0.021) return ball
      }
    } else if (t < missTime) return this.incoming(t)
  }
  get impact() {
    if (!this.contact) return
    const { time, point, power, grade, smash } = this.contact
    return {
      age: this.time - time,
      point,
      power,
      grade,
      smash,
      band: powerBand(power),
    }
  }
  get serviceBounce() {
    if (this.aiServe)
      return { age: this.time - firstBounce, point: this.incoming(firstBounce) }
    if (this.contact?.path.serve)
      return {
        age: this.time - this.contact.time - firstBounce,
        point: this.contact.path.at(firstBounce),
      }
  }
  get bounce() {
    const c = this.contact
    if (c) {
      const duration = c.path.duration
      return {
        age: this.time - c.time - duration,
        point: c.path.at(duration),
        out: c.out,
      }
    }
    return {
      age: this.time - this.bounceAt,
      point: this.incoming(this.bounceAt),
      out: false,
    }
  }
}
