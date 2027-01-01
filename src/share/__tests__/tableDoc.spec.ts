import { describe, expect, it } from 'vitest'
import { capture, createDoc, fromWire, merge, project, toWire } from '../tableDoc'
import type { TableDoc } from '../tableDoc'
import type { SharedGame } from '../../game/shared'

const game = (): SharedGame => ({
  round: 0,
  presetId: 'commander',
  startingLife: 40,
  playerCount: 4,
  layoutId: 'facing',
  firstPlayerId: null,
  timer: { running: false, elapsed: 0, since: 0 },
  roll: null,
  players: Array.from({ length: 6 }, (_, seat) => ({
    name: `Player ${seat + 1}`,
    hue: seat * 50,
    life: 40,
    counters: { poison: 0, energy: 0 },
    spared: false,
  })),
})

const clone = <T>(value: T): T => structuredClone(value)

/** A device with its own copy of the table. */
const device = (id: string, doc: TableDoc) => ({
  id,
  doc: clone(doc),
  see() {
    return project(this.doc)
  },
  edit(change: (view: SharedGame) => void) {
    const before = this.see()
    const after = clone(before)
    change(after)
    return capture(this.doc, id, before, after)
  },
  hear(other: { doc: TableDoc }) {
    return merge(this.doc, fromWire(clone(toWire(other.doc, 0)), 0)!)
  },
})

const table = () => {
  const start = createDoc(game(), 'aaaaaaaa')
  return [device('aaaaaaaa', start), device('bbbbbbbb', start), device('cccccccc', start)] as const
}

const tap = (seat: number, delta: number) => (view: SharedGame) => {
  view.players[seat]!.life += delta
}

const newGame = (view: SharedGame) => {
  view.round += 1
  view.players.forEach((player) => {
    player.life = view.startingLife
    player.counters = { poison: 0, energy: 0 }
  })
}

describe('sharing a table', () => {
  it('starts out as the game it was made from', () => {
    expect(project(createDoc(game(), 'aaaaaaaa'))).toEqual(game())
  })

  it('adds up taps made at the same moment', () => {
    const [a, b] = table()
    a.edit(tap(0, -3))
    b.edit(tap(0, -5))

    a.hear(b)
    b.hear(a)

    expect(a.see().players[0]!.life).toBe(32)
    expect(b.see()).toEqual(a.see())
  })

  it('does not count anything twice, however often it is told', () => {
    const [a, b] = table()
    a.edit(tap(1, -4))

    expect(b.hear(a)).toBe(true)
    expect(b.hear(a)).toBe(false)
    b.edit(tap(1, -1))
    a.hear(b)
    b.hear(a)
    a.hear(b)

    expect(a.see().players[1]!.life).toBe(35)
    expect(b.see().players[1]!.life).toBe(35)
  })

  it('passes changes on between devices that only share a neighbour', () => {
    const [a, b, c] = table()
    a.edit(tap(2, -7))
    b.hear(a)
    c.hear(b)

    expect(c.see().players[2]!.life).toBe(33)
  })

  it('brings in what was tapped while a device was away', () => {
    const [a, b] = table()
    a.edit(tap(0, -1))
    a.edit(tap(0, -1))
    b.edit(tap(0, 6))
    b.edit((view) => (view.players[3]!.name = 'Edsger'))

    a.hear(b)
    b.hear(a)

    expect(a.see().players[0]!.life).toBe(44)
    expect(b.see()).toEqual(a.see())
    expect(a.see().players[3]!.name).toBe('Edsger')
  })

  it('agrees on one value when two people change the same setting', () => {
    const [a, b] = table()
    a.edit((view) => (view.players[0]!.name = 'Ada'))
    b.edit((view) => (view.players[0]!.name = 'Alan'))

    a.hear(b)
    b.hear(a)

    expect(a.see().players[0]!.name).toBe(b.see().players[0]!.name)
  })

  it('starts one new game even when two people press the button', () => {
    const [a, b] = table()
    a.edit(tap(0, -12))
    b.hear(a)
    a.edit(newGame)
    b.edit(newGame)

    a.hear(b)
    b.hear(a)

    expect(a.see().players.map(({ life }) => life)).toEqual([40, 40, 40, 40, 40, 40])
    expect(b.see()).toEqual(a.see())
  })

  it('keeps a late tap out of the next game', () => {
    const [a, b] = table()
    b.edit(tap(0, -9))
    a.edit(newGame)

    a.hear(b)
    b.hear(a)
    b.edit(tap(0, -2))
    a.hear(b)

    expect(a.see().players[0]!.life).toBe(38)
    expect(b.see().players[0]!.life).toBe(38)
  })

  it('does not owe counters that two devices took off together', () => {
    const [a, b] = table()
    const poison = (delta: number) => (view: SharedGame) => {
      view.players[0]!.counters.poison += delta
    }
    a.edit(poison(1))
    b.hear(a)
    a.edit(poison(-1))
    b.edit(poison(-1))
    a.hear(b)
    expect(a.see().players[0]!.counters.poison).toBe(0)

    a.edit(poison(1))
    expect(a.see().players[0]!.counters.poison).toBe(1)
  })

  it('ends up the same in every order, after a lot of random play', () => {
    let seed = 7
    const random = (max: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % max
    }
    const devices = table()
    for (let i = 0; i < 400; i++) {
      const actor = devices[random(3)]!
      const action = random(12)
      if (action < 6) actor.edit(tap(random(6), random(21) - 10))
      else if (action < 8) actor.edit((view) => (view.players[random(6)]!.hue = random(360)))
      else if (action === 8) actor.edit(newGame)
      else actor.hear(devices[random(3)]!)
    }
    for (let i = 0; i < 2; i++) devices.forEach((x) => devices.forEach((y) => x.hear(y)))

    expect(devices[1].see()).toEqual(devices[0].see())
    expect(devices[2].see()).toEqual(devices[0].see())
  })
})

