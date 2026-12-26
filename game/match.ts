export type Side = 'player' | 'ai'
export type Format = 1 | 3
export type MatchOptions = { bestOf: Format; first: Side }
export type Score = Record<Side, number>
const zero = (): Score => ({ player: 0, ai: 0 })
const other = (side: Side): Side => (side === 'player' ? 'ai' : 'player')

// The completed score stays visible until the next point starts. A pause
// during the announcement must not award the point again or skip a server.
export class Match {
  points = zero()
  readonly games = zero()
  readonly history: Score[] = []
  pointWinner?: Side
  gameWinner?: Side
  winner?: Side
  misses = 0
  outs = 0
  constructor(readonly options: MatchOptions) {}

  get gameNumber() {
    return this.history.length + (this.gameWinner ? 0 : 1)
  }
  get server() {
    const { player, ai } = this.points
    const total = player + ai
    const turns = total >= 20 ? 10 + total - 20 : Math.floor(total / 2)
    const first = this.options.first
    return (this.gameNumber - 1 + turns) % 2 ? other(first) : first
  }
  get alert() {
    if (this.gameWinner) return ''
    const { player, ai } = this.points
    if (Math.max(player, ai) < 10) return ''
    if (player === ai) return '平分 · 每分换发'
    const lead = player > ai ? 'player' : 'ai'
    const nextWins = this.games[lead] + 1 > this.options.bestOf / 2
    return (lead === 'player' ? '我方' : '对手') + (nextWins ? '赛点' : '局点')
  }
  award(outcome: '对手漏接' | '我方漏接' | '我方出界') {
    if (this.pointWinner || this.winner) return
    const side: Side = outcome === '对手漏接' ? 'player' : 'ai'
    if (outcome === '我方漏接') this.misses++
    if (outcome === '我方出界') this.outs++
    this.pointWinner = side
    const score = ++this.points[side]
    if (score < 11 || score - this.points[other(side)] < 2) return
    this.gameWinner = side
    this.history.push({ ...this.points })
    if (++this.games[side] > this.options.bestOf / 2) this.winner = side
  }
  next() {
    if (this.winner) return
    if (this.gameWinner) this.points = zero()
    this.gameWinner = this.pointWinner = undefined
  }
}
