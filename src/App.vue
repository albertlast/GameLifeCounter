<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onUnmounted,
  provide,
  ref,
  shallowRef,
  watch,
} from 'vue'
import GameStage from './components/GameStage.vue'
import ControlHub from './components/ControlHub.vue'
import type { HubAction } from './components/ControlHub.vue'
import SettingsSheet from './components/SettingsSheet.vue'
import DiceSheet from './components/DiceSheet.vue'
import MatchTimerBar from './components/MatchTimerBar.vue'
import StarterOverlay from './components/StarterOverlay.vue'
import ReloadPrompt from './components/ReloadPrompt.vue'
import RollToast from './components/RollToast.vue'
import { ownSeatLayout } from './game/layouts'
import { useGame } from './game/store'
import { TABLE_HASH, createTableLink, parseHash } from './share/link'
import { GAME_STORE_KEY } from './game/inject'
import { useTheme } from './theme/useTheme'
import type { SharedRoll } from './game/shared'
import type { Role, SharedTable } from './share/openTable'
import type { TableLink } from './share/link'

// Loaded on demand: playing on one device needs none of the networking code.
const ShareSheet = defineAsyncComponent(() => import('./share/ShareSheet.vue'))

const game = useGame()
provide(GAME_STORE_KEY, game)
useTheme(game)

const showSettings = ref(false)
const showDice = ref(false)
const showTimer = ref(false)
const showStarter = ref(false)
const firstPlayerId = computed(() => game.match.firstPlayerId)

const firstPlayer = computed(
  () => game.activePlayers.value.find((player) => player.id === firstPlayerId.value) ?? null,
)

const stackedRows = computed(() =>
  game.state.layoutId === 'stacked' ? game.layout.value.rows : undefined,
)

const pickFirstPlayer = () => {
  game.setFirstPlayer(game.randomFirstPlayer())
  showStarter.value = true
}

/* ── Sharing ─────────────────────────────────────────────────────────────── */

const SEAT_KEY = 'glc.seat'
const table = shallowRef<SharedTable | null>(null)
const showShare = ref(false)
const remoteRoll = ref<SharedRoll | null>(null)

/** The player whose seat this device shows; a matter of this device only. */
const seat = ref<number | null>(null)
const chooseSeat = (id: number | null) => {
  seat.value = id
  if (id === null) sessionStorage.removeItem(SEAT_KEY)
  else sessionStorage.setItem(SEAT_KEY, id.toString())
}

const orientation = window.matchMedia?.('(orientation: landscape)')
const landscape = ref(orientation?.matches ?? false)
const onTurn = () => (landscape.value = orientation?.matches ?? false)
orientation?.addEventListener('change', onTurn)
onUnmounted(() => orientation?.removeEventListener('change', onTurn))

const seatIndex = computed(() =>
  table.value && seat.value !== null
    ? game.activePlayers.value.findIndex((player) => player.id === seat.value)
    : -1,
)
const seatLayout = computed(() =>
  seatIndex.value < 0
    ? undefined
    : ownSeatLayout(game.state.playerCount, seatIndex.value, landscape.value),
)
/** Just inside the large panel, clear of its total and of the small ones. */
const hubAnchor = computed(() => {
  if (!seatLayout.value) return undefined
  if (landscape.value) return { x: 'calc(100% / 3 + 34px)', y: 'min(122px, 30%)' }
  return {
    x: '50%',
    y: `calc(100% * ${seatLayout.value.rows - 3} / ${seatLayout.value.rows} + 34px)`,
  }
})

const openTable = async (link: TableLink, role: Role) => {
  const share = await import('./share/openTable')
  table.value?.leave()
  table.value = share.openTable(game, link, role)
  // In the address, so that a reload comes back to the table.
  history.replaceState(null, '', table.value.hash)
}

const closeTable = () => {
  table.value?.leave()
  table.value = null
  showShare.value = false
  chooseSeat(null)
  history.replaceState(null, '', location.pathname + location.search)
}

const openFromAddress = async () => {
  const link = parseHash(TABLE_HASH, location.hash)
  if (!link || location.hash === table.value?.hash) return
  const savedSeat = sessionStorage.getItem(SEAT_KEY)
  seat.value = savedSeat === null ? null : Number(savedSeat)
  await openTable(link, 'guest')
  // After a reload the table is there at once, and so was the choice of seat.
  showShare.value = !table.value?.ready.value
}
onMounted(openFromAddress)
window.addEventListener('hashchange', openFromAddress)
onUnmounted(() => {
  window.removeEventListener('hashchange', openFromAddress)
  table.value?.leave()
})

// Tell this device what the others did, but not what was there on joining.
const joined = ref(false)
watch(
  () => table.value?.ready.value ?? false,
  async (ready) => {
    joined.value = false
    await nextTick()
    joined.value = ready
  },
)
watch(
  () => game.match.roll,
  (roll) => {
    if (joined.value && !showDice.value) remoteRoll.value = roll
  },
)
watch(firstPlayerId, (id) => {
  if (joined.value) showStarter.value = id !== null
})
watch(
  () => game.match.timer.running,
  (running) => {
    if (running && table.value) showTimer.value = true
  },
)

const onHubAction = (action: HubAction) => {
  switch (action) {
    case 'settings':
      showSettings.value = true
      break
    case 'dice':
      showDice.value = true
      break
    case 'timer':
      showTimer.value = !showTimer.value
      break
    case 'starter':
      pickFirstPlayer()
      break
    case 'reset':
      game.resetGame()
      break
    case 'share':
      if (!table.value) void openTable(createTableLink(), 'host')
      showShare.value = true
      break
  }
}
</script>

<template>
  <main class="app">
    <GameStage :first-player-id="firstPlayerId" :layout="seatLayout" />

    <MatchTimerBar v-show="showTimer" :low="seatLayout !== undefined" @close="showTimer = false" />
    <ControlHub
      :stacked-rows="stackedRows"
      :anchor="hubAnchor"
      :devices="table ? table.devices.value.length + 1 : undefined"
      @action="onHubAction"
    />

    <SettingsSheet v-if="showSettings" @close="showSettings = false" />
    <DiceSheet v-if="showDice" @close="showDice = false" />
    <StarterOverlay
      v-if="showStarter && firstPlayer"
      :player="firstPlayer"
      @close="showStarter = false"
    />

    <RollToast v-if="remoteRoll" :roll="remoteRoll" @close="remoteRoll = null" />
    <ShareSheet
      v-if="showShare && table"
      :table="table"
      :seat="seat"
      @seat="chooseSeat"
      @leave="closeTable"
      @close="showShare = false"
    />

    <ReloadPrompt />
  </main>
</template>

<style scoped>
.app {
  width: 100%;
  height: 100%;
  overflow: hidden;
}
</style>
