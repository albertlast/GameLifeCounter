/** How the data gets to another device, as the browser reports it. */
export type Route = 'local' | 'internet' | 'unknown'

interface StatsEntry {
  id: string
  type: string
  [key: string]: unknown
}

/**
 * Reads the candidate pair a connection actually uses. `host` is an address on
 * the device itself and `prflx` one learnt from the other side directly; only
 * `srflx` and `relay` involve a server on the internet.
 */
export function routeOf(entries: Iterable<StatsEntry>): Route {
  const stats = new Map([...entries].map((entry) => [entry.id, entry]))
  const all = [...stats.values()]

  const selectedId = all.find((entry) => entry.type === 'transport')?.selectedCandidatePairId
  const pair =
    (typeof selectedId === 'string' ? stats.get(selectedId) : undefined) ??
    // Firefox has no transport entry, it flags the pair instead.
    all.find((entry) => entry.type === 'candidate-pair' && entry.selected === true) ??
    all.find(
      (entry) =>
        entry.type === 'candidate-pair' && entry.nominated === true && entry.state === 'succeeded',
    )
  if (!pair) return 'unknown'

  const types = [pair.localCandidateId, pair.remoteCandidateId].map(
    (id) => stats.get(String(id))?.candidateType,
  )
  if (types.some((type) => type === 'srflx' || type === 'relay')) return 'internet'
  return types.every((type) => type === 'host' || type === 'prflx') ? 'local' : 'unknown'
}

export async function readRoute(connection: RTCPeerConnection | null): Promise<Route> {
  if (!connection) return 'unknown'
  try {
    const entries: StatsEntry[] = []
    ;(await connection.getStats()).forEach((entry: StatsEntry) => entries.push(entry))
    return routeOf(entries)
  } catch {
    return 'unknown'
  }
}
