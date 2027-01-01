import { computed, effectScope, ref, watch } from 'vue'
import { createDoc, capture, fromWire, merge, project, toWire } from './tableDoc'
import { wantsLocalAddress } from './address'
import { deviceName } from './deviceName'
import { randomText, toHash, TABLE_HASH } from './link'
import { useTableConnection } from './useTableConnection'
import type { SharedGame } from '../game/shared'
import type { GameStore } from '../game/store'
import type { TableDoc } from './tableDoc'
import type { TableLink } from './link'

/** Survives a reload, but not the tab: a table is for one evening. */
const SESSION_KEY = 'glc.table'
/** Gathers a burst of taps into one message. */
const SEND_DELAY = 40

export type Role = 'host' | 'guest'

interface Session {
  hash: string
  role: Role
  savedAt: number
  doc: unknown
}

function readSession(hash: string): Session | null {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as Session | null
    return session?.hash === hash ? session : null
  } catch {
    return null
  }
}

/**
 * Connects the game store to a shared table. The store stays the one thing the
 * components work with: what changes in it is recorded and sent, what arrives
 * is written back to it.
 *
 * Whoever opens a table brings their game along. A guest puts their own aside
 * and gets it back on leaving.
 */
export function openTable(store: GameStore, link: TableLink, wanted: Role) {
  const hash = toHash(TABLE_HASH, link)
  const session = readSession(hash)
  const role = session?.role ?? wanted
  // New with every page: the tallies of the old one are part of the table.
  const device = randomText(12)
  const scope = effectScope(true)

  return scope.run(() => {
    let doc: TableDoc | null = session
      ? fromWire(session.doc, session.savedAt)
      : role === 'host'
        ? createDoc(store.shared(), device)
        : null
    /** The last state of the store that `doc` knows about. */
    let seen: SharedGame | null = null
    let sending: ReturnType<typeof setTimeout> | null = null
    const ready = ref(doc !== null)

    const save = () => {
      try {
        const savedAt = Date.now()
        const entry: Session = { hash, role, savedAt, doc: doc && toWire(doc, savedAt) }
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(entry))
      } catch {
        // Without storage a reload has to fetch the table from the others.
      }
    }

    const show = () => {
      if (!doc) return
      seen = project(doc)
      store.applyShared(seen)
    }

    const broadcast = () => {
      sending ??= setTimeout(() => {
        sending = null
        save()
        if (doc) connection.send(toWire(doc, Date.now()))
      }, SEND_DELAY)
    }

    const record = () => {
      if (!doc || !seen) return
      if (!capture(doc, device, seen, store.shared())) return
      seen = project(doc)
      broadcast()
    }

    const receive = (raw: unknown) => {
      const incoming = fromWire(raw, Date.now())
      if (!incoming) return
      if (!doc) {
        doc = incoming
        show()
        save()
        ready.value = true
        return
      }
      // Taps that have not been recorded yet would be lost in `show`.
      record()
      if (!merge(doc, incoming)) return
      show()
      // Pass it on, in case somebody is connected to us but not to the sender.
      broadcast()
    }

    if (role === 'guest') store.suspendOwnGame()
    show()
    save()

    const connection = useTableConnection(link, {
      name: deviceName(navigator.userAgent, navigator.maxTouchPoints),
      reveal: wantsLocalAddress(),
      onDevice: (id) => doc && connection.send(toWire(doc, Date.now()), id),
      onMessage: receive,
    })
    watch(store.shared, record)

    const leave = () => {
      record()
      if (doc) connection.send(toWire(doc, Date.now()))
      if (sending) clearTimeout(sending)
      scope.stop()
      sessionStorage.removeItem(SESSION_KEY)
      if (role === 'guest') store.resumeOwnGame()
    }

    return {
      role,
      hash,
      /** False while a guest has not received the table yet. */
      ready,
      devices: connection.devices,
      online: computed(() => connection.relays.value.open > 0),
      networks: connection.networks,
      obstacle: connection.obstacle,
      leave,
    }
  })!
}

export type SharedTable = ReturnType<typeof openTable>
