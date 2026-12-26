import { useEffect, useRef, useState } from 'react'
import { levels, type Difficulty } from './ai'
import type { Match, MatchOptions } from './match'
import type { Drill } from './drill'
import './match.css'

const hints = {
  初级: '回球偏慢，多打中路，适合熟悉节奏',
  中级: '攻守均衡，左右变线，寻找空档',
  高级: '快速追球，压制反手，快慢交替',
}
const formats = { 1: '单局决胜', 3: '三局两胜' }
const names = { player: '我方', ai: '对手' }

export function MatchSetup({
  difficulty,
  options,
  close,
  start,
  disabled,
}: {
  difficulty: Difficulty
  options: MatchOptions
  close: () => void
  start: (level: Difficulty, options: MatchOptions) => void
  disabled: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [level, setLevel] = useState(difficulty)
  const [format, setFormat] = useState(options.bestOf)
  const [first, setFirst] = useState(options.first)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="match-setup"
      aria-label="比赛设置"
      onClose={close}
    >
      <header>
        <span>海岛球场</span>
        <h2>正式比赛</h2>
      </header>
      <div className="match-picks">
        <fieldset>
          <legend>对手难度</legend>
          {levels.map((d) => (
            <button
              key={d}
              aria-pressed={d === level}
              onClick={() => setLevel(d)}
            >
              {d}
            </button>
          ))}
        </fieldset>
        <p>{hints[level]}</p>
        <fieldset>
          <legend>赛制</legend>
          {([1, 3] as const).map((n) => (
            <button
              key={n}
              aria-pressed={format === n}
              onClick={() => setFormat(n)}
            >
              {formats[n]}
            </button>
          ))}
        </fieldset>
        <fieldset>
          <legend>首局发球</legend>
          {(['player', 'ai'] as const).map((s) => (
            <button
              key={s}
              aria-pressed={first === s}
              onClick={() => setFirst(s)}
            >
              {names[s]}先发
            </button>
          ))}
        </fieldset>
        <p>每局 11 分，每两分换发。10 平后每分换发，净胜两分获胜。</p>
      </div>
      <footer className="game-actions">
        <button onClick={close}>返回</button>
        <button
          className="connect"
          disabled={disabled}
          onClick={() => start(level, { bestOf: format, first })}
        >
          开始比赛
        </button>
      </footer>
    </dialog>
  )
}

export function Scoreboard({
  match: m,
  difficulty,
}: {
  match: Match
  difficulty: Difficulty
}) {
  return (
    <div className="scoreboard" aria-label="比赛比分">
      <header>
        第 {m.gameNumber} 局{' '}
        <span>
          {difficulty} · {formats[m.options.bestOf]}
        </span>
      </header>
      {(['player', 'ai'] as const).map((s) => (
        <div key={s} className="score-row" data-side={s}>
          <b>{names[s]}</b>
          <span>
            {!m.gameWinner && m.server === s && (
              <i aria-label={names[s] + '发球'}>发球</i>
            )}
          </span>
          {m.options.bestOf === 3 && <small>{m.games[s]} 局</small>}
          <strong key={m.points[s]}>{m.points[s]}</strong>
        </div>
      ))}
      {m.alert && <div className="match-alert">{m.alert}</div>}
    </div>
  )
}

export function MatchCall({
  match: m,
  reason,
}: {
  match: Match
  reason: string | undefined
}) {
  if (!m.pointWinner) return null
  const who = names[m.pointWinner]
  return (
    <div
      className="match-call"
      key={m.history.length + '-' + (m.points.player + m.points.ai)}
      data-won={m.pointWinner === 'player'}
      role="status"
    >
      <strong>
        {m.winner
          ? m.winner === 'player'
            ? '比赛胜利'
            : '比赛结束'
          : m.gameWinner
            ? who + '拿下本局'
            : who + '得分'}
      </strong>
      <span>
        {reason}　{m.points.player} – {m.points.ai}
      </span>
    </div>
  )
}

export function MatchResults({
  drill,
  replay,
  exit,
  disabled,
}: {
  drill: Drill
  replay: () => void
  exit: () => void
  disabled: boolean
}) {
  const m = drill.match!
  const won = m.winner === 'player'
  const score = m.options.bestOf === 1 ? m.points : m.games
  return (
    <section className="match-results" data-won={won} aria-label="比赛结算">
      <header>
        {won && (
          <svg className="match-cup" viewBox="0 0 96 80" aria-hidden="true">
            <path
              d="M30 17H12Q14 41 38 41M66 17H84Q82 41 58 41"
              fill="none"
              stroke="#ffd354"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <path
              d="M26 9H70Q70 42 52 49V59L65 64V70H31V64L44 59V49Q26 42 26 9"
              fill="#ffce41"
              stroke="#fff6b5"
              strokeWidth="3"
            />
            <path
              d="M48 16L52 24L61 25L54 32L56 41L48 36L40 41L42 32L35 25L44 24Z"
              fill="#fffce5"
            />
          </svg>
        )}
        <span>
          {drill.difficulty} · {formats[m.options.bestOf]}
        </span>
        <h2>{won ? '你赢了！' : '再接再厉'}</h2>
      </header>
      <div className="final-score">
        我方{' '}
        <strong>
          {score.player} – {score.ai}
        </strong>{' '}
        对手
      </div>
      {m.options.bestOf === 3 && (
        <div className="game-scores">
          {m.history.map((g, i) => (
            <span key={i}>
              第 {i + 1} 局{' '}
              <b>
                {g.player} – {g.ai}
              </b>
            </span>
          ))}
        </div>
      )}
      <div className="match-stats">
        {Object.entries({
          有效击球: drill.hits,
          最长连击: drill.best,
          Perfect: drill.perfects,
          我方漏接: m.misses,
          我方出界: m.outs,
          必杀: drill.smashes,
        }).map(([label, n]) => (
          <div key={label}>
            <strong>{n}</strong>
            {label}
          </div>
        ))}
      </div>
      <footer className="game-actions">
        <button onClick={exit}>返回球场</button>
        <button
          autoFocus
          className="connect"
          disabled={disabled}
          onClick={replay}
        >
          再赛一场
        </button>
      </footer>
    </section>
  )
}
