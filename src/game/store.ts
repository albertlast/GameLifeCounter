import { computed, reactive, readonly } from 'vue'
import type { SharedGame, SharedRoll, TimerState } from './shared'
import type { CounterKind, GameState, Player } from './types'
import { MAX_PLAYERS } from './types'
import { DEFAULT_PRESET_ID, findPreset } from './presets'
import {
  DEFAULT_LAYOUT_ID,
  clampPlayerCount,
  findLayout,
  isLayoutId,
  seatLayout,
  supportsPlayerCount,
} from './layouts'
import { findWinner, isLethal, playerStatus } from './status'
import { DEFAULT_THEME_ID, isThemeId } from '../theme/themes'
import { STORAGE_KEY, clearLegacyState, readJson, readLegacyState, writeJson } from './storage'

export const DEFAULT_HUES = [32, 222, 145, 305, 355, 265]

function defaultPlayer(index: number, life: number): Player {
  return {
    id: index,
    name: `Player ${index + 1}`,
    hue: DEFAULT_HUES[index] ?? 0,
    life,
    counters: { poison: 0, energy: 0 },
  }
}

function toFiniteNumber(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value))
  return Number.isFinite(parsed) ? parsed : fallback
}

function normaliseHue(value: unknown, fallback: number): number {
  const hue = toFiniteNumber(value, fallback)
  return ((Math.round(hue) % 360) + 360) % 360
}

function defaultState(): GameState {
  const preset = findPreset(DEFAULT_PRESET_ID)
  return {
    presetId: preset.id,
    themeId: DEFAULT_THEME_ID,
    layoutId: DEFAULT_LAYOUT_ID,
    playerCount: 2,
    startingLife: preset.startingLife,
    players: Array.from({ length: MAX_PLAYERS }, (_, index) =>
      defaultPlayer(index, preset.startingLife),
    ),
    haptics: true,
  }
}

/** Rebuilds a trustworthy state object from whatever was persisted. */
export function sanitizeState(raw: Partial<GameState> | null): GameState {
  const base = defaultState()
  if (!raw || typeof raw !== 'object') return base

  const preset = findPreset(typeof raw.presetId === 'string' ? raw.presetId : base.presetId)
  const startingLife = Math.round(toFiniteNumber(raw.startingLife, preset.startingLife))
  const storedPlayers = Array.isArray(raw.players) ? raw.players : []
  const playerCount = clampPlayerCount(toFiniteNumber(raw.playerCount, base.playerCount))
  const storedLayout = isLayoutId(raw.layoutId) ? raw.layoutId : base.layoutId

  return {
    presetId: preset.id,
    themeId: isThemeId(raw.themeId) ? raw.themeId : base.themeId,
    layoutId: supportsPlayerCount(storedLayout, playerCount) ? storedLayout : base.layoutId,
    playerCount,
    startingLife,
    haptics: raw.haptics !== false,
    players: Array.from({ length: MAX_PLAYERS }, (_, index) => {
      const fallback = defaultPlayer(index, startingLife)
      const stored = storedPlayers[index] as Partial<Player> | undefined
      if (!stored || typeof stored !== 'object') return fallback
      return {
        id: index,
        name:
          typeof stored.name === 'string' && stored.name.trim().length > 0
            ? stored.name.slice(0, 24)
            : fallback.name,
        hue: normaliseHue(stored.hue, fallback.hue),
        life: Math.round(toFiniteNumber(stored.life, fallback.life)),
        counters: {
          poison: Math.max(0, Math.round(toFiniteNumber(stored.counters?.poison, 0))),
          energy: Math.max(0, Math.round(toFiniteNumber(stored.counters?.energy, 0))),
        },
        ...(stored.spared === true && { spared: true }),
      }
    }),
  }
}

function loadState(): GameState {
  const stored = readJson<Partial<GameState>>(STORAGE_KEY)
  if (stored) return sanitizeState(stored)

  const legacy = readLegacyState()
  if (!legacy) return defaultState()

  // One-off upgrade from the two-player release.
  const migrated = defaultState()
  legacy.lives.forEach((life, index) => {
    const player = migrated.players[index]
    if (player) player.life = Math.round(life)
  })
  legacy.hues.forEach((hue, index) => {
    const player = migrated.players[index]
    if (player) player.hue = normaliseHue(hue, player.hue)
  })
  clearLegacyState()
  return migrated
}

