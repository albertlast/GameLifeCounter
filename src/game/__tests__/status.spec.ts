import { describe, expect, it } from 'vitest'
import { findWinner, playerStatus } from '../status'
import type { Player } from '../types'

const player = (life: number, poison = 0, extra: Partial<Player> = {}): Player => ({
  id: 0,
  name: 'Ada',
  hue: 0,
  life,
  counters: { poison, energy: 0 },
  ...extra,
})

const duel = { startingLife: 20, counters: [] }
const commander = { startingLife: 40, counters: ['poison' as const] }

describe('playerStatus', () => {
  it('warns in the last quarter of the life total and ends at zero', () => {
    expect(playerStatus(player(6), duel)).toBe('ok')
    expect(playerStatus(player(5), duel)).toBe('low')
    expect(playerStatus(player(1), duel)).toBe('low')
    expect(playerStatus(player(0), duel)).toBe('out')
    expect(playerStatus(player(-3), duel)).toBe('out')
  })

  it('counts poison only while the preset shows it', () => {
    expect(playerStatus(player(40, 7), commander)).toBe('ok')
    expect(playerStatus(player(40, 8), commander)).toBe('low')
    expect(playerStatus(player(40, 10), commander)).toBe('out')
    expect(playerStatus(player(20, 10), duel)).toBe('ok')
  })

  it('never ends a game that counts up from zero', () => {
    const board = { startingLife: 0, counters: [] }
    expect(playerStatus(player(0), board)).toBe('ok')
    expect(playerStatus(player(-5), board)).toBe('ok')
  })

  it('keeps a spared player in the game, but in danger', () => {
    expect(playerStatus(player(0, 0, { spared: true }), duel)).toBe('low')
  })
})

describe('findWinner', () => {
  const table = (...lives: number[]) => lives.map((life, id) => player(life, 0, { id }))

  it('names the last player standing', () => {
    expect(findWinner(table(0, 7, -2), duel)).toBe(1)
  })

  it('stays quiet while two are left, or when everybody is out', () => {
    expect(findWinner(table(3, 7, 0), duel)).toBeNull()
    expect(findWinner(table(0, 0), duel)).toBeNull()
  })
})
