import { computed, onScopeDispose, reactive, ref } from 'vue'
import { getRelaySockets, joinRoom } from 'trystero'
import type { DataPayload } from 'trystero'
import { countProbes, findObstacle, observedConnection, requestLocalAddress } from './address'
import { readRoute } from './route'
import type { Probes } from './address'
import type { Route } from './route'
import type { TableLink } from './link'

const APP_ID = 'albertlast.github.io/GameLifeCounter'
const POLL_INTERVAL = 2000
const LOG_LENGTH = 30
const WATCHED_CONNECTIONS = 6
/** How long a device that was asleep may take to find the others by itself. */
const WAKE_UP_TIME = 6000

export interface Device {
  id: string
  name: string
  taps: number
  route: Route
  /** Round trip in milliseconds, or null while unknown. */
  ping: number | null
}

interface Presence {
  name: string
  taps: number
}

export interface ConnectionOptions {
  name: string
  /** Ask for the real local address first, see `requestLocalAddress`. */
  reveal?: boolean
  /** Somebody new is there and can be sent to. */
  onDevice?: (id: string) => void
  onMessage?: (message: unknown) => void
}

/**
 * Joins a table and keeps track of who is there.
 *
 * Devices introduce themselves through public relays, which only see an
 * encrypted handshake. The connection itself is limited to the local network:
 * without STUN or TURN servers a browser only offers its local addresses.
 */
