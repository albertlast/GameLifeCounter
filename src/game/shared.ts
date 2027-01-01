import type { CounterKind } from './types'

export interface TimerState {
  running: boolean
  /** Milliseconds on the clock while it is paused. */
  elapsed: number
  /** When it would have started had it never been paused, on our own clock. */
  since: number
}

export interface SharedRoll {
  id: string
  sides: number
  value: number
}

/** What the table has in common when several devices show the same game. */
export interface SharedGame {
  /** Goes up with every new game. */
  round: number
  presetId: string
  startingLife: number
  playerCount: number
  layoutId: string
  firstPlayerId: number | null
  timer: TimerState
  roll: SharedRoll | null
  players: {
    name: string
    hue: number
    life: number
    counters: Record<CounterKind, number>
    spared: boolean
  }[]
}
