import type { CounterKind, Player } from './types'

/**
 * - `low`: one bad turn from losing.
 * - `out`: lost the game, unless the table decided otherwise (`spared`).
 */
export type PlayerStatus = 'ok' | 'low' | 'out'

export interface StatusRules {
  startingLife: number
  counters: readonly CounterKind[]
}

export const POISON_LIMIT = 10
const POISON_WARNING = 8
const LOW_LIFE_SHARE = 0.25

type Vitals = Pick<Player, 'life' | 'counters' | 'spared'>

/** Counting up from zero is a score, not a life total, so nobody can lose. */
const playsForLife = (rules: StatusRules) => rules.startingLife > 0

/** Poison left over from another preset is hidden, so it must not count. */
const poisonOf = (player: Vitals, rules: StatusRules) =>
  rules.counters.includes('poison') ? player.counters.poison : 0

export function isLethal(player: Vitals, rules: StatusRules): boolean {
  return (playsForLife(rules) && player.life <= 0) || poisonOf(player, rules) >= POISON_LIMIT
}

export function playerStatus(player: Vitals, rules: StatusRules): PlayerStatus {
  if (isLethal(player, rules) && !player.spared) return 'out'
  const lowLife = playsForLife(rules) && player.life <= rules.startingLife * LOW_LIFE_SHARE
  return lowLife || poisonOf(player, rules) >= POISON_WARNING ? 'low' : 'ok'
}

/** The last player standing, once everybody else is out. */
export function findWinner(players: readonly Player[], rules: StatusRules): number | null {
  const standing = players.filter((player) => playerStatus(player, rules) !== 'out')
  return players.length > 1 && standing.length === 1 ? standing[0]!.id : null
}
