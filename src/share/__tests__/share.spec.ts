import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTableLink, parseHash, toHash } from '../link'
import { addressKind, requestLocalAddress } from '../address'
import { deviceName } from '../deviceName'
import { routeOf } from '../route'

describe('table links', () => {
  it('survive the trip through the address bar', () => {
    const link = createTableLink()
    expect(parseHash(toHash(link))).toEqual(link)
  })

  it('are different every time', () => {
    const links = Array.from({ length: 50 }, () => toHash(createTableLink()))
    expect(new Set(links).size).toBe(50)
  })

  it('reject anything malformed', () => {
    const hash = toHash(createTableLink())
    for (const bad of ['', '#link-test', hash.slice(0, -1), `${hash}x`, hash.replace('.', '-')]) {
      expect(parseHash(bad), bad).toBeNull()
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

describe('addressKind', () => {
  it('tells stand-in names from real addresses', () => {
    const candidate = (address: string) =>
      `candidate:1 1 udp 2113937151 ${address} 52778 typ host generation 0`

    expect(addressKind(candidate('4d1f0c1e-0000-4000-8000-000000000000.local'))).toBe('hidden')
    expect(addressKind(candidate('192.168.0.10'))).toBe('real')
    expect(addressKind(candidate('fd00::1'))).toBe('real')
    expect(addressKind('')).toBeNull()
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
