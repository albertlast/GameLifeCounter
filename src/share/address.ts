/**
 * Browsers hide a device's local address behind a random `.local` name, which
 * the other device has to look up by multicast. Plenty of networks drop that
 * between cable and Wi-Fi, and then neither side finds the other.
 */
export type AddressKind = 'hidden' | 'real'

export interface Address {
  kind: AddressKind
  /** The network without the device, fit for a report: `192.168.0.x`. */
  network: string
}

export function readAddress(candidate: string): Address | null {
  const address = candidate.split(' ')[4]
  if (!address) return null
  if (address.endsWith('.local')) return { kind: 'hidden', network: 'hidden' }
  // IPv6 addresses can identify a household, so they are only named as such.
  if (address.includes(':')) return { kind: 'real', network: 'IPv6' }
  return { kind: 'real', network: address.replace(/\.\d+$/, '.x') }
}

/** The addresses that come along with an offer or answer itself. */
export const readDescription = (sdp: string): Address[] =>
  sdp
    .split(/\r?\n/)
    .filter((line) => line.startsWith('a=candidate:'))
    .flatMap((line) => readAddress(line) ?? [])

/**
 * Why two devices that found each other could not connect:
 * - `hidden`: neither side knows a usable address of the other.
 * - `apart`: they are not on the same network.
 * - `blocked`: they are, but something in between drops the traffic.
 */
export type Obstacle = 'hidden' | 'apart' | 'blocked'

export function findObstacle(own: Iterable<string>, other: Iterable<string>): Obstacle {
  const mine = new Set(own)
  const theirs = new Set(other)
  const real = (networks: Set<string>) => [...networks].some((network) => network !== 'hidden')
  if (!real(mine) && !real(theirs)) return 'hidden'

  // Home networks hand out 256 addresses each; IPv6 is no help in comparing.
  const ipv4 = (networks: Set<string>) => [...networks].filter((network) => network.endsWith('.x'))
  const comparable = ipv4(mine).length > 0 && ipv4(theirs).length > 0
  return comparable && !ipv4(mine).some((network) => theirs.has(network)) ? 'apart' : 'blocked'
}

interface Observer {
  onAddress: (side: 'own' | 'other', address: Address) => void
  onFailed: () => void
  onOpen: (connection: RTCPeerConnection) => void
}

/** An `RTCPeerConnection` that lets us watch how it looks for a way through. */
export function observedConnection(observer: Observer): typeof RTCPeerConnection {
  const report = (side: 'own' | 'other', candidate?: string | null) => {
    const address = candidate ? readAddress(candidate) : null
    if (address) observer.onAddress(side, address)
  }

  return class extends RTCPeerConnection {
    constructor(configuration?: RTCConfiguration) {
      super(configuration)
      observer.onOpen(this)
      this.addEventListener('icecandidate', (event) => report('own', event.candidate?.candidate))
      this.addEventListener('iceconnectionstatechange', () => {
        if (this.iceConnectionState === 'failed') observer.onFailed()
      })
    }

    override addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
      report('other', candidate?.candidate)
      return super.addIceCandidate(candidate)
    }

    override setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
      for (const address of readDescription(description.sdp ?? '')) {
        observer.onAddress('other', address)
      }
      return super.setRemoteDescription(description)
    }
  }
}

export interface Probes {
  sent: number
  answered: number
  received: number
}

/** Adds up the test packets of a connection: did anything get through? */
export function countProbes(entries: Iterable<{ type: string; [key: string]: unknown }>): Probes {
  const total = { sent: 0, answered: 0, received: 0 }
  const count = (value: unknown) => (typeof value === 'number' ? value : 0)
  for (const entry of entries) {
    if (entry.type !== 'candidate-pair') continue
    total.sent += count(entry.requestsSent)
    total.answered += count(entry.responsesReceived)
    total.received += count(entry.requestsReceived)
  }
  return total
}

/**
 * Browsers that trust a page with a microphone or camera also let it see the
 * local address. One device doing so is enough, since the other one can then
 * answer it directly. Nothing is recorded or sent; the caller stops the stream.
 */
export async function requestLocalAddress(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (error) {
    // No microphone, as on many desktops: a camera does just as well.
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      return navigator.mediaDevices.getUserMedia({ video: true })
    }
    throw error
  }
}

const REVEAL_KEY = 'glc.reveal-address'

/**
 * Starts over with `requestLocalAddress`. That takes a reload: the other device
 * remembers this one for a while after a failed attempt, and only a fresh page
 * shows up as somebody new.
 */
export function retryWithLocalAddress(): void {
  sessionStorage.setItem(REVEAL_KEY, '1')
  location.reload()
}

/** Whether this page was loaded by `retryWithLocalAddress`; true only once. */
export function wantsLocalAddress(): boolean {
  const wanted = sessionStorage.getItem(REVEAL_KEY) !== null
  sessionStorage.removeItem(REVEAL_KEY)
  return wanted
}
