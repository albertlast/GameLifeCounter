import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { createGameStore } from '../../game/store'
import { createTableLink } from '../link'
import { openTable } from '../openTable'
import type { ConnectionOptions } from '../useTableConnection'

/** Stands in for the network: whatever is sent reaches everybody else. */
const peers: { id: string; options: ConnectionOptions }[] = []

vi.mock('../useTableConnection', () => ({
  useTableConnection: (_link: unknown, options: ConnectionOptions) => {
    const self = { id: `peer${peers.length}`, options }
    peers.push(self)
    return {
      devices: ref([]),
      relays: ref({ open: 1, total: 1 }),
      networks: { own: new Set(), other: new Set() },
      obstacle: ref(null),
      send: (message: unknown, to?: string) => {
        const copy = JSON.stringify(message)
        for (const peer of peers) {
          if (peer === self || (to && peer.id !== to)) continue
          peer.options.onMessage?.(JSON.parse(copy))
        }
      },
    }
  },
}))

const meet = () => {
  for (const peer of peers) {
    for (const other of peers) if (other !== peer) peer.options.onDevice?.(other.id)
  }
}

const settle = async () => {
  await nextTick()
  vi.advanceTimersByTime(100)
  await nextTick()
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  peers.length = 0
})
afterEach(() => vi.useRealTimers())

const lives = (store: ReturnType<typeof createGameStore>) =>
  store.activePlayers.value.map(({ life }) => life)

/** Each browser tab has a session storage of its own; the guest's is cleared. */
const share = async () => {
  const link = createTableLink()
  const host = createGameStore({ playerCount: 3, startingLife: 40 })
  const guest = createGameStore({ playerCount: 2, startingLife: 20 })
  host.resetGame()
  guest.setLife(0, 7)
  const hostTable = openTable(host, link, 'host')
  sessionStorage.clear()
  const guestTable = openTable(guest, link, 'guest')
  meet()
  await settle()
  return { link, host, guest, hostTable, guestTable }
}

describe('openTable', () => {
  it('shows a guest the game of the host, not the other way round', async () => {
    const { host, guest, guestTable } = await share()

    expect(guestTable.ready.value).toBe(true)
    expect(lives(guest)).toEqual([40, 40, 40])
    expect(lives(host)).toEqual([40, 40, 40])
  })

  it('keeps both in step, including taps before the next update is out', async () => {
    const { host, guest } = await share()

    host.adjustLife(0, -3)
    guest.adjustLife(0, -5)
    guest.setName(1, 'Grace')
    await settle()

    expect(lives(host)).toEqual([32, 40, 40])
    expect(lives(guest)).toEqual([32, 40, 40])
    expect(host.playerAt(1)?.name).toBe('Grace')
  })

  it('shares first player, timer and dice, but not theme or vibration', async () => {
    const { host, guest } = await share()

    guest.setFirstPlayer(2)
    guest.setRoll({ id: 'r1', sides: 20, value: 17 })
    guest.timer.value = { running: true, elapsed: 0, since: Date.now() }
    guest.setTheme('arena')
    guest.setHaptics(false)
    await settle()

    expect(host.match.firstPlayerId).toBe(2)
    expect(host.match.roll?.value).toBe(17)
    expect(host.match.timer.running).toBe(true)
    expect(host.state.themeId).toBe('pulse')
    expect(host.state.haptics).toBe(true)
  })

  it('gives the guest their own game back, and the host keeps the shared one', async () => {
    const { host, guest, hostTable, guestTable } = await share()
    guest.adjustLife(1, -4)
    await settle()
    guest.setTheme('arena')

    guestTable.leave()
    expect(lives(guest)).toEqual([7, 20])
    expect(guest.state.themeId).toBe('arena')
    // Stored as well, so a reload does not bring the other game up.
    expect(createGameStore().playerAt(0)?.life).toBe(7)

    hostTable.leave()
    expect(lives(host)).toEqual([40, 36, 40])
  })

  it('does not send anything once left', async () => {
    const { host, guest, guestTable } = await share()
    guestTable.leave()

    guest.adjustLife(0, -1)
    await settle()

    expect(lives(host)).toEqual([40, 40, 40])
  })

  it('picks the table up again after a reload, without anybody else there', async () => {
    const link = createTableLink()
    const store = createGameStore({ playerCount: 2 })
    openTable(store, link, 'host')
    store.adjustLife(0, -6)
    await settle()
    peers.length = 0

    const reloaded = createGameStore({ playerCount: 2 })
    const table = openTable(reloaded, link, 'guest')

    expect(table.role).toBe('host')
    expect(table.ready.value).toBe(true)
    expect(lives(reloaded)).toEqual([14, 20])
  })

  it('ignores messages that make no sense', async () => {
    const { host } = await share()

    for (const junk of [null, 'x', { game: 1 }, []]) peers[0].options.onMessage?.(junk)
    await settle()

    expect(lives(host)).toEqual([40, 40, 40])
  })
})
