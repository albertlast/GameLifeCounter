import { isLayoutId, clampPlayerCount, DEFAULT_LAYOUT_ID } from '../game/layouts'
import { GAME_PRESETS, DEFAULT_PRESET_ID } from '../game/presets'
import { MAX_PLAYERS } from '../game/types'
import type { CounterKind } from '../game/types'
import type { SharedGame, TimerState } from '../game/shared'

/**
 * The game as several devices edit it at the same time, without anybody in
 * charge. Two copies can be merged in any order, any number of times, and
 * always end up the same (a state-based CRDT):
 *
 * - Life and counters are sums. Every device keeps its own tally of what was
 *   tapped on it, so taps at the same moment add up instead of overwriting
 *   each other, and a phone that was asleep just brings its tally along.
 * - Everything else is a register: the latest change wins.
 * - A new game replaces the base the tallies add to. Tallies name the game
 *   they belong to, so a late tap cannot leak into the next one.
 */
export interface TableDoc {
  game: Game
  /** By `RegisterKey`. */
  registers: Record<string, Register>
  tallies: Record<string, Tally>
}

/** Orders changes without synchronised clocks; the device id breaks ties. */
type Stamp = [count: number, device: string]
type Totals = Record<TotalKey, number[]>
type TotalKey = 'life' | CounterKind

interface Game extends Totals {
  at: Stamp
  round: number
}

interface Tally extends Totals {
  game: string
  revision: number
}

interface Register {
  at: Stamp
  value: unknown
}

const TOTALS: TotalKey[] = ['life', 'poison', 'energy']
const SEATS = Array.from({ length: MAX_PLAYERS }, (_, index) => index)
/** Every reload counts as a new device, so this is far more than people. */
const MAX_DEVICES = 500
const LIMIT = 1_000_000_000

type PlayerField = 'name' | 'hue' | 'spared'
type RegisterKey =
  | 'presetId'
  | 'startingLife'
  | 'playerCount'
  | 'layoutId'
  | 'firstPlayerId'
  | 'timer'
  | 'roll'
  | `${PlayerField}${number}`

const gameKey = ({ at }: Game) => at.join(':')
const compare = (a: Stamp, b: Stamp) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)
const zeros = () => SEATS.map(() => 0)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function nextStamp(doc: TableDoc, device: string): Stamp {
  const counts = Object.values(doc.registers).map(({ at }) => at[0])
  return [Math.max(0, doc.game.at[0], ...counts) + 1, device]
}

/** The registers of a game, by name. */
function registersOf(view: SharedGame): Record<RegisterKey, unknown> {
  const values: Record<string, unknown> = {
    presetId: view.presetId,
    startingLife: view.startingLife,
    playerCount: view.playerCount,
    layoutId: view.layoutId,
    firstPlayerId: view.firstPlayerId,
    timer: view.timer,
    roll: view.roll,
  }
  view.players.forEach((player, seat) => {
    values[`name${seat}`] = player.name
    values[`hue${seat}`] = player.hue
    values[`spared${seat}`] = player.spared
  })
  return values as Record<RegisterKey, unknown>
}

const totalOf = (view: SharedGame, key: TotalKey, seat: number) => {
  const player = view.players[seat]!
  return key === 'life' ? player.life : player.counters[key]
}

const totalsOf = (view: SharedGame): Totals => ({
  life: SEATS.map((seat) => totalOf(view, 'life', seat)),
  poison: SEATS.map((seat) => totalOf(view, 'poison', seat)),
  energy: SEATS.map((seat) => totalOf(view, 'energy', seat)),
})

export function createDoc(view: SharedGame, device: string): TableDoc {
  const at: Stamp = [1, device]
  const registers: TableDoc['registers'] = {}
  for (const [key, value] of Object.entries(registersOf(view))) {
    registers[key as RegisterKey] = { at, value }
  }
  return { game: { at, round: view.round, ...totalsOf(view) }, registers, tallies: {} }
}

