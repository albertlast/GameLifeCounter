/**
 * Browsers hide a device's local address behind a random `.local` name, which
 * the other device has to look up by multicast. Plenty of networks drop that
 * between cable and Wi-Fi, and then neither side finds the other.
 */
export type AddressKind = 'hidden' | 'real'

export function addressKind(candidate: string): AddressKind | null {
  const address = candidate.split(' ')[4]
  if (!address) return null
  return address.endsWith('.local') ? 'hidden' : 'real'
}

interface Observer {
  onAddress: (side: 'own' | 'other', kind: AddressKind) => void
  onFailed: () => void
}

/**
 * An `RTCPeerConnection` that reports which kinds of address change hands, and
 * that it found no way to the other device.
 */
export function observedConnection({ onAddress, onFailed }: Observer): typeof RTCPeerConnection {
  const report = (side: 'own' | 'other', candidate?: string | null) => {
    const kind = candidate ? addressKind(candidate) : null
    if (kind) onAddress(side, kind)
  }

  return class extends RTCPeerConnection {
    constructor(configuration?: RTCConfiguration) {
      super(configuration)
      this.addEventListener('icecandidate', (event) => report('own', event.candidate?.candidate))
      this.addEventListener('iceconnectionstatechange', () => {
        if (this.iceConnectionState === 'failed') onFailed()
      })
    }

    override addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
      report('other', candidate?.candidate)
      return super.addIceCandidate(candidate)
    }
  }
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
