import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Lab } from '../display/lab'
import { Calibration } from '../display/Calibration'
import { Pair } from '../shared/link'
import { ArmControl } from '../motion/arm'
import {
  defaultRange,
  followThrough,
  RangeGuide,
  type ReachRange,
} from '../motion/reach'
import { RangePanel, readRange, saveRange } from './RangePanel'
import { loadModels, rendererFor } from './render'
import { Drill, success, total } from './drill'
import { levels, type Difficulty } from './ai'
import { MatchSetup, MatchResults, MatchCall, Scoreboard } from './MatchUI'
import type { MatchOptions } from './match'
import { CourtSound } from './sound'
import { arrowPoint, zones } from './aim'
import { table } from './court'
import island from './assets/island.png?inline'
import './game.css'
import { TrainingMotion } from './trainingMotion'
import { MotionPanel } from './MotionPanel'
import { EnergyMeter } from './EnergyMeter'

const icons = {
  sound: 'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  phone: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M10 18h4',
  screen: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  close: 'M5 5l14 14M19 5L5 19',
  lab: 'M9 3h6M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v4',
  center: 'M12 2v4m0 12v4M2 12h4m12 0h4M12 5a7 7 0 1 0 .01 0',
  play: 'M6 4L20 12L6 20Z',
}
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d={icons[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function phoneCanPlay(lab: Lab) {
  return (
    lab.paired &&
    lab.active &&
    !lab.lost &&
    !!lab.engine.base?.linear &&
    lab.engine.a !== null
  )
}
export default function Game() {
  const [lab] = useState(() => new Lab())
  const [motion] = useState(() => new TrainingMotion())
  const [debug, showDebug] = useState(false)
  const [audio] = useState(() => new CourtSound())
  const ranges = useRef<Partial<Record<typeof lab.hand, ReachRange>>>({})
  const field = useRef<HTMLCanvasElement>(null),
    overlay = useRef<HTMLCanvasElement>(null),
    opponent = useRef<HTMLCanvasElement>(null),
    shadow = useRef<HTMLDivElement>(null),
    bat = useRef<HTMLCanvasElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [setup, showSetup] = useState(false)
  const [difficulty, setDifficulty] = useState<Difficulty>('中级')
  const [rules, setRules] = useState<MatchOptions>({
    bestOf: 1,
    first: 'player',
  })
  const view = useRef<ReturnType<typeof rendererFor> | undefined>(undefined)
  const [loaded, ready] = useState(false),
    [failed, fail] = useState(false)
  const [full, setFull] = useState(false)
  const [, refresh] = useState(0)
  const input = useRef({
    manual: false,
    x: 0.7,
    origin: 0,
    start: -Infinity,
    fast: false,
    count: 0,
    arrow: 0,
    drill: undefined as Drill | undefined,
    hold: false,
    rallySessions: 0,
    phone: false,
    stored: undefined as boolean | undefined,
    calibration: 0,
  })
  const controls = input.current
  const manual = controls.manual && !lab.paired
  const drill = controls.drill
  const phoneReady = phoneCanPlay(lab)
  const swing = lab.engine.swing as ArmControl
  const calibration = swing.guide
  function setRange(value: ReachRange) {
    ranges.current[lab.hand] = value
    controls.stored = saveRange(lab.hand, value)
  }
  function closeGuide() {
    swing.guide = undefined
    refresh((n) => n + 1)
  }
  const count = manual
    ? controls.count
    : lab.paired
      ? swing.counts[0] + swing.counts[1]
      : 0
  function steer(e: PointerEvent<HTMLDivElement>) {
    if (!manual) return
    const rect = e.currentTarget.getBoundingClientRect()
    const u = (e.clientX - rect.left) / rect.width
    const game = controls.drill
    if (game) {
      if (!game.canAim) return
      const point = view.current?.pickPoint(
        u,
        (e.clientY - rect.top) / rect.height,
      )
      if (point) game.aim.point = point
      return
    }
    controls.x = Math.max(-1, Math.min(1, (u - 0.5) / 0.35))
  }
  function practice() {
    if (lab.paired) return
    controls.manual = true
    controls.start = -Infinity
    controls.count = 0
    controls.x = 0
    controls.arrow = 0
    refresh((n) => n + 1)
  }
  function train(versus = false, match?: MatchOptions, level = difficulty) {
    if (!lab.paired) practice()
    audio.enable()
    controls.drill = new Drill(
      performance.now(),
      lab.paired,
      undefined,
      versus ? controls.rallySessions++ : undefined,
      versus
        ? { difficulty: level, match, hand: lab.paired ? lab.hand : 'right' }
        : {},
    )
    controls.drill.onOpponentHit = (power) => audio.play('opponent', power)
    controls.drill.onPlayerHit = (power, band, smash) => {
      audio.play(smash ? 'smash' : 'bat', power)
      if (lab.paired && lab.sample && controls.drill?.zone)
        lab.vibrate(lab.sample.tMs, '命中', smash ? '重击' : band)
    }
    controls.drill.onBounce = (far, power) =>
      audio.play(far ? 'far' : 'near', power)
    controls.hold = false
    controls.phone = lab.paired
    motion.attach(lab.paired && !versus ? controls.drill : undefined)
    if (versus) showDebug(false)
    refresh((n) => n + 1)
  }
  function leave() {
    motion.attach()
    showDebug(false)
    controls.drill = undefined
    controls.hold = false
    controls.arrow = 0
    if (!lab.paired) practice()
    else refresh((n) => n + 1)
  }
  function strike(fast: boolean) {
    const now = performance.now()
    if (
      lab.paired ||
      !controls.manual ||
      controls.drill?.paused ||
      controls.drill?.done ||
      now - controls.start < 450
    )
      return
    controls.origin = controls.x
    controls.start = now
    controls.fast = fast
    controls.count++
    controls.drill?.swing(now, fast ? 80 : 15)
    refresh((n) => n + 1)
  }
  useEffect(() => {
    lab.onClockSync = (sent, phone, received) =>
      motion.sync(sent, phone, received)
    lab.onMotionReset = (hand) => motion.reset(hand)
    lab.onGripReady = (grip) => motion.useGrip(grip)
    lab.onMotionSample = (sample, now) => {
      const g = controls.drill
      if (g?.rally && motion.engine.calibrated) return
      motion.attach(
        controls.phone && !controls.hold && !g?.paused ? g : undefined,
      )
      if (!g || !controls.hold) motion.feed(sample, now)
    }
    const stop = lab.start()
    lab.onPose = ({ tMs }, now) => {
      const game = controls.drill
      if (!controls.phone || controls.hold || !game) return
      if (controls.calibration !== lab.calibrationCount) {
        controls.calibration = lab.calibrationCount
        game.aim.reset()
      }
      const { yaw, pitch, swing } = lab.engine
      if (!(swing instanceof ArmControl)) return
      const alpha = !game.rally && motion.enabled
      if (!swing.hit && !game.rally && swing.phase === '挥拍')
        motion.trackLegacy(now, swing.peakMps2)
      if (!alpha && game.locked && !swing.hit)
        game.trackPeak(now, swing.peakMps2)
      if (!game.canTrackAim) return
      const depth =
        lab.depthControl === 'face'
          ? pitch
          : lab.engine.tipElevation(
              lab.depthControl === 'tip-left' ? 'left' : 'right',
            )
      game.aim.phonePose(tMs, yaw, pitch, swing, depth)
    }
    lab.onStroke = (now) => {
      if (!controls.drill || !controls.phone) return false
      const s = lab.engine.swing as ArmControl
      if (controls.hold || controls.drill.paused) return true
      if (!controls.drill.rally) {
        motion.recordLegacy(now, s.last, s.peakMps2)
        if (motion.enabled) return true
      }
      controls.drill.swing(now, s.peakMps2)
      return true
    }
    let closed = false,
      id = 0,
      previous = performance.now()
    let lastZone: Drill['zone'] | undefined
    let lastLocked = false
    let lastCentering = false
    const render = (now: number) => {
      const s = lab.engine.swing as ArmControl
      if (lab.paired && lab.active) {
        if (s.guide?.result && controls.stored === undefined)
          setRange(s.guide.result)
        s.reach.range = ranges.current[lab.hand] ??= readRange(lab.hand)
      } else s.guide = undefined
      if (lab.paired) controls.manual = false
      if (
        controls.drill &&
        controls.phone !== lab.paired &&
        !(controls.drill.match && controls.phone)
      )
        controls.drill = undefined
      const game = controls.drill
      motion.attach(
        controls.phone && !controls.hold && !game?.paused ? game : undefined,
      )
      const fast = lab.paired ? s.speed === '快挥' : controls.fast
      if (game) {
        const live =
          controls.manual ||
          (phoneCanPlay(lab) &&
            (!!game.rally || !motion.enabled || motion.engine.calibrated))
        const phase = game.phase
        game.advance(now, live && !controls.hold)
        // A phone event can lock a shot between frames. Update the HUD with
        // the court overlay instead of waiting for the 100 ms status timer.
        if (
          phase !== game.phase ||
          lastZone !== game.zone ||
          lastLocked !== game.locked ||
          lastCentering !== game.centering
        ) {
          lastZone = game.zone
          lastLocked = game.locked
          lastCentering = game.centering
          refresh((n) => n + 1)
        }
      }
      const dt = Math.min(50, now - previous)
      previous = now
      if (controls.manual && controls.arrow)
        controls.x = Math.max(
          -1,
          Math.min(1, controls.x + dt * 0.002 * controls.arrow),
        )
      const age = (now - controls.start) / (controls.fast ? 330 : 430)
      const hitting = controls.manual && age >= 0 && age < 1
      const x = game
        ? game.paddleX
        : lab.paired
          ? lab.engine.x
          : controls.manual
            ? hitting
              ? followThrough(controls.origin, controls.x, now - controls.start)
              : controls.x
            : 0.7
      const stroke = game
        ? game.stroke
        : lab.paired
          ? s.stroke
          : hitting
            ? Math.sin(Math.PI * age)
            : 0
      view.current!.update(
        x,
        stroke,
        game ? game.fast : fast,
        !game && !controls.manual && !lab.paired,
        lab.paired && lab.hand === 'left' ? -1 : 1,
        now,
        game,
      )
      id = requestAnimationFrame(render)
    }
    loadModels()
      .then((model) => {
        if (closed) return
        view.current = rendererFor(
          field.current!,
          bat.current!,
          overlay.current!,
          shadow.current!,
          model,
          opponent.current!,
        )
        render(performance.now())
        ready(true)
      })
      .catch((err) => {
        console.error(err)
        fail(true)
      })
    const timer = setInterval(() => {
      if (lab.paired && dialog.current?.open) dialog.current.close()
      refresh((n) => n + 1)
    }, 100)
    const keyboard = (e: KeyboardEvent) => {
      if (
        !controls.manual ||
        lab.paired ||
        document.querySelector('dialog[open]')
      )
        return
      const game = controls.drill
      const typing =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      if (typing || game?.done) return
      if (game && e.code.startsWith('Arrow')) {
        if (game.canAim)
          game.aim.point = arrowPoint(
            game.placement,
            e.code,
            e.altKey || e.repeat,
          )
        e.preventDefault()
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        controls.arrow = e.code === 'ArrowLeft' ? -1 : 1
        e.preventDefault()
      }
      // TV remotes deliver Enter/OK as a keyboard activation. On the court
      // (focus is not on a button, link, or text field) treat it like Space,
      // so a D-pad-only TV session can aim and swing without a mouse.
      if (
        (e.code === 'Space' ||
          e.code === 'Enter' ||
          e.code === 'NumpadEnter') &&
        !(e.target instanceof HTMLButtonElement) &&
        !(e.target instanceof HTMLAnchorElement) &&
        !typing
      ) {
        e.preventDefault()
        if (!e.repeat) strike(e.shiftKey)
      }
    }
    const release = (e: KeyboardEvent) => {
      if (e.code.startsWith('Arrow')) controls.arrow = 0
    }
    const blur = () => {
      controls.arrow = 0
    }
    const hide = () => {
      if (document.hidden && controls.drill && !controls.drill.done) {
        controls.hold = true
        controls.drill.advance(performance.now(), false)
      }
    }
    document.addEventListener('visibilitychange', hide)
    const fullscreen = () => setFull(!!document.fullscreenElement)
    window.addEventListener('keydown', keyboard)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', blur)
    document.addEventListener('fullscreenchange', fullscreen)
    return () => {
      closed = true
      lab.onClockSync = undefined
      lab.onMotionReset = undefined
      lab.onGripReady = undefined
      lab.onMotionSample = undefined
      motion.attach()
      lab.onStroke = undefined
      lab.onPose = undefined
      stop()
      audio.close()
      cancelAnimationFrame(id)
      document.removeEventListener('visibilitychange', hide)
      clearInterval(timer)
      view.current?.close()
      view.current = undefined
      window.removeEventListener('keydown', keyboard)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', blur)
      document.removeEventListener('fullscreenchange', fullscreen)
    }
  }, [lab, controls, audio, motion])
  const side = controls.origin >= 0 ? '正手' : '反手'
  const feedback = manual
    ? side + ' · ' + (controls.fast ? '快挥' : '慢挥')
    : swing.last + ' · ' + swing.verdict
  const hint =
    drill && (manual || phoneReady)
      ? ''
      : lab.paired
        ? lab.error ||
          (!lab.active ? '手机启用或继续后，横握手机看电脑' : lab.message)
        : manual
          ? '鼠标或 ← → 移动　单击或空格慢挥　加按 Shift 快挥'
          : ''
  return (
    <div className="beach">
      <img className="wash" src={island} alt="" />
      <div
        className={'court ' + (manual ? 'mouse-play' : '')}
        onPointerMove={steer}
        onPointerDown={(e) => {
          if (!manual || e.button !== 0) return
          steer(e)
          strike(e.shiftKey)
        }}
      >
        <img
          className="pavilion"
          src={island}
          alt="海岛乒乓球场馆"
          draggable={false}
        />
        <canvas ref={field} className="table3d" aria-label="乒乓球台" />
        <canvas
          ref={opponent}
          className="opponent"
          aria-label="AI 陪练球员"
          hidden={!drill?.rally || drill.paused}
        />
        <div ref={shadow} className="ball-shade" hidden={!drill} />
        <canvas
          ref={overlay}
          className="flight"
          style={{ display: drill ? 'block' : 'none' }}
          data-phase={drill?.phase}
          aria-label="接球轨迹"
        />
        {/* The ball strikes the rubber on the table side of the blade. */}
        <canvas ref={bat} className="bat3d" aria-label="球拍" />
      </div>
      <div className="hud">
        {drill?.match ? (
          <div />
        ) : (
          <div className="wordmark">
            <i>
              Sport<span>TV</span>
            </i>
            {drill?.rally ? (
              <strong>
                {drill.difficulty === '中级' ? '' : drill.difficulty}对拉　最高{' '}
                {drill.best} 拍
              </strong>
            ) : drill ? (
              <strong>
                命中　{drill.hits} / {total}
              </strong>
            ) : (
              (manual || lab.paired) && <strong>挥拍　{count}</strong>
            )}
            {drill && !drill.rally && !drill.done && (
              <span className="game-actions">
                <button
                  className="motion-toggle"
                  aria-pressed={debug}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    showDebug((v) => !v)
                  }}
                >
                  {controls.phone && motion.missingGyro
                    ? '体感调试 · 原'
                    : controls.phone && motion.enabled
                      ? '体感调试 · 新'
                      : '体感调试'}
                </button>
              </span>
            )}
          </div>
        )}
        <div className="game-actions">
          {drill?.match && controls.phone && !lab.paired && (
            <button onClick={() => dialog.current?.showModal()}>
              重连手机
            </button>
          )}
          {drill && !drill.done && (
            <>
              <button
                title={audio.muted ? '开启音效' : '关闭音效'}
                aria-label={audio.muted ? '开启音效' : '关闭音效'}
                onClick={(e) => {
                  e.currentTarget.blur()
                  audio.muted = !audio.muted
                  audio.enable()
                  refresh((n) => n + 1)
                }}
              >
                <Icon name={audio.muted ? 'muted' : 'sound'} />
              </button>
              <button
                aria-label={
                  controls.hold && drill.match ? '继续比赛' : undefined
                }
                disabled={!manual && !phoneReady}
                onClick={(e) => {
                  e.currentTarget.blur()
                  controls.hold = !controls.hold
                  refresh((n) => n + 1)
                }}
              >
                {controls.hold
                  ? drill.match
                    ? '继续'
                    : drill.rally
                      ? '继续对拉'
                      : '继续训练'
                  : '暂停'}
              </button>
              <button onClick={leave}>
                {drill.match
                  ? '退出比赛'
                  : drill.rally
                    ? '退出对拉'
                    : '退出训练'}
              </button>
            </>
          )}
          {manual && !drill && (
            <button
              onClick={() => {
                controls.manual = false
                controls.arrow = 0
              }}
            >
              结束试挥
            </button>
          )}
          {lab.paired && (
            <button
              disabled={!lab.active}
              onClick={() => {
                lab.error = ''
                lab.calibrate()
              }}
            >
              <Icon name="center" />
              回中
            </button>
          )}
          {!drill && (
            <a href="/?lab" title="体感实验室" aria-label="体感实验室">
              <Icon name="lab" />
            </a>
          )}
          <button
            title={full ? '退出全屏' : '全屏'}
            aria-label={full ? '退出全屏' : '全屏'}
            onClick={async (e) => {
              e.currentTarget.blur()
              if (document.fullscreenElement) await document.exitFullscreen()
              else await document.documentElement.requestFullscreen()
            }}
          >
            <Icon name="screen" />
          </button>
        </div>
      </div>
      <Calibration lab={lab} />
      {drill && !drill.rally && !drill.done && debug && (
        <MotionPanel
          motion={motion}
          phone={controls.phone}
          ball={drill.number}
          close={() => showDebug(false)}
          update={() => refresh((n) => n + 1)}
        />
      )}
      {drill &&
        !drill.rally &&
        !drill.done &&
        controls.phone &&
        motion.enabled &&
        !motion.engine.calibrated &&
        !lab.calibrating &&
        !controls.hold && (
          <div className="instructions motion-wait">
            新引擎 · {motion.engine.status}，可在体感调试切回原引擎
          </div>
        )}
      {drill && !drill.done && !drill.paused && !hint && (
        <EnergyMeter drill={drill} manual={manual} />
      )}
      {setup && (
        <MatchSetup
          difficulty={difficulty}
          options={rules}
          disabled={lab.paired && !phoneReady}
          close={() => showSetup(false)}
          start={(level, options) => {
            setDifficulty(level)
            setRules(options)
            showSetup(false)
            train(true, options, level)
          }}
        />
      )}
      {drill?.match && drill.phase === 'over' && (
        <MatchCall match={drill.match} reason={drill.message} />
      )}
      <div className={drill?.match ? 'match-stack' : 'rally-slot'}>
        {drill?.match && !drill.done && (
          <Scoreboard match={drill.match} difficulty={drill.difficulty} />
        )}
        {drill &&
          !drill.done &&
          !hint &&
          !(drill.match && drill.phase === 'over') && (
            <div
              className={drill.match ? 'rally match-info' : 'rally'}
              data-phase={drill.phase}
            >
              {drill.rally ? (
                <div className="rally-count">
                  第 {drill.rally.round} 回合　连续 {drill.rally.shot} 拍
                </div>
              ) : (
                <div className="progress" aria-label={`第 ${drill.number} 球`}>
                  {Array.from({ length: total }, (_, i) => (
                    <i
                      key={i}
                      className={
                        drill.results[i]
                          ? success(drill.results[i])
                            ? 'in'
                            : 'out'
                          : drill.number === i + 1
                            ? 'next'
                            : ''
                      }
                    />
                  ))}
                </div>
              )}
              <strong aria-live="polite">
                {drill.phase === 'ready' && lab.justCalibrated
                  ? '校准成功 · 准备'
                  : drill.message}
              </strong>
              {drill.phase === 'return' && drill.zone && drill.impact && (
                <div className="impact-readout" data-band={drill.impact.band}>
                  <em>{drill.impact.grade ?? '发球'}</em>
                  <span>
                    {drill.impact.band} {Math.round(drill.impact.power * 100)}%
                  </span>
                  <div>
                    <i style={{ width: drill.impact.power * 100 + '%' }} />
                  </div>
                </div>
              )}
              {drill.waitingServe && !drill.centering && (
                <div className="rally-tip">
                  {manual
                    ? '单击或空格发球 · Shift 加力'
                    : '前臂轻指落点，向前挥拍'}
                </div>
              )}
              {drill.phase === 'over' && !drill.match && (
                <div className="rally-tip">下一回合即将开始</div>
              )}
              {(drill.rally
                ? drill.rally.round === 1 && !drill.rally.shot
                : drill.number === 1) &&
                drill.phase === 'ready' && (
                  <div className="rally-tip">
                    {manual
                      ? '鼠标瞄准 · 落台后单击或空格 · Shift 加力'
                      : drill.autoPlacement
                        ? '落台再挥拍 · 正点走直线，攻深搓浅'
                        : '横握手机，屏幕朝侧面，落台再挥拍'}
                  </div>
                )}
              {!drill.rally &&
                drill.streak >= 2 &&
                drill.phase === 'return' && <b>{drill.streak} 连中</b>}
            </div>
          )}
      </div>
      {drill?.autoPlacement &&
        !drill.done &&
        !drill.paused &&
        !drill.locked && (
          <div className="aim-panel">
            <div>
              <strong>自动落点 · 攻深搓浅</strong>
              <small>
                {lab.hand === 'right'
                  ? '早挥偏左 · 正点直线 · 晚挥偏右'
                  : '早挥偏右 · 正点直线 · 晚挥偏左'}
              </small>
            </div>
          </div>
        )}
      {drill &&
        !drill.done &&
        !drill.paused &&
        !drill.rally?.outcome &&
        drill.result !== '出界' &&
        (drill.canAim || drill.locked) && (
          <div
            className="aim-panel"
            data-locked={drill.locked}
            data-out={!drill.zone}
          >
            <div className="aim-map" aria-hidden="true">
              <i
                style={{
                  left: 50 + (100 * drill.placement.x) / table.width + '%',
                  top: 100 - (200 * drill.placement.depth) / table.length + '%',
                }}
              />
            </div>
            <div>
              <strong>
                {drill.autoPlacement
                  ? '自动落点 · ' + drill.zone?.label
                  : drill.centering
                    ? drill.aimingNext
                      ? '下一拍准备'
                      : '收拍准备'
                    : `${drill.locked ? '已锁定' : drill.aimingNext ? '下一拍' : '瞄准'} · ${drill.zone?.label ?? '界外'}`}
              </strong>
              <small>
                {drill.autoPlacement
                  ? drill.trainingDirection(drill.placement) +
                    ' · 距网 ' +
                    (drill.placement.depth * 100).toFixed(0) +
                    ' cm'
                  : !drill.zone
                    ? drill.locked
                      ? '落点在台外'
                      : '红圈在台外，向内调整'
                    : drill.aimingNext && !drill.centering
                      ? '移动手机，继续瞄准下一拍'
                      : manual
                        ? '鼠标指向落点 · Alt + 方向键微调'
                        : drill.centering
                          ? drill.aimingNext
                            ? '继续收拍，下一拍就绪后会显示准星'
                            : drill.rally?.origin
                              ? '可直接挥拍，默认中深'
                              : '回到身体中央，放松横握'
                          : lab.depthControl === 'face'
                            ? '屏幕略朝上打浅 · 略朝下打深'
                            : '抬高前端打深 · 压低前端打浅'}
              </small>
            </div>
          </div>
        )}
      {drill?.done && drill.match && (
        <MatchResults
          drill={drill}
          disabled={!manual && !phoneReady}
          replay={() => train(true, rules)}
          exit={leave}
        />
      )}
      {drill?.done && !drill.match && (
        <section className="drill-results">
          <h2>接球训练完成</h2>
          <strong>
            {drill.hits} <small>/ {total} 球</small>
          </strong>
          <p>
            最高连中 {drill.best} 球　快挥{' '}
            {drill.results.filter((r) => r === '快挥').length}　慢挥{' '}
            {drill.results.filter((r) => r === '慢挥').length}
            {'　'}出界 {drill.results.filter((r) => r === '出界').length} 球
            {drill.smashes > 0 && `　必杀 ${drill.smashes} 次`}
          </p>
          <div className="placements" aria-label="六区落点分布">
            {zones.map((zone, i) => (
              <span
                key={zone.label}
                className={drill.placements[i] ? 'placed' : ''}
              >
                {zone.label} <b>{drill.placements[i]}</b>
              </span>
            ))}
          </div>
          <div className="perfect-total">Perfect　{drill.perfects} 球</div>
          <div className="game-actions">
            <button
              className="connect"
              disabled={!manual && !phoneReady}
              onClick={(e) => {
                e.currentTarget.blur()
                train()
              }}
            >
              再来一组
            </button>
            <button onClick={leave}>自由试挥</button>
          </div>
        </section>
      )}
      {calibration && (
        <RangePanel
          guide={calibration}
          range={swing.reach.range}
          yaw={lab.engine.yaw}
          stored={controls.stored ?? false}
          close={closeGuide}
          reset={() => {
            setRange(defaultRange)
            closeGuide()
          }}
        />
      )}
      {!calibration && !drill && count > 0 && (
        <div className="shot-feedback" aria-live="polite">
          {feedback}
        </div>
      )}
      {!drill && lab.paired && swing.phase === '辅助回中' && (
        <div className="assist-status" role="status">
          辅助回中
        </div>
      )}
      <div
        className={manual || lab.paired ? 'practice-controls' : 'game-bottom'}
      >
        {failed ? (
          <div className="instructions">
            无法加载球场，请确认 Chrome 已启用 WebGL 2 后刷新。
          </div>
        ) : !loaded ? (
          <div className="instructions">正在准备球场…</div>
        ) : (
          <>
            {hint && !lab.calibrating && (
              <div className="instructions">{hint}</div>
            )}
            <div className="game-actions">
              {!drill && !calibration && (
                <>
                  <button
                    className="connect"
                    disabled={lab.paired && !phoneReady}
                    onClick={(e) => {
                      e.currentTarget.blur()
                      showSetup(true)
                    }}
                  >
                    <Icon name="play" /> 正式比赛
                  </button>
                  <select
                    className="level-select"
                    aria-label="AI 难度"
                    value={difficulty}
                    onChange={(e) => {
                      setDifficulty(e.target.value as Difficulty)
                      e.currentTarget.blur()
                    }}
                  >
                    {levels.map((level) => (
                      <option key={level} value={level}>
                        AI · {level}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {!drill && !calibration && (
                <button
                  disabled={lab.paired && !phoneReady}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    train(true)
                  }}
                >
                  AI 对拉
                </button>
              )}
              {!drill && !calibration && (
                <button
                  disabled={lab.paired && !phoneReady}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    train()
                  }}
                >
                  接球训练
                </button>
              )}
              {!drill && lab.paired && !calibration && (
                <button
                  disabled={!phoneReady}
                  onClick={() => {
                    swing.guide = new RangeGuide()
                    controls.stored = undefined
                    refresh((n) => n + 1)
                  }}
                >
                  横移校准
                </button>
              )}
              {!lab.paired && !drill && (
                <>
                  <button onClick={() => dialog.current?.showModal()}>
                    <Icon name="phone" />
                    连接手机
                  </button>
                  {!manual && (
                    <button
                      onClick={(e) => {
                        e.currentTarget.blur()
                        practice()
                      }}
                    >
                      <Icon name="mouse" />
                      鼠标试挥
                    </button>
                  )}
                </>
              )}
              {lab.paired && (!lab.active || lab.lost) && (
                <button onClick={() => lab.conn?.send({ type: 'unpair' })}>
                  断开手机
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <dialog
        ref={dialog}
        aria-label="连接手机"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close()
        }}
      >
        <button
          className="dismiss"
          aria-label="关闭"
          onClick={() => dialog.current?.close()}
        >
          <Icon name="close" />
        </button>
        <Pair invite={lab.invite} />
      </dialog>
    </div>
  )
}
