// Coordinates are always in the player's view, positive to screen right.
export interface OpponentInput {
  round: number // 1-based rally number
  shot: number // 1-based player hit in this rally
  startX: number // metres from centre at player contact
  interceptX: number // metres from centre at the planned far contact
  availableMs: number // player contact to far contact, including the bounce
  power: number // 0..1, already locked
  short: boolean
  playerReach: number // player position, normalized -1..1
  seed: number // uint32 session seed; the planner mixes in round and shot
}

export interface OpponentPlan {
  canReturn: boolean
  reactionMs: number // 0..availableMs
  moveX: number // final position in metres, interceptX for a return
  target: number // next player reach, normalized -0.8..0.8
}

export type OpponentPlanner = (input: Readonly<OpponentInput>) => OpponentPlan