/** Base plus all tallies of the current game, before counters stop at zero. */
function rawTotal(doc: TableDoc, key: TotalKey, seat: number): number {
  const current = gameKey(doc.game)
  return Object.values(doc.tallies).reduce(
    (sum, tally) => (tally.game === current ? sum + tally[key][seat]! : sum),
    doc.game[key][seat]!,
  )
}

/** What everybody gets to see. */
export function project(doc: TableDoc): SharedGame {
  const read = <T>(key: RegisterKey, fallback: T) => (doc.registers[key]?.value ?? fallback) as T
  return {
    round: doc.game.round,
    presetId: read('presetId', DEFAULT_PRESET_ID),
    startingLife: read('startingLife', 0),
    playerCount: read('playerCount', 2),
    layoutId: read('layoutId', DEFAULT_LAYOUT_ID),
    firstPlayerId: read('firstPlayerId', null),
    timer: read('timer', { running: false, elapsed: 0, since: 0 }),
    roll: read('roll', null),
    players: SEATS.map((seat) => ({
      name: read(`name${seat}`, `Player ${seat + 1}`),
      hue: read(`hue${seat}`, 0),
      spared: read(`spared${seat}`, false),
      life: rawTotal(doc, 'life', seat),
      counters: {
        poison: Math.max(0, rawTotal(doc, 'poison', seat)),
        energy: Math.max(0, rawTotal(doc, 'energy', seat)),
      },
    })),
  }
}

/**
 * Records what changed on this device since `before`, which has to be the last
 * projection of `doc`. Returns false when there was nothing to record.
 */
export function capture(
  doc: TableDoc,
  device: string,
  before: SharedGame,
  after: SharedGame,
): boolean {
  let changed = false
  const at = nextStamp(doc, device)

  const previous = registersOf(before)
  for (const [name, value] of Object.entries(registersOf(after))) {
    const key = name as RegisterKey
    if (same(previous[key], value)) continue
    doc.registers[key] = { at, value }
    changed = true
  }

  const openTally = (): Tally => {
    const existing = doc.tallies[device]
    const game = gameKey(doc.game)
    if (existing?.game === game) return existing
    const fresh: Tally = {
      game,
      revision: existing?.revision ?? 0,
      life: zeros(),
      poison: zeros(),
      energy: zeros(),
    }
    doc.tallies[device] = fresh
    return fresh
  }

  if (after.round !== before.round) {
    doc.game = { at, round: after.round, ...totalsOf(after) }
    return true
  }

  let tapped = false
  for (const key of TOTALS) {
    for (const seat of SEATS) {
      const total = totalOf(after, key, seat)
      if (total === totalOf(before, key, seat)) continue
      // Against the raw sum: two devices taking off the last counter leave it
      // below zero, which the next one up must not have to make good for.
      const delta = total - rawTotal(doc, key, seat)
      const tally = openTally()
      tally[key][seat] = tally[key][seat]! + delta
      tapped = true
    }
  }
  if (tapped) openTally().revision += 1
  return changed || tapped
}

/** Takes over everything `other` knows better. Returns false if that is nothing. */
export function merge(doc: TableDoc, other: TableDoc): boolean {
  let changed = false

  if (compare(other.game.at, doc.game.at) > 0) {
    doc.game = other.game
    changed = true
  }
  for (const [name, register] of Object.entries(other.registers)) {
    const key = name as RegisterKey
    const own = doc.registers[key]
    if (own && compare(register.at, own.at) <= 0) continue
    doc.registers[key] = register
    changed = true
  }
  for (const [device, tally] of Object.entries(other.tallies)) {
    const own = doc.tallies[device]
    if (own && tally.revision <= own.revision) continue
    doc.tallies[device] = tally
    changed = true
  }
  return changed
}

/* ── On the wire ───────────────────────────────────────────────────────────
   Everything from outside is checked: whoever has the link can send anything,
   and an older version of the app may send something else. */

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= LIMIT
const isDevice = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9]{8,32}$/.test(value)