describe('the wire', () => {
  it('sets a running timer against the clock of the receiver', () => {
    const doc = createDoc(
      { ...game(), timer: { running: true, elapsed: 0, since: 1_000 } },
      'aaaaaaaa',
    )
    const received = project(fromWire(clone(toWire(doc, 61_000)), 500_000)!)

    expect(received.timer.running).toBe(true)
    expect(500_000 - received.timer.since).toBe(60_000)
  })

  it('refuses what is not a table at all', () => {
    for (const raw of [null, 'x', 1, [], {}, { game: {} }, { game: { at: [1, '<b>'] } }]) {
      expect(fromWire(raw, 0)).toBeNull()
    }
  })

  it('drops the parts that make no sense and keeps the rest', () => {
    const raw = clone(toWire(createDoc(game(), 'aaaaaaaa'), 0)) as {
      registers: Record<string, unknown>
      tallies: Record<string, unknown>
    }
    const at = [2, 'bbbbbbbb']
    raw.registers.layoutId = { at, value: 'upside-down' }
    raw.registers.name9 = { at, value: 'Nobody' }
    raw.registers.name1 = { at, value: 'x'.repeat(99) }
    raw.registers.hue1 = { at, value: Number.NaN }
    raw.registers.playerCount = { at, value: 99 }
    raw.tallies['../../etc'] = { game: '1:aaaaaaaa', revision: 1, life: [1, 2] }
    raw.tallies.bbbbbbbb = { game: '1:aaaaaaaa', revision: 1, life: [1, 2] }

    const doc = fromWire(raw, 0)!
    const view = project(doc)
    expect(view.layoutId).toBe('facing')
    expect(view.playerCount).toBe(6)
    expect(view.players[1]!.name).toHaveLength(24)
    expect(view.players[1]!.hue).toBe(0)
    expect(doc.tallies).toEqual({})
    expect(Object.keys(doc.registers)).not.toContain('name9')
  })
})