export function useTableConnection(
  link: TableLink,
  { name, reveal = false, onDevice, onMessage }: ConnectionOptions,
) {
  const startedAt = Date.now()
  const devices = reactive(new Map<string, Device>())
  const taps = ref(0)
  const relays = ref({ open: 0, total: 0 })
  const log = ref<string[]>([])
  const networks = reactive({ own: new Set<string>(), other: new Set<string>() })
  /** Of the attempt that got furthest. */
  const probes = ref<Probes>({ sent: 0, answered: 0, received: 0 })
  const failed = ref(false)

  let disposed = false
  let leave: () => Promise<void> | void = () => {}
  let publish = () => {}
  let send: (message: unknown, to?: string) => void = () => {}

  const note = (text: string) => {
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)
    log.value = [...log.value, `${seconds}s ${text}`].slice(-LOG_LENGTH)
  }

  const fail = (reason: string) => {
    note(reason)
    failed.value = true
  }

  const connect = (media: MediaStream | null) => {
    const releaseMedia = () => media?.getTracks().forEach((track) => track.stop())
    if (disposed) return releaseMedia()

    const attempts: RTCPeerConnection[] = []
    const readProbes = async () => {
      for (const attempt of attempts) {
        const entries: { type: string }[] = []
        try {
          ;(await attempt.getStats()).forEach((entry: { type: string }) => entries.push(entry))
        } catch {
          continue // Closed in the meantime.
        }
        const found = countProbes(entries)
        const progress = ({ sent, answered, received }: Probes) =>
          (answered + received) * 1000 + sent
        if (progress(found) > progress(probes.value)) probes.value = found
      }
    }

    const room = joinRoom(
      {
        appId: APP_ID,
        // Two tabs of one browser are two devices to us: a TV and a seat, say.
        identity: 'none',
        password: link.secret,
        rtcConfig: { iceServers: [] },
        rtcPolyfill: observedConnection({
          onAddress: (side, { network }) => networks[side].add(network),
          onOpen: (connection) => {
            attempts.push(connection)
            if (attempts.length > WATCHED_CONNECTIONS) attempts.shift()
          },
          onFailed: () => fail('No direct path found'),
        }),
        relayConfig: { warnOnRelayFailure: false },
      },
      link.room,
    )

    // Everybody only ever writes their own count, so two devices tapping at
    // the same moment cannot overwrite each other.
    const presence = room.makeUserState<Presence>('presence', { name, taps: 0 })
    publish = () => void presence.set({ name, taps: taps.value })

    const channel = room.makeAction<DataPayload>('table')
    send = (message, to) => {
      if (!devices.size) return
      // A device that left in this very moment is no reason to complain.
      channel.send(message as DataPayload, to ? { target: to } : undefined).catch(() => {})
    }

    const read = () => {
      const known = presence.getAll()
      for (const device of devices.values()) {
        const entry = known[device.id]
        if (!entry) continue
        device.name = entry.name
        device.taps = entry.taps
      }
    }

    const poll = async () => {
      const sockets = Object.values(getRelaySockets())
      relays.value = {
        open: sockets.filter((socket) => socket.readyState === WebSocket.OPEN).length,
        total: sockets.length,
      }

      void readProbes()
      const peers = Object.values(room.getPeers())
      await Promise.all(
        [...devices.values()].map(async (device) => {
          const peer = peers.find(({ userId }) => userId === device.id)
          const route = await readRoute(peer?.connection ?? null)
          if (route !== device.route && route !== 'unknown') note(`${device.name}: ${route} route`)
          device.route = route
          device.ping = await room.ping(device.id).then(Math.round, () => null)
        }),
      )
    }

    const stops = [
      room.onUserJoin(
        ({ userId }) => {
          devices.set(userId, { id: userId, name: 'Device', taps: 0, route: 'unknown', ping: null })
          read()
          note(`${devices.get(userId)?.name} connected`)
          failed.value = false
          releaseMedia()
          onDevice?.(userId)
          void poll()
        },
        { replay: true },
      ),
      room.onUserLeave(({ userId }) => {
        note(`${devices.get(userId)?.name ?? 'Device'} left`)
        devices.delete(userId)
      }),
      presence.onChange(read),
      channel.onMessage((message) => onMessage?.(message)),
      room.onError(({ code }) =>
        code === 'peer-connect-failed' ? fail(`Error: ${code}`) : note(`Error: ${code}`),
      ),
    ]

    publish()
    const timer = setInterval(() => void poll(), POLL_INTERVAL)
    void poll()

    leave = () => {
      clearInterval(timer)
      stops.forEach((stop) => stop())
      releaseMedia()
      devices.clear()
      return room.leave()
    }
  }

  if (reveal) {
    // Before joining: addresses are collected once, when a connection starts.
    requestLocalAddress().then(
      (media) => {
        note('Permission granted')
        connect(media)
      },
      (error: unknown) => {
        note(`Permission: ${error instanceof Error ? error.name : 'failed'}`)
        connect(null)
      },
    )
  } else {
    connect(null)
  }

  let wakeUp: ReturnType<typeof setTimeout> | undefined
  let wasConnected = false
  const onVisibility = () => {
    note(document.hidden ? 'Page hidden' : 'Page visible again')
    clearTimeout(wakeUp)
    if (document.hidden) {
      wasConnected = devices.size > 0
    } else if (wasConnected) {
      // Phones cut connections while they are locked. If nobody is back after
      // a moment, start over instead of waiting for the old ones to time out.
      wakeUp = setTimeout(async () => {
        if (devices.size || disposed) return
        note('Connecting again')
        await leave()
        connect(null)
      }, WAKE_UP_TIME)
    }
  }
  document.addEventListener('visibilitychange', onVisibility)

  onScopeDispose(() => {
    disposed = true
    clearTimeout(wakeUp)
    document.removeEventListener('visibilitychange', onVisibility)
    void leave()
  })

  return {
    devices: computed(() => [...devices.values()]),
    total: computed(() => [...devices.values()].reduce((sum, { taps }) => sum + taps, taps.value)),
    taps,
    relays,
    log,
    send: (message: unknown, to?: string) => send(message, to),
    networks,
    probes,
    obstacle: computed(() => (failed.value ? findObstacle(networks.own, networks.other) : null)),
    tap: () => {
      taps.value += 1
      publish()
    },
  }
}