function readStamp(raw: unknown): Stamp | null {
  if (!Array.isArray(raw) || raw.length !== 2) return null
  const [count, device] = raw as unknown[]
  return Number.isSafeInteger(count) && (count as number) > 0 && isNumber(count) && isDevice(device)
    ? [count, device]
    : null
}

function readTotals(raw: Record<string, unknown>): Totals | null {
  const totals = {} as Totals
  for (const key of TOTALS) {
    const values = raw[key]
    if (!Array.isArray(values) || values.length !== MAX_PLAYERS || !values.every(isNumber)) {
      return null
    }
    totals[key] = values.map(Math.round)
  }
  return totals
}

const isSeat = (value: unknown) => SEATS.includes(value as number)

/** Returns the cleaned value, or undefined to drop the register. */
function readValue(key: string, value: unknown, now: number): unknown {
  switch (key) {
    case 'presetId':
      return GAME_PRESETS.some(({ id }) => id === value) ? value : undefined
    case 'layoutId':
      return isLayoutId(value) ? value : undefined
    case 'startingLife':
      return isNumber(value) ? Math.round(value) : undefined
    case 'playerCount':
      return isNumber(value) ? clampPlayerCount(value) : undefined
    case 'firstPlayerId':
      return value === null || isSeat(value) ? value : undefined
    case 'timer': {
      if (!isObject(value) || !isNumber(value.elapsed)) return undefined
      const elapsed = Math.max(0, value.elapsed)
      return { running: value.running === true, elapsed, since: now - elapsed }
    }
    case 'roll': {
      if (value === null) return null
      if (!isObject(value)) return undefined
      const { id, sides, value: result } = value
      return typeof id === 'string' && id.length <= 40 && isNumber(sides) && isNumber(result)
        ? { id, sides, value: result }
        : undefined
    }
  }

  const [, field, seat] = /^(name|hue|spared)(\d)$/.exec(key) ?? []
  if (!field || !isSeat(Number(seat))) return undefined
  if (field === 'name') {
    return typeof value === 'string' && value.trim() ? value.slice(0, 24) : undefined
  }
  if (field === 'hue') return isNumber(value) ? ((Math.round(value) % 360) + 360) % 360 : undefined
  return value === true
}

/**
 * Devices do not agree on the time of day, so a running timer travels as the
 * time it has run for and is set against the receiver's own clock again.
 */
export function toWire(doc: TableDoc, now: number): unknown {
  const timer = doc.registers.timer
  if (!timer) return doc
  const { running, elapsed, since } = timer.value as TimerState
  const value = { running, elapsed: running ? now - since : elapsed }
  return { ...doc, registers: { ...doc.registers, timer: { at: timer.at, value } } }
}

export function fromWire(raw: unknown, now: number): TableDoc | null {
  if (!isObject(raw) || !isObject(raw.game)) return null
  const at = readStamp(raw.game.at)
  const totals = readTotals(raw.game)
  if (!at || !totals || !isNumber(raw.game.round)) return null

  const doc: TableDoc = {
    game: { at, round: raw.game.round, ...totals },
    registers: {},
    tallies: {},
  }
  if (isObject(raw.registers)) {
    for (const [key, register] of Object.entries(raw.registers)) {
      if (!isObject(register)) continue
      const stamp = readStamp(register.at)
      const value = readValue(key, register.value, now)
      if (stamp && value !== undefined) doc.registers[key as RegisterKey] = { at: stamp, value }
    }
  }
  if (isObject(raw.tallies)) {
    for (const [device, tally] of Object.entries(raw.tallies).slice(0, MAX_DEVICES)) {
      if (!isDevice(device) || !isObject(tally) || !isNumber(tally.revision)) continue
      const sums = readTotals(tally)
      if (!sums || typeof tally.game !== 'string' || tally.game.length > 50) continue
      doc.tallies[device] = { game: tally.game, revision: tally.revision, ...sums }
    }
  }
  return doc
}
