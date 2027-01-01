import { afterEach, describe, expect, it, vi } from 'vitest'
import { LINK_TEST_HASH, TABLE_HASH, createTableLink, parseHash, toHash } from '../link'
import {
  countProbes,
  findObstacle,
  readAddress,
  readDescription,
  requestLocalAddress,
} from '../address'
import { deviceName } from '../deviceName'
import { askForNetworkAccess, routerAddress } from '../networkAccess'
import { routeOf } from '../route'

describe('table links', () => {
  it('survive the trip through the address bar', () => {
    const link = createTableLink()
    expect(parseHash(TABLE_HASH, toHash(TABLE_HASH, link))).toEqual(link)
    expect(parseHash(LINK_TEST_HASH, toHash(TABLE_HASH, link))).toBeNull()
  })

  it('are different every time', () => {
    const links = Array.from({ length: 50 }, () => toHash(TABLE_HASH, createTableLink()))
    expect(new Set(links).size).toBe(50)
  })

  it('reject anything malformed', () => {
    const hash = toHash(TABLE_HASH, createTableLink())
    for (const bad of ['', TABLE_HASH, hash.slice(0, -1), `${hash}x`, hash.replace('.', '-')]) {
      expect(parseHash(TABLE_HASH, bad), bad).toBeNull()
    }
  })
})

describe('routeOf', () => {
  const stats = (local: string, remote: string, pair: object = {}) => [
    { id: 'L', type: 'local-candidate', candidateType: local },
    { id: 'R', type: 'remote-candidate', candidateType: remote },
    {
      id: 'P',
      type: 'candidate-pair',
      localCandidateId: 'L',
      remoteCandidateId: 'R',
      ...pair,
    },
  ]
  const transport = { id: 'T', type: 'transport', selectedCandidatePairId: 'P' }

  it('recognises a direct connection', () => {
    expect(routeOf([...stats('host', 'host'), transport])).toBe('local')
    expect(routeOf([...stats('host', 'prflx'), transport])).toBe('local')
  })

  it('recognises a detour through the internet', () => {
    expect(routeOf([...stats('host', 'srflx'), transport])).toBe('internet')
    expect(routeOf([...stats('relay', 'host'), transport])).toBe('internet')
  })

  it('understands browsers without a transport entry', () => {
    expect(routeOf(stats('host', 'host', { selected: true }))).toBe('local')
    expect(routeOf(stats('host', 'host', { nominated: true, state: 'succeeded' }))).toBe('local')
  })

  it('does not guess while nothing is selected', () => {
    expect(routeOf(stats('host', 'host'))).toBe('unknown')
    expect(routeOf([])).toBe('unknown')
  })
})

describe('readAddress', () => {
  it('tells stand-in names from real addresses, and never gives those away', () => {
    const candidate = (address: string) =>
      `candidate:1 1 udp 2113937151 ${address} 52778 typ host generation 0`

    expect(readAddress(candidate('4d1f0c1e-0000-4000-8000-000000000000.local'))?.kind).toBe(
      'hidden',
    )
    expect(readAddress(candidate('192.168.0.10'))).toEqual({ kind: 'real', network: '192.168.0.x' })
    expect(readAddress(candidate('2001:db8::1'))).toEqual({ kind: 'real', network: 'IPv6' })
    expect(readAddress('')).toBeNull()
  })
})

describe('readDescription', () => {
  it('finds the addresses between everything else', () => {
    const sdp = [
      'v=0',
      'c=IN IP4 0.0.0.0',
      'a=candidate:1 1 udp 2113937151 192.168.0.10 52778 typ host',
      'a=candidate:2 1 udp 2113937151 2001:db8::1 52779 typ host',
      'a=mid:0',
    ].join('\r\n')

    expect(readDescription(sdp).map(({ network }) => network)).toEqual(['192.168.0.x', 'IPv6'])
    expect(readDescription('')).toEqual([])
  })
})

describe('findObstacle', () => {
  it('blames the hidden names only when neither side shows an address', () => {
    expect(findObstacle(['hidden'], ['hidden'])).toBe('hidden')
    expect(findObstacle(['hidden'], ['192.168.0.x'])).toBe('blocked')
  })

  it('recognises devices on different networks', () => {
    expect(findObstacle(['192.168.0.x', 'IPv6'], ['10.20.30.x', 'IPv6'])).toBe('apart')
    expect(findObstacle(['192.168.0.x', '172.18.0.x'], ['192.168.0.x'])).toBe('blocked')
  })

  it('does not call networks different when it cannot compare them', () => {
    expect(findObstacle(['192.168.0.x'], ['IPv6'])).toBe('blocked')
  })
})

describe('countProbes', () => {
  it('adds up all pairs and copes with browsers that do not count', () => {
    expect(
      countProbes([
        { type: 'candidate-pair', requestsSent: 4, responsesReceived: 1, requestsReceived: 2 },
        { type: 'candidate-pair', requestsSent: 3 },
        { type: 'transport', requestsSent: 99 },
      ]),
    ).toEqual({ sent: 7, answered: 1, received: 2 })
  })
})

describe('routerAddress', () => {
  it('guesses the router from the first home network', () => {
    expect(routerAddress(['hidden', 'IPv6', '192.168.178.x'])).toBe('http://192.168.178.1/')
    expect(routerAddress(['10.0.0.x'])).toBe('http://10.0.0.1/')
  })

  it('does not make one up when the network is unknown', () => {
    expect(routerAddress(['hidden', 'IPv6'])).toBeNull()
  })
})

describe('askForNetworkAccess', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reports whether the network answered', async () => {
    const fetch = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new TypeError())
    vi.stubGlobal('fetch', fetch)

    await expect(askForNetworkAccess('http://192.168.0.1/')).resolves.toBe(true)
    await expect(askForNetworkAccess('http://192.168.0.1/')).resolves.toBe(false)
    expect(fetch).toHaveBeenCalledWith(
      'http://192.168.0.1/',
      expect.objectContaining({ mode: 'no-cors', targetAddressSpace: 'local' }),
    )
  })
})

describe('requestLocalAddress', () => {
  afterEach(() => Reflect.deleteProperty(navigator, 'mediaDevices'))

  const mockMedia = (getUserMedia: (constraints: MediaStreamConstraints) => Promise<unknown>) =>
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    })

  it('falls back to the camera only when there is no microphone', async () => {
    const getUserMedia = vi.fn(({ audio }: MediaStreamConstraints) =>
      audio ? Promise.reject(new DOMException('', 'NotFoundError')) : Promise.resolve('camera'),
    )
    mockMedia(getUserMedia)

    await expect(requestLocalAddress()).resolves.toBe('camera')
  })

  it('takes no for an answer', async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new DOMException('', 'NotAllowedError')))
    mockMedia(getUserMedia)

    await expect(requestLocalAddress()).rejects.toThrow()
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })
})

describe('deviceName', () => {
  it('tells common devices apart', () => {
    const safari = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/604.1'
    expect(deviceName(`Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${safari}`)).toBe(
      'iPhone · Safari',
    )
    expect(deviceName(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${safari}`, 5)).toBe(
      'iPad · Safari',
    )
    expect(
      deviceName('Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/142.0 Safari/537.36'),
    ).toBe('Android · Chrome')
    expect(deviceName('something else')).toBe('Device')
  })
})
