import { readDescription } from './address'

/**
 * Android 17 keeps browsers out of the local network until somebody allows it,
 * and a WebRTC connection fails without ever asking. Requesting an address on
 * the network does make the browser ask, so that is what we do. The answer is
 * of no interest, the router page merely is the one that is nearly always there.
 */
/** Long enough to read and answer the question. */
const ANSWER_TIMEOUT = 30_000

export const isAndroid = (userAgent: string) => /Android/.test(userAgent)

/** Home routers sit at the first address of the network, as a rule. */
export function routerAddress(networks: Iterable<string>): string | null {
  const network = [...networks].find((name) => /^(192\.168|10)\.[\d.]+\.x$/.test(name))
  return network ? `http://${network.replace(/x$/, '1')}/` : null
}

/** The networks this device is on, without waiting for another device. */
export async function findOwnNetworks(wait = 1000): Promise<string[]> {
  const connection = new RTCPeerConnection({ iceServers: [] })
  try {
    connection.createDataChannel('probe')
    await connection.setLocalDescription()
    await new Promise((resolve) => setTimeout(resolve, wait))
    return readDescription(connection.localDescription?.sdp ?? '').map(({ network }) => network)
  } catch {
    return []
  } finally {
    connection.close()
  }
}

/**
 * Resolves to true once the local network answered. False means refused, or
 * nobody at that address, which the browser does not tell apart.
 */
export async function askForNetworkAccess(url: string): Promise<boolean> {
  // Not in the DOM types yet. It lets an HTTPS page ask for a plain HTTP one.
  const options: RequestInit & { targetAddressSpace: string } = {
    mode: 'no-cors',
    cache: 'no-store',
    credentials: 'omit',
    targetAddressSpace: 'local',
    signal: AbortSignal.timeout(ANSWER_TIMEOUT),
  }
  try {
    await fetch(url, options)
    return true
  } catch {
    return false
  }
}