export function createGameStore(initial?: Partial<GameState>) {
  const state = reactive<GameState>(initial ? sanitizeState(initial) : loadState())

  /** What belongs to the running match only and starts over with the page. */
  const match = reactive<Pick<SharedGame, 'round' | 'firstPlayerId' | 'timer' | 'roll'>>({
    round: 0,
    firstPlayerId: null,
    timer: { running: false, elapsed: 0, since: 0 },
    roll: null,
  })

  /** This device's own game, put aside while it shows somebody else's. */
  let ownGame: GameState | null = null

  const persist = () =>
    writeJson(
      STORAGE_KEY,
      // Theme and vibration belong to the device, whoever's game it shows.
      ownGame ? { ...ownGame, themeId: state.themeId, haptics: state.haptics } : state,
    )

  const preset = computed(() => findPreset(state.presetId))
  const activePlayers = computed(() => state.players.slice(0, state.playerCount))
  const tableLayout = computed(() => findLayout(state.layoutId))
  const layout = computed(() => seatLayout(state.playerCount, state.layoutId))
  const counters = computed<CounterKind[]>(() => preset.value.counters)

  const rules = computed(() => ({
    startingLife: state.startingLife,
    counters: counters.value,
  }))
  const winnerId = computed(() => findWinner(activePlayers.value, rules.value))
  const statusOf = (player: Player) => playerStatus(player, rules.value)

  const playerAt = (id: number): Player | undefined =>
    state.players.find((player) => player.id === id)

  /** Lets a player who should be out play on, until they are safe again. */
  const sparePlayer = (id: number) => {
    const player = playerAt(id)
    if (!player || !isLethal(player, rules.value)) return
    player.spared = true
    persist()
  }

  /** The exception ends with the danger, so the next lethal hit counts. */
  const settle = (player: Player) => {
    if (player.spared && !isLethal(player, rules.value)) player.spared = false
  }

  const adjustLife = (id: number, delta: number) => {
    const player = playerAt(id)
    if (!player || !Number.isFinite(delta)) return
    player.life = Math.round(player.life + delta)
    settle(player)
    persist()
  }

  const setLife = (id: number, life: number) => {
    const player = playerAt(id)
    if (!player || !Number.isFinite(life)) return
    player.life = Math.round(life)
    settle(player)
    persist()
  }

  const adjustCounter = (id: number, kind: CounterKind, delta: number) => {
    const player = playerAt(id)
    if (!player || !Number.isFinite(delta)) return
    player.counters[kind] = Math.max(0, Math.round(player.counters[kind] + delta))
    settle(player)
    persist()
  }

  const setHue = (id: number, hue: number) => {
    const player = playerAt(id)
    if (!player) return
    player.hue = normaliseHue(hue, player.hue)
    persist()
  }

  const setName = (id: number, name: string) => {
    const player = playerAt(id)
    if (!player) return
    const trimmed = name.trim()
    player.name = trimmed.length > 0 ? trimmed.slice(0, 24) : `Player ${id + 1}`
    persist()
  }

  const setPlayerCount = (count: number) => {
    state.playerCount = clampPlayerCount(count)
    // `head` only seats 3 or 5, so leaving it selected would silently render
    // something else. Drop back to the default rather than lie about it.
    if (!supportsPlayerCount(state.layoutId, state.playerCount)) {
      state.layoutId = DEFAULT_LAYOUT_ID
    }
    persist()
  }

  const setStartingLife = (life: number) => {
    if (!Number.isFinite(life)) return
    state.startingLife = Math.round(life)
    persist()
  }

  /** Puts every player back to the starting life and clears their counters. */
  const resetGame = () => {
    state.players.forEach((player) => {
      player.life = state.startingLife
      player.counters.poison = 0
      player.counters.energy = 0
      player.spared = false
    })
    match.round += 1
    match.firstPlayerId = null
    persist()
  }

  const applyPreset = (presetId: string) => {
    const next = findPreset(presetId)
    state.presetId = next.id
    state.startingLife = next.startingLife
    resetGame()
  }

  const setHaptics = (enabled: boolean) => {
    state.haptics = enabled
    persist()
  }

  const setTheme = (themeId: string) => {
    if (!isThemeId(themeId)) return
    state.themeId = themeId
    persist()
  }

  const setLayout = (layoutId: string) => {
    if (!isLayoutId(layoutId) || !supportsPlayerCount(layoutId, state.playerCount)) return
    state.layoutId = layoutId
    persist()
  }

  const resetColors = () => {
    state.players.forEach((player, index) => {
      player.hue = DEFAULT_HUES[index] ?? 0
    })
    persist()
  }

  /** Returns the id of a randomly chosen starting player. */
  const randomFirstPlayer = (random: () => number = Math.random): number => {
    const seats = activePlayers.value
    // Math.random() is [0, 1) but a stubbed one may return exactly 1.
    const index = Math.min(Math.max(0, Math.floor(random() * seats.length)), seats.length - 1)
    return seats[index]?.id ?? 0
  }

  const setFirstPlayer = (id: number | null) => {
    match.firstPlayerId = id
  }

  const setRoll = (roll: SharedRoll) => {
    match.roll = roll
  }

  const timer = computed<TimerState>({
    get: () => match.timer,
    set: (value) => {
      match.timer = value
    },
  })

  /** A plain copy of everything a shared table has in common. */
  const shared = (): SharedGame => ({
    round: match.round,
    presetId: state.presetId,
    startingLife: state.startingLife,
    playerCount: state.playerCount,
    layoutId: state.layoutId,
    firstPlayerId: match.firstPlayerId,
    timer: {
      running: match.timer.running,
      elapsed: match.timer.elapsed,
      since: match.timer.since,
    },
    roll: match.roll && { id: match.roll.id, sides: match.roll.sides, value: match.roll.value },
    players: state.players.map((player) => ({
      name: player.name,
      hue: player.hue,
      life: player.life,
      counters: { poison: player.counters.poison, energy: player.counters.energy },
      spared: player.spared ?? false,
    })),
  })

  const applyShared = (game: SharedGame) => {
    const { players, round, firstPlayerId, timer, roll, ...settings } = game
    Object.assign(state, settings)
    Object.assign(match, { round, firstPlayerId, timer, roll })
    players.forEach((player, index) => {
      const own = state.players[index]
      if (!own) return
      const { counters, ...rest } = player
      Object.assign(own, rest)
      Object.assign(own.counters, counters)
    })
    persist()
  }

  /** Puts the own game aside, to be picked up again with `resumeOwnGame`. */
  const suspendOwnGame = () => {
    ownGame ??= JSON.parse(JSON.stringify(state)) as GameState
  }

  const resumeOwnGame = () => {
    if (!ownGame) return
    const { themeId, haptics } = state
    Object.assign(state, sanitizeState({ ...ownGame, themeId, haptics }))
    Object.assign(match, {
      firstPlayerId: null,
      timer: { running: false, elapsed: 0, since: 0 },
      roll: null,
    })
    ownGame = null
    persist()
  }

  return {
    state: readonly(state),
    match: readonly(match),
    timer,
    preset,
    activePlayers,
    layout,
    tableLayout,
    counters,
    winnerId,
    statusOf,
    playerAt,
    sparePlayer,
    adjustLife,
    setLife,
    adjustCounter,
    setHue,
    setName,
    setPlayerCount,
    setStartingLife,
    resetGame,
    applyPreset,
    setHaptics,
    setTheme,
    setLayout,
    resetColors,
    randomFirstPlayer,
    setFirstPlayer,
    setRoll,
    shared,
    applyShared,
    suspendOwnGame,
    resumeOwnGame,
    persist,
  }
}

export type GameStore = ReturnType<typeof createGameStore>

let singleton: GameStore | null = null

export function useGame(): GameStore {
  if (!singleton) singleton = createGameStore()
  return singleton
}

/** Test seam: drops the shared store so the next `useGame()` rebuilds it. */
export function resetGameStore(): void {
  singleton = null
}
